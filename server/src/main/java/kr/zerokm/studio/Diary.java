package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.time.*;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me/diary")
class Diary {
  private final Store s;
  private final Focus focus;
  private final Community plans;

  Diary(Store s, Focus focus, Community plans) {
    this.s = s;
    this.focus = focus;
    this.plans = plans;
  }

  static LocalDate date(Object input) {
    try {
      LocalDate day = LocalDate.parse(String.valueOf(input));
      if (day.getYear() >= 1000 && day.getYear() <= 9999) return day;
    } catch (DateTimeException ignored) {}
    throw new Fault(422, "VALIDATION_FAILED");
  }

  static void schedule(Store s, String item, Object value) {
    s.db.update("""
        INSERT INTO item_schedule(item_id,scheduled_on) VALUES(?,?)
        ON DUPLICATE KEY UPDATE scheduled_on=VALUES(scheduled_on)
        """,item,date(value));
  }

  static void completion(Store s, String item, boolean done, Map<String,Object> body) {
    long ms = System.currentTimeMillis();
    LocalDate day;
    try {
      ZoneId zone = ZoneId.of(String.valueOf(body.getOrDefault("timezone","Asia/Seoul")));
      day = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate();
    } catch (DateTimeException ex) {
      throw new Fault(422,"VALIDATION_FAILED");
    }
    s.db.update("""
        INSERT INTO item_schedule(item_id,completed_on,completed_ms) VALUES(?,?,?)
        ON DUPLICATE KEY UPDATE completed_on=VALUES(completed_on),completed_ms=VALUES(completed_ms)
        """,item,done ? day : null,done ? ms : null);
    s.db.update("DELETE FROM pending_focus_item WHERE item_id=?",item);
  }

  // Only the next real timer consumes the selection. Browsing rooms and booking seats do not.
  static Map<String,Object> pending(Store s, String uid) {
    return s.first("""
        SELECT i.id,i.plan_id AS planId FROM pending_focus_item w
        JOIN plan_item i ON i.id=w.item_id JOIN study_plan p ON p.id=i.plan_id
        WHERE w.user_id=? AND p.user_id=? AND i.done=FALSE FOR UPDATE
        """,uid,uid);
  }

  static void link(Store s, String uid, String session, String item) {
    s.require("SELECT id FROM focus_session WHERE active_user=? AND id=? FOR UPDATE",uid,session);
    var task = s.require("""
        SELECT i.plan_id AS planId FROM plan_item i JOIN study_plan p ON p.id=i.plan_id
        WHERE i.id=? AND p.user_id=? FOR UPDATE
        """,item,uid);
    s.db.update("""
        INSERT INTO focus_item(session_id,item_id,linked_ms) VALUES(?,?,?)
        ON DUPLICATE KEY UPDATE linked_ms=linked_ms
        """,session,item,System.currentTimeMillis());
    // A session still has at most one primary plan, regardless of how many items it covers.
    s.db.update("UPDATE focus_context SET plan_id=? WHERE session_id=? AND plan_id IS NULL",
        task.get("planId"), session);
  }

  @GetMapping("/tasks")
  Object tasks(Principal principal) {
    return s.rows("""
        SELECT i.id,i.title,i.done,i.plan_id AS planId,p.title AS planTitle,
          CAST(COALESCE(h.scheduled_on,d.plan_date) AS CHAR) AS scheduled,
          CAST(h.completed_on AS CHAR) AS completedOn, x.session_id AS linked,
          w.item_id AS pending
        FROM study_plan p JOIN plan_item i ON i.plan_id=p.id
        LEFT JOIN plan_details d ON d.plan_id=i.plan_id
        LEFT JOIN item_schedule h ON h.item_id=i.id
        LEFT JOIN item_order o ON o.item_id=i.id
        LEFT JOIN focus_session f ON f.active_user=p.user_id
        LEFT JOIN focus_item x ON x.session_id=f.id AND x.item_id=i.id
        LEFT JOIN pending_focus_item w ON w.user_id=p.user_id AND w.item_id=i.id
        WHERE p.user_id=? ORDER BY scheduled DESC,p.title,o.sort_order,i.id
        """,principal.getName());
  }

  @PostMapping("/tasks")
  Object add(Principal p, @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String,Object> body) {
    String uid=p.getName();
    return s.command(uid,"diary-item",key,body,()->{
      String plan;
      if (body.get("planId") != null) plan=str(body,"planId",36);
      else {
        // One ordinary study plan per owner, created lazily for quick entries.
        plan=UUID.nameUUIDFromBytes(("diary/"+uid).getBytes(StandardCharsets.UTF_8)).toString();
        s.db.update("""
            INSERT INTO study_plan(id,user_id,title,goal_minutes) VALUES(?,?,'나의 할 일',25)
            ON DUPLICATE KEY UPDATE id=id
            """,plan,uid);
      }
      date(body.get("scheduled"));
      return obj("id",plans.addItem(p,plan,body).get("id"));
    });
  }

  @PutMapping("/selection")
  @Transactional
  Object choose(Principal p,@RequestBody Map<String,Object> body) {
    String uid=p.getName(), item=str(body,"itemId",36);
    s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
    var row=plans.item(uid,item);
    if (body.get("sessionId") != null) {
      link(s,uid,str(body,"sessionId",36),item);
    } else {
      if (s.first("SELECT id FROM focus_session WHERE active_user=?",uid)!=null)
        throw new Fault(409,"ACTIVE_FOCUS_EXISTS");
      if (Boolean.TRUE.equals(row.get("done"))) throw new Fault(409,"VERSION_CONFLICT");
      s.db.update("""
          INSERT INTO pending_focus_item(user_id,item_id) VALUES(?,?)
          ON DUPLICATE KEY UPDATE item_id=VALUES(item_id)
          """,uid,item);
    }
    return obj("id",item);
  }

  @DeleteMapping("/selection/{item}")
  Object clear(Principal p,@PathVariable String item) {
    s.db.update("DELETE FROM pending_focus_item WHERE user_id=? AND item_id=?",p.getName(),item);
    return obj("ok",true);
  }

  @GetMapping
  @Transactional
  Object read(Principal p,@RequestParam String day) {
    String uid=p.getName();
    LocalDate selected=date(day);
    var month=YearMonth.from(selected);
    var bySession=new LinkedHashMap<String,Long>();
    var days=focus.records(uid,month.atDay(1),month.atEndOfMonth(),selected,bySession);
    var entry=s.first("SELECT title,body,revision FROM diary_entry WHERE user_id=? AND entry_day=?",uid,selected);
    var written=s.db.queryForList("""
        SELECT CAST(entry_day AS CHAR) FROM diary_entry WHERE user_id=? AND entry_day BETWEEN ? AND ?
          AND (title<>'' OR body<>'')
        """,String.class,uid,month.atDay(1),month.atEndOfMonth());
    List<Map<String,Object>> visits=new ArrayList<>();
    if (!bySession.isEmpty()) {
      var params=new ArrayList<Object>();
      params.add(uid);
      params.addAll(bySession.keySet());
      String bind=String.join(",",Collections.nCopies(bySession.size(),"?"));
      // Never sum intervals across a task join. Only the already split seconds belong to this day.
      visits=s.rows("SELECT f.id,f.state,"+Passport.LOCATION_FIELDS+" j.id AS journeyId FROM focus_session f "
          +Passport.LOCATION_JOINS+" WHERE f.user_id=? AND f.id IN ("+bind+") ORDER BY f.started_ms DESC,f.id",
          params.toArray());
      var tasks=new HashMap<String,List<String>>();
      for (var pair : s.rows("""
          SELECT x.session_id AS sessionId,x.item_id AS itemId FROM focus_item x
          JOIN plan_item i ON i.id=x.item_id JOIN study_plan p ON p.id=i.plan_id
          WHERE p.user_id=? AND x.session_id IN (
          """+bind+") ORDER BY x.linked_ms",params.toArray())) {
        tasks.computeIfAbsent((String)pair.get("sessionId"),k->new ArrayList<>()).add((String)pair.get("itemId"));
      }
      for(var visit:visits){
        String id=(String)visit.get("id");
        visit.put("itemIds",tasks.getOrDefault(id,List.of()));
        visit.put("focusedSeconds",bySession.get(id)/1000);
      }
    }
    return obj("entry",entry,"written",written,"days",days,"visits",visits);
  }

  @PutMapping("/{day}")
  @Transactional
  Object write(Principal p,@PathVariable String day,@RequestBody Map<String,Object> payload) {
    var selected=date(day);
    if (!(payload.get("title") instanceof String title) || !(payload.get("body") instanceof String body)
        || title.codePointCount(0,title.length())>160 || title.contains("\n") || title.contains("\r")
        || body.length()>100000) throw new Fault(422,"VALIDATION_FAILED");
    String uid=p.getName();
    s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
    var old=s.first("SELECT title,body,revision FROM diary_entry WHERE user_id=? AND entry_day=? FOR UPDATE",
        uid,selected);
    long version=old==null?0:number(old,"revision");
    if (old!=null && title.equals(old.get("title")) && body.equals(old.get("body")))
      return obj("revision",version);
    if (number(payload,"revision")!=version)throw new Fault(409,"VERSION_CONFLICT");
    s.db.update("""
        INSERT INTO diary_entry(user_id,entry_day,title,body,revision) VALUES(?,?,?,?,?)
        ON DUPLICATE KEY UPDATE title=VALUES(title),body=VALUES(body),revision=VALUES(revision)
        """,uid,selected,title,body,version+1);
    return obj("revision",version+1);
  }
}
