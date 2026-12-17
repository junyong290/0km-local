package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.context.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.web.*;
import org.springframework.security.web.context.*;
import org.springframework.security.web.csrf.*;
import org.springframework.web.bind.annotation.*;

@Configuration
class SecurityConfig {
  @Bean
  BCryptPasswordEncoder passwords() {
    return new BCryptPasswordEncoder();
  }

  @Bean
  SecurityContextRepository contexts() {
    return new HttpSessionSecurityContextRepository();
  }

  @Bean
  SecurityFilterChain chain(HttpSecurity http, SecurityContextRepository contexts,
      DeviceLogin devices, Accounts accounts)
      throws Exception {
    return http.securityContext(c -> c.securityContextRepository(contexts))
        .addFilterAfter(devices.filter(accounts), SecurityContextHolderFilter.class)
        .authorizeHttpRequests(
            a ->
                a.requestMatchers(
                        "/api/v1/trip-drafts/**", "/api/v1/tickets/**", "/api/v1/journeys/**")
                    .authenticated())
        .authorizeHttpRequests(
            a ->
                a.requestMatchers(
                        "/ws", "/ws/study/**", "/ws/inbox", "/api/v1/community/**",
                        "/api/v1/me/**",
                        "/api/v1/study-flights", "/api/v1/study-alarms/**",
                        "/api/v1/rooms/*/snapshot",
                        "/api/v1/rooms/*/messages",
                        "/api/v1/focus-sessions/**",
                        "/api/v1/admin/**")
                    .authenticated()
                    .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/**")
                    .permitAll()
                    .requestMatchers("/api/v1/auth/login", "/api/v1/auth/signup",
                        "/api/v1/auth/kakao/start", "/api/v1/auth/kakao/finish",
                        "/api/v1/auth/recovery/email", "/api/v1/auth/recovery/reset", "/error")
                    .permitAll()
                    .anyRequest()
                    .authenticated())
        .exceptionHandling(
            e ->
                e.authenticationEntryPoint((req, res, x) -> deny(req, res, 401, "AUTH_REQUIRED"))
                    .accessDeniedHandler((req, res, x) -> deny(req, res, 403,
                        x instanceof CsrfException ? "CSRF_STALE" : "FORBIDDEN")))
        .logout(l -> l.disable())
        .build();
  }

  // Correlate failures without logging the URL, room, user, cookie or request body.
  static String failure(HttpServletRequest req, int status, String code) {
    String id = UUID.randomUUID().toString();
    String path = req.getRequestURI();
    if (path.matches("/api/v1/study-flights/[0-9a-f-]{36}(/(enter|accept|presence|seat|ready|standby|unready))?")) {
      id = id.replace("-", "").substring(0, 12);
      String stage = path.endsWith("seat") || path.endsWith("presence") || path.endsWith("enter") || path.endsWith("accept")
          || path.endsWith("ready") || path.endsWith("standby") ? path.substring(path.lastIndexOf('/')+1) : "read";
      org.slf4j.LoggerFactory.getLogger(SecurityConfig.class).warn(
          "Boarding trace={} stage={} status={} reason={} guest={}", id, stage, status,
          code.matches("[A-Z_]{1,48}") ? code : "REQUEST_FAILED", DeviceLogin.guest(req));
    }
    return id;
  }

  static void deny(HttpServletRequest req, HttpServletResponse res, int status, String code) throws java.io.IOException {
    String trace = failure(req, status, code);
    res.setStatus(status);
    res.setContentType("application/json");
    res.getWriter().write("{\"code\":\"" + code + "\",\"message\":\"" + code + "\",\"requestId\":\"" + trace + "\"}");
  }
}

@RestController
@RequestMapping("/api/v1")
class Accounts {
  final DeviceLogin devices;
  final AccountSessions sessions;
  final Store s;
  final SecurityContextRepository contexts;
  final BCryptPasswordEncoder passwords;
  final org.springframework.security.crypto.password.Pbkdf2PasswordEncoder longPasswords =
      org.springframework.security.crypto.password.Pbkdf2PasswordEncoder
          .defaultsForSpringSecurity_v5_8();
  final Rooms rooms;
  final String admin;

  Accounts(
      DeviceLogin devices,
      AccountSessions sessions,
      Store s,
      SecurityContextRepository contexts,
      BCryptPasswordEncoder passwords,
      Rooms rooms,
      @org.springframework.beans.factory.annotation.Value("${ZKM_V5_ADMIN_ID:}") String admin) {
    this.devices = devices;
    this.sessions = sessions;
    this.s = s;
    this.contexts = contexts;
    this.passwords = passwords;
    this.rooms = rooms;
    this.admin = admin;
  }

  @GetMapping("/auth/csrf")
  Object csrf(CsrfToken token, java.security.Principal user) {
    return Map.of("token", token.getToken(), "account", user == null ? "" : user.getName());
  }

  @GetMapping("/health")
  Object health() {
    return Map.of(
        "status", "UP", "database", s.db.queryForObject("SELECT DATABASE()", String.class));
  }

  @PostMapping("/auth/signup")
  Object signup(
      @RequestBody Map<String, Object> b,
      HttpServletRequest request,
      HttpServletResponse response) {
    String email = str(b, "email", 254).toLowerCase(Locale.ROOT),
        nickname = nickname(b),
        pwd = b.get("password") instanceof String raw ? raw : null;
    if (!email.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")
        || email.endsWith("@identity.0km.invalid") || pwd == null
        || pwd.isBlank()
        || pwd.codePointCount(0, pwd.length()) < 8
        || pwd.codePointCount(0, pwd.length()) > 128) throw new Fault(422, "VALIDATION_FAILED");
    String uid = s.id();
    s.db.update(
        "INSERT INTO member(id,email,nickname,password_hash) VALUES(?,?,?,?)",
        uid,
        email,
        nickname,
        "{p}" + longPasswords.encode(pwd));
    return signIn(uid, request, response, Boolean.TRUE.equals(b.get("remember")));
  }

  @PostMapping("/auth/login")
  Object login(
      @RequestBody Map<String, Object> b, HttpServletRequest req, HttpServletResponse res) {
    return s.tx.execute(status -> {
    var u =
        s.first(
            "SELECT * FROM member WHERE email=? FOR UPDATE", str(b, "email", 254).toLowerCase(Locale.ROOT));
    String pwd = b.get("password") instanceof String raw ? raw : "";
    String hash = u == null ? "" : (String) u.get("password_hash");
    if ("1".equals(req.getHeader("X-Study-Guest")) &&
        (u==null || !remoteMember(req,(String)u.get("id")))) throw new Fault(401,"INVALID_CREDENTIALS");
    if (u == null || !matches(pwd, hash)) throw new Fault(401, "INVALID_CREDENTIALS");
    return signIn((String) u.get("id"), req, res, Boolean.TRUE.equals(b.get("remember")));
    });
  }

  // The loopback gateway validates the beta pass or invitation. Still require
  // credentials / OAuth / a device grant. Never admit the administrator.
  boolean remoteMember(HttpServletRequest req,String id) {
    if(admin.equals(id))return false;
    return ("127.0.0.1".equals(req.getRemoteAddr()) && DeviceLogin.guest(req)
        && "1".equals(req.getHeader("X-Study-Access"))) || trialMember(id);
  }

  // Legacy temporary invitation tunnels retain their enrolment list.
  boolean trialMember(String id) {
    String runtime=System.getenv("ZKM_V5_RUNTIME");
    if(runtime==null || admin.equals(id))return false;
    try(var ids=java.nio.file.Files.lines(java.nio.file.Path.of(runtime,"invite-members.txt"))){
      return ids.anyMatch(id::equals);
    }catch(java.io.IOException e){return false;}
  }

  boolean matches(String pwd, String hash) {
    return !"!KAKAO".equals(hash) && !pwd.isBlank() && pwd.codePointCount(0, pwd.length()) <= 128
            && (hash.startsWith("{p}")
                ? longPasswords.matches(pwd, hash.substring(3))
                : (pwd.getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= 72
                    && passwords.matches(pwd, hash)));
  }

  Object signIn(String id, HttpServletRequest req, HttpServletResponse res, boolean remember) {
    // Only transfer ownership from this very session, after verifying the same
    // principal's credentials. Another browser still needs explicit handover.
    String previous = req.getSession(false) != null && id.equals(req.getRemoteUser())
        ? StudyControl.device() : null;
    devices.forget(req,res);
    if (req.getSession(false) != null) req.getSession().invalidate();
    bind(id,req,res);
    if (previous != null)
      s.db.update("UPDATE study_controller SET device=? WHERE user_id=? AND device=?",
          StudyControl.device(), id, previous);
    if(remember)devices.issue(id,req,res);
    return me(() -> id);
  }

  void bind(String id,HttpServletRequest req,HttpServletResponse res) {
    var auth = UsernamePasswordAuthenticationToken.authenticated(id, null, List.of());
    var ctx = SecurityContextHolder.createEmptyContext();
    ctx.setAuthentication(auth);
    SecurityContextHolder.setContext(ctx);
    contexts.saveContext(ctx, req, res);
    sessions.track(id, req.getSession());
  }

  static String nickname(Map<String, Object> body) {
    String value = Store.str(body, "nickname", 20);
    if (value.length() < 2 || value.contains("<") || value.contains(">"))
      throw new Fault(422, "VALIDATION_FAILED");
    return value;
  }

  @PostMapping("/auth/logout")
  Object logout(HttpServletRequest req, HttpServletResponse res, java.security.Principal principal) {
    devices.forget(req,res);
    releaseRoom(principal.getName());
    if (req.getSession(false) != null) req.getSession().invalidate();
    SecurityContextHolder.clearContext();
    return Map.of("ok", true);
  }

  void releaseRoom(String uid) {
    s.tx.executeWithoutResult(
        status -> {
          s.require("SELECT id FROM member WHERE id=? FOR UPDATE", uid);
          rooms.orderControllerChanges(uid);
          var m = rooms.membership(uid);
          if (m != null) {
            String room = (String) m.get("roomId");
            s.require("SELECT id FROM room WHERE id=? FOR UPDATE", room);
            s.db.update("DELETE FROM membership WHERE id=?", m.get("id"));
            SystemLines.leave(s,(String)m.get("roomId"),uid);
            rooms.changed(room);
            rooms.after(
                () ->
                    rooms.actors.computeIfPresent(
                        uid, (k, a) -> a.member.equals(m.get("id")) ? null : a));
          }
        });
  }

  @GetMapping("/me")
  Object me(java.security.Principal p) {
    var profile =
        s.require(
            "SELECT id,email,nickname,bio,avatar,share_state AS shareState,COALESCE((SELECT"
                + " share_follows FROM profile_preferences WHERE user_id=member.id),TRUE) AS"
                + " shareFollows FROM member WHERE id=?",
            p.getName());
    if (String.valueOf(profile.get("email")).endsWith("@identity.0km.invalid")) profile.put("email","");
    profile.put("canAdmin", !admin.isBlank() && admin.equals(p.getName()));
    profile.put("shareFollows", Community.visible(profile.get("shareFollows")));
    return profile;
  }
}
