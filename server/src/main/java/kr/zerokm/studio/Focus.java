package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.security.Principal;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.web.bind.annotation.*;

@Service
class Focus {
  final Store s;

  Focus(Store s) {
    this.s = s;
  }

  static final long DAY = 86_400_000;
  static final String SESSION =
      "SELECT id,state,version,zone AS timezone,started_ms AS startedMs,ended_ms AS"
          + " endedMs,target_minutes AS targetMinutes FROM focus_session ";

  Map<String, Object> show(String uid, String id) {
    var f = s.require(SESSION + "WHERE user_id=? AND id=?", uid, id);
    long now =
        Math.min(System.currentTimeMillis(), ((Number) f.get("startedMs")).longValue() + DAY);
    long ms =
        s.db.queryForObject(
            "SELECT COALESCE(SUM(GREATEST(0,COALESCE(end_ms,?)-start_ms)),0) FROM focus_interval"
                + " WHERE session_id=?",
            Long.class,
            now,
            id);
    f.put("startedAt", Instant.ofEpochMilli(((Number) f.get("startedMs")).longValue()).toString());
    f.put("focusedSeconds", ms / 1000);
    long goal = ((Number) f.get("targetMinutes")).longValue() * 60_000;
    var context =
        s.first(
            "SELECT plan_id AS planId,goal_reached_ms AS reached,end_reason AS endReason FROM"
                + " focus_context WHERE session_id=?",
            id);
    Long reached = context == null ? null : (Long) context.get("reached");
    if (ms >= goal && reached == null) {
      long remaining = goal;
      for (var segment :
          s.rows(
              "SELECT start_ms AS startMs,COALESCE(end_ms,?) AS endMs FROM focus_interval WHERE"
                  + " session_id=? ORDER BY start_ms,id",
              now,
              id)) {
        long start = ((Number) segment.get("startMs")).longValue();
        long elapsed = ((Number) segment.get("endMs")).longValue() - start;
        if (elapsed >= remaining) {
          reached = start + remaining;
          break;
        }
        remaining -= elapsed;
      }
      if (reached != null)
        s.db.update(
            "INSERT INTO focus_context(session_id,goal_reached_ms) VALUES(?,?) ON DUPLICATE KEY"
                + " UPDATE goal_reached_ms=COALESCE(goal_reached_ms,VALUES(goal_reached_ms))",
            id,
            reached);
    }
    f.put("goalReachedAt", reached == null ? null : Instant.ofEpochMilli(reached).toString());
    f.put("planId", context == null ? null : context.get("planId"));
    f.put("endReason", context == null ? null : context.get("endReason"));
    f.put("serverNow", Instant.now().toString());
    return f;
  }

  void cap(String uid) {
    var active =
        s.first(
            "SELECT id,started_ms FROM focus_session WHERE active_user=? AND started_ms<=? FOR"
                + " UPDATE",
            uid,
            System.currentTimeMillis() - DAY);
    if (active != null) {
      long end = ((Number) active.get("started_ms")).longValue() + DAY;
      end((String) active.get("id"), end, "MAX_SESSION_AGE");
    }
  }

  void end(String id, long now, String reason) {
    s.db.update(
        "UPDATE focus_interval SET end_ms=? WHERE session_id=? AND end_ms IS NULL", now, id);
    s.db.update(
        "UPDATE focus_session SET state='ENDED',ended_ms=?,version=version+1 WHERE id=?", now, id);
    s.db.update(
        "INSERT INTO focus_context(session_id,end_reason) VALUES(?,?) ON DUPLICATE KEY UPDATE"
            + " end_reason=VALUES(end_reason)",
        id,
        reason);
    Passport.seal(s, id);
  }

  Map<String, Object> active(String uid) {
    cap(uid);
    var f = s.first("SELECT id FROM focus_session WHERE active_user=?", uid);
    return f == null ? null : show(uid, (String) f.get("id"));
  }

  Map<String, Object> start(String uid, Map<String, Object> b) {
    var previous = active(uid);
    if (previous != null) throw new Fault(409, "ACTIVE_FOCUS_EXISTS", previous);
    return show(uid, insertAfterActiveCheck(uid, b));
  }

  // Both callers hold the member lock and have already checked active(uid).
  // Boarding only needs the id, so avoid reading the new clock and intervals.
  String insertAfterActiveCheck(String uid, Map<String, Object> b) {
    String zone = str(b, "timezone", 80);
    try {
      ZoneId.of(zone);
    } catch (DateTimeException e) {
      throw new Fault(422, "VALIDATION_FAILED");
    }
    long target = number(b, "targetMinutes");
    if (target < 1 || target > 1440) throw new Fault(422, "VALIDATION_FAILED");
    String planId = b.get("planId") == null ? null : str(b, "planId", 36);
    if (planId != null)
      s.require("SELECT id FROM study_plan WHERE id=? AND user_id=?", planId, uid);
    var pending = Diary.pending(s, uid);
    if (planId == null && pending != null) planId = (String) pending.get("planId");
    String id = s.id();
    long now = System.currentTimeMillis();
    s.db.update(
        "INSERT INTO focus_session(id,user_id,state,zone,started_ms,target_minutes)"
            + " VALUES(?,?,'FOCUS',?,?,?)",
        id,
        uid,
        zone,
        now,
        target);
    s.db.update("INSERT INTO focus_context(session_id,plan_id) VALUES(?,?)", id, planId);
    s.db.update("INSERT INTO focus_interval VALUES(?,?,?,NULL)", s.id(), id, now);
    Passport.rememberSpace(s, id, uid);
    if (pending != null) {
      Diary.link(s, uid, id, (String) pending.get("id"));
      s.db.update("DELETE FROM pending_focus_item WHERE user_id=?", uid);
    }
    return id;
  }

  Map<String, Object> change(String uid, String id, String verb, Map<String, Object> b) {
    cap(uid);
    var f = show(uid, id);
    if (number(b, "expectedVersion") != ((Number) f.get("version")).longValue())
      throw new Fault(409, "VERSION_CONFLICT");
    String state = (String) f.get("state");
    long now = System.currentTimeMillis();
    switch (verb) {
      case "pause" -> {
        if (!state.equals("FOCUS")) throw new Fault(409, "VERSION_CONFLICT");
        s.db.update(
            "UPDATE focus_interval SET end_ms=? WHERE session_id=? AND end_ms IS NULL", now, id);
        s.db.update("UPDATE focus_session SET state='PAUSED',version=version+1 WHERE id=?", id);
      }
      case "resume" -> {
        if (!state.equals("PAUSED")) throw new Fault(409, "VERSION_CONFLICT");
        s.db.update("INSERT INTO focus_interval VALUES(?,?,?,NULL)", s.id(), id, now);
        s.db.update("UPDATE focus_session SET state='FOCUS',version=version+1 WHERE id=?", id);
      }
      case "end" -> {
        if (state.equals("ENDED")) throw new Fault(409, "VERSION_CONFLICT");
        end(id, now, "USER_ENDED");
      }
      default -> throw new Fault(404, "NOT_FOUND");
    }
    return show(uid, id);
  }

  List<Map<String, Object>> records(String uid, LocalDate from, LocalDate to) {
    return records(uid,from,to,null,null);
  }

  // The diary and the statistics share the same midnight split, even across DST.
  List<Map<String, Object>> records(String uid, LocalDate from, LocalDate to,
      LocalDate detailDay, Map<String,Long> sessionMs) {
    cap(uid);
    long clock = System.currentTimeMillis();
    Map<LocalDate, Long> totals = new TreeMap<>();
    for (var row :
        s.rows(
            "SELECT f.id,i.start_ms AS startMs,i.end_ms AS endMs,f.zone,f.started_ms AS startedMs FROM"
                + " focus_interval i JOIN focus_session f ON f.id=i.session_id WHERE f.user_id=?",
            uid)) {
      ZoneId zone = ZoneId.of((String) row.get("zone"));
      long pos = ((Number) row.get("startMs")).longValue(),
          end =
              row.get("endMs") == null
                  ? Math.min(
                      clock, ((Number) row.get("startedMs")).longValue() + DAY)
                  : ((Number) row.get("endMs")).longValue();
      while (pos < end) {
        LocalDate date = Instant.ofEpochMilli(pos).atZone(zone).toLocalDate();
        long next = Math.min(end, date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli());
        if ((from == null || !date.isBefore(from)) && (to == null || !date.isAfter(to)))
          totals.merge(date, next - pos, Long::sum);
        if (date.equals(detailDay)) sessionMs.merge((String) row.get("id"), next-pos, Long::sum);
        pos = next;
      }
    }
    return totals.entrySet().stream()
        .map(e -> obj("date", e.getKey().toString(), "focusedSeconds", e.getValue() / 1000))
        .toList();
  }
}

@RestController
@RequestMapping("/api/v1")
class FocusApi {
  final Focus focus;
  final Store s;
  final Rooms rooms;
  final Journeys journeys;

  FocusApi(Focus f, Store s, Rooms rooms, Journeys journeys) {
    this.focus = f;
    this.s = s;
    this.rooms = rooms;
    this.journeys = journeys;
  }

  @GetMapping("/me/active-state")
  Object active(Principal p) {
    String uid = p.getName();
    return s.tx.execute(
        t -> {
          s.require("SELECT id FROM member WHERE id=? FOR UPDATE", uid);
          var m = rooms.membership(uid);
          return obj(
              "membership",
              m == null ? null : rooms.details(m, true),
              "focus",
              focus.active(uid),
              "draft",
              journeys.currentDraft(uid),
              "journey",
              journeys.active(uid));
        });
  }

  @PostMapping("/focus-sessions")
  Object start(
      Principal p,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(p.getName(), "focus-start", key, b, () -> focus.start(p.getName(), b));
  }

  @PostMapping("/focus-sessions/{id}/{verb:pause|resume|end}")
  Object change(
      Principal p,
      @PathVariable String id,
      @PathVariable String verb,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(
        p.getName(),
        "focus-" + verb + "/" + id,
        key,
        b,
        () -> focus.change(p.getName(), id, verb, b));
  }

  @GetMapping("/focus-sessions/{id}")
  Object get(Principal p, @PathVariable String id) {
    return s.tx.execute(
        t -> {
          focus.cap(p.getName());
          return focus.show(p.getName(), id);
        });
  }

  @GetMapping("/me/focus-records")
  Object records(
      Principal p,
      @RequestParam(required = false) LocalDate from,
      @RequestParam(required = false) LocalDate to) {
    return s.tx.execute(t -> focus.records(p.getName(), from, to));
  }
}
