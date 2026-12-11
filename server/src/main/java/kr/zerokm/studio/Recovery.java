package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import jakarta.servlet.http.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.*;

// Studio runs in a single JVM. Servlet expiry and logout both remove tracked sessions.
@Component
class AccountSessions implements HttpSessionListener {
  private final Map<HttpSession,String> active = new ConcurrentHashMap<>();

  void track(String id, HttpSession session) { active.put(session, id); }

  @Override public void sessionDestroyed(HttpSessionEvent event) { active.remove(event.getSession()); }

  void revoke(String id) {
    active.forEach((session, owner) -> {
      if (!owner.equals(id)) return;
      try { session.invalidate(); }
      catch (IllegalStateException expired) { active.remove(session); }
    });
  }
}

@RestController
@RequestMapping("/api/v1/auth/recovery")
class Recovery {
  private final Store s;
  private final Accounts accounts;
  private final SecureRandom random = new SecureRandom();

  Recovery(Store s, Accounts accounts) {
    this.s = s;
    this.accounts = accounts;
  }

  private Fault invalid() { return new Fault(422, "INVALID_RECOVERY"); }

  private String digest(String code) {
    String clean = Objects.toString(code, "").replace("-", "").replace(" ", "").toUpperCase(Locale.ROOT);
    if (!clean.matches("[0-9A-F]{32}")) throw invalid();
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
          .digest(clean.getBytes(StandardCharsets.US_ASCII)));
    } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
  }

  // The member row is locked for both issue and reset. Only the digest is persisted.
  private Map<String,String> rotate(String id) {
    byte[] bytes = new byte[16];
    random.nextBytes(bytes);
    String code = HexFormat.of().withUpperCase().formatHex(bytes).replaceAll("(.{4})(?!$)", "$1-");
    s.db.update("DELETE FROM account_recovery WHERE member_id=?", id);
    s.db.update("INSERT INTO account_recovery(member_id,code_digest) VALUES(?,?)", id, digest(code));
    return Map.of("code", code);
  }

  @PostMapping("/issue")
  Map<String,String> issue(Principal principal, @RequestBody Map<String,String> body) {
    String id = principal.getName();
    return s.tx.execute(status -> {
      String hash = s.db.queryForObject("SELECT password_hash FROM member WHERE id=? FOR UPDATE", String.class, id);
      if (!accounts.matches(Objects.toString(body.get("password"), ""), hash))
        throw new Fault(401, "INVALID_CREDENTIALS");
      return rotate(id);
    });
  }

  @PostMapping("/email")
  Map<String,String> email(@RequestBody Map<String,String> body) {
    var row = s.first("SELECT m.email FROM member m JOIN account_recovery r ON r.member_id=m.id WHERE r.code_digest=?",
        digest(body.get("code")));
    if (row == null) throw invalid();
    return Map.of("email", (String) row.get("email"));
  }

  @PostMapping("/reset")
  Map<String,String> reset(@RequestBody Map<String,String> body) {
    String digest = digest(body.get("code"));
    String email = Objects.toString(body.get("email"), "").strip().toLowerCase(Locale.ROOT);
    String password = Objects.toString(body.get("password"), "");
    int size = password.codePointCount(0, password.length());
    if (password.isBlank() || size < 8 || size > 128) throw new Fault(422, "VALIDATION_FAILED");
    return s.tx.execute(status -> {
      var user = s.first("SELECT id,password_hash FROM member WHERE email=? FOR UPDATE", email);
      if (user == null) throw invalid();
      String id = (String) user.get("id");
      if (s.db.update("DELETE FROM account_recovery WHERE member_id=? AND code_digest=?", id, digest) != 1)
        throw invalid();
      if (accounts.matches(password, (String) user.get("password_hash")))
        throw new Fault(422, "SAME_PASSWORD");
      s.db.update("UPDATE member SET password_hash=? WHERE id=?", "{p}" + accounts.longPasswords.encode(password), id);
      s.db.update("DELETE FROM device_login WHERE user_id=?", id);
      accounts.releaseRoom(id);
      var next = rotate(id);
      accounts.sessions.revoke(id);
      return next;
    });
  }
}
