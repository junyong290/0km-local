package kr.zerokm.studio;

import com.fasterxml.jackson.databind.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.*;

@Component
class Store {
  final JdbcTemplate db;
  @org.springframework.beans.factory.annotation.Autowired
  org.springframework.context.ApplicationEventPublisher events;
  final ObjectMapper json;
  final org.springframework.transaction.support.TransactionTemplate tx;

  Store(
      JdbcTemplate db,
      ObjectMapper json,
      org.springframework.transaction.support.TransactionTemplate tx) {
    this.db = db;
    this.json = json;
    this.tx = tx;
  }

  String id() {
    return UUID.randomUUID().toString();
  }

  List<Map<String, Object>> rows(String sql, Object... args) {
    return db.queryForList(sql, args);
  }

  Map<String, Object> first(String sql, Object... args) {
    var rows = rows(sql, args);
    return rows.isEmpty() ? null : rows.getFirst();
  }

  Map<String, Object> require(String sql, Object... args) {
    var result = first(sql, args);
    if (result == null) throw new Fault(404, "NOT_FOUND");
    return result;
  }

  static Map<String, Object> obj(Object... args) {
    Map<String, Object> v = new LinkedHashMap<>();
    for (int i = 0; i < args.length; i += 2) v.put((String) args[i], args[i + 1]);
    return v;
  }

  static String str(Map<String, Object> body, String key, int max) {
    Object v = body.get(key);
    if (!(v instanceof String s) || s.isBlank() || s.trim().length() > max)
      throw new Fault(422, "VALIDATION_FAILED");
    return s.trim();
  }

  static long number(Map<String, Object> body, String key) {
    if (!(body.get(key) instanceof Number n)) throw new Fault(422, "VALIDATION_FAILED");
    if (n instanceof Integer || n instanceof Long) return n.longValue();
    try {
      return new java.math.BigDecimal(n.toString()).longValueExact();
    } catch (ArithmeticException | NumberFormatException ex) {
      throw new Fault(422, "VALIDATION_FAILED");
    }
  }

  String encode(Object v) {
    try {
      return json.writeValueAsString(v);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  @SuppressWarnings("unchecked")
  Map<String, Object> decode(String v) {
    try {
      return json.readValue(v, LinkedHashMap.class);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  static String digest(byte[] data) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  public Map<String, Object> command(
      String user,
      String op,
      String key,
      Map<String, Object> body,
      Supplier<Map<String, Object>> action) {
    return tx.execute(status -> executeCommand(user, op, key, body, action));
  }

  private Map<String, Object> executeCommand(
      String user,
      String op,
      String key,
      Map<String, Object> body,
      Supplier<Map<String, Object>> action) {
    if (key == null || key.isBlank() || key.length() > 128)
      throw new Fault(422, "IDEMPOTENCY_KEY_REQUIRED");
    require("SELECT id FROM member WHERE id=? FOR UPDATE", user);
    String hashed = digest(encode(new TreeMap<>(body)).getBytes(StandardCharsets.UTF_8));
    var cached =
        first(
            "SELECT payload_hash,result_json FROM command_result WHERE user_id=? AND op=? AND"
                + " cmd_key=?",
            user,
            op,
            key);
    if (cached != null) {
      if (!hashed.equals(cached.get("payload_hash"))) throw new Fault(409, "IDEMPOTENCY_CONFLICT");
      return decode((String) cached.get("result_json"));
    }
    if(op.equals("focus-start")||op.startsWith("join/")||op.startsWith("board/"))
      StudyControl.start(this,user,null);
    else if(op.startsWith("focus-")||op.startsWith("cancel/")||op.equals("takeover")
        ||op.startsWith("leave/")||op.startsWith("sit/")||op.startsWith("stand/"))
      StudyControl.guard(this,user);
    var result = action.get();
    db.update(
        "INSERT INTO command_result VALUES(?,?,?,?,?)", user, op, key, hashed, encode(result));
    return result;
  }
}

class Fault extends RuntimeException {
  final int status;
  final Map<String, Object> currentFocus;

  Fault(int status, String code) {
    this(status, code, null);
  }

  Fault(int status, String code, Map<String, Object> currentFocus) {
    super(code);
    this.status = status;
    this.currentFocus = currentFocus;
  }
}

@RestControllerAdvice
class FaultAdvice {
  @ExceptionHandler(Fault.class)
  ResponseEntity<?> fault(Fault f, jakarta.servlet.http.HttpServletRequest req) {
    var response =
        Store.obj(
            "code",
            f.getMessage(),
            "message",
            f.getMessage(),
            "requestId",
            SecurityConfig.failure(req, f.status, f.getMessage()),
            "retryable",
            false);
    if (f.currentFocus != null) response.put("currentFocus", f.currentFocus);
    return ResponseEntity.status(f.status).body(response);
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<?> conflict(jakarta.servlet.http.HttpServletRequest req) {
    return fault(new Fault(409, "DUPLICATE_OR_INVALID_REFERENCE"), req);
  }
}
