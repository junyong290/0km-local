package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.security.Principal;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me/passport")
class Passport {
  private final Store s;

  Passport(Store store) {
    s = store;
  }

  // A membership is transient. Keep the starting space even if the timer outlives the visit.
  static void rememberSpace(Store s, String id, String user) {
    s.db.update("""
        INSERT INTO focus_keepsake(session_id, space_id)
        SELECT ?, r.space_id FROM membership m JOIN room r ON r.id=m.room_id
        WHERE m.user_id=? AND (m.expires_at IS NULL OR m.expires_at>CURRENT_TIMESTAMP(3))
        """, id, user);
  }

  // Only copy the saved wardrobe specification. No renderer, model or image I/O on the timer path.
  static void seal(Store s, String id) {
    s.db.update("""
        INSERT INTO focus_keepsake(session_id, space_id, outfit)
        SELECT f.id, r.space_id, COALESCE(o.outfit,'{}')
        FROM focus_session f
        LEFT JOIN atlas_outfit o ON o.user_id=f.user_id
        LEFT JOIN membership m ON m.user_id=f.user_id AND (m.expires_at IS NULL OR m.expires_at>CURRENT_TIMESTAMP(3))
        LEFT JOIN room r ON r.id=m.room_id
        WHERE f.id=?
        ON DUPLICATE KEY UPDATE space_id=COALESCE(focus_keepsake.space_id,VALUES(space_id)),
                                outfit=COALESCE(focus_keepsake.outfit,VALUES(outfit))
        """, id);
  }

  static final String LOCATION_FIELDS = """
             sp.name AS spaceName, sp.slug,
             COALESCE(s.metadata->>'$.origin',r.origin) AS origin,
             COALESCE(s.metadata->>'$.arrivalAirport',d.airport) AS airport,
             COALESCE(s.metadata->>'$.name',d.name) AS destination,
      """;
  static final String LOCATION_JOINS = """
      LEFT JOIN focus_keepsake k ON k.session_id=f.id
      LEFT JOIN study_space sp ON sp.id=k.space_id
      LEFT JOIN journey j ON j.id=(SELECT leg.id FROM journey leg WHERE leg.focus_id=f.id
        AND leg.user_id=f.user_id ORDER BY leg.start_ms DESC, leg.id DESC LIMIT 1)
      LEFT JOIN journey_exit e ON e.journey_id=j.id AND e.user_id=f.user_id
      LEFT JOIN journey_route_snapshot s ON s.journey_id=j.id
      LEFT JOIN trip_draft t ON t.id=j.draft_id AND t.user_id=f.user_id
      LEFT JOIN route r ON r.id=t.route_id
      LEFT JOIN destination d ON d.id=r.destination_id
      """;

  // Rank just the owner's ended sessions. One continued timer can span several flights.
  // Choose the most recent leg and fetch only this page's intervals and artwork metadata.
  private static final String PAGE = """
      WITH pages AS (
        SELECT id, ROW_NUMBER() OVER w AS positionNo, COUNT(*) OVER () AS total,
               LAG(id) OVER w AS newer, LEAD(id) OVER w AS older
        FROM focus_session WHERE user_id=? AND state='ENDED'
        WINDOW w AS (ORDER BY ended_ms DESC, id DESC)
      )
      SELECT p.*, f.started_ms AS startedMs, f.zone, k.memo,
             COALESCE(k.outfit, e.outfit) AS savedLook, COALESCE(e.seat, t.seat_id) AS seat,
             COALESCE(ph.revision, 0) AS photoRevision, ph.kind AS photoKind,
      """ + LOCATION_FIELDS + """
             (SELECT COALESCE(SUM(GREATEST(0,i.end_ms-i.start_ms)),0) DIV 1000
              FROM focus_interval i WHERE i.session_id=f.id) AS focusedSeconds
      FROM pages p JOIN focus_session f ON f.id=p.id
      LEFT JOIN passport_photo ph ON ph.session_id=f.id
      """ + LOCATION_JOINS;

  @GetMapping
  Object get(Principal principal, @RequestParam(required = false) String id) {
    String uid = principal.getName();
    var row = id == null
        ? s.first(PAGE + " WHERE p.positionNo=1", uid)
        : s.require(PAGE + " WHERE p.id=?", uid, id);
    if (row == null) return obj("total", 0);
    var date = Instant.ofEpochMilli(((Number) row.remove("startedMs")).longValue())
        .atZone(ZoneId.of((String) row.remove("zone"))).toLocalDate();
    row.put("date", date.toString());
    row.put("completed", s.rows("""
        SELECT i.id,i.title FROM focus_item x JOIN plan_item i ON i.id=x.item_id
        JOIN study_plan p ON p.id=i.plan_id
        WHERE x.session_id=? AND p.user_id=? AND i.done=TRUE ORDER BY x.linked_ms,i.id
        """,row.get("id"),uid));
    Object look = row.remove("savedLook");
    if (look != null) {
      try {
        row.put("outfit", s.decode(look.toString()));
      } catch (RuntimeException ignored) {
        // An unreadable legacy outfit must not hide the page.
      }
    }
    return row;
  }

  @PutMapping("/{id}/memo")
  Object memo(Principal principal, @PathVariable String id, @RequestBody Map<String,Object> body) {
    if (!(body.get("memo") instanceof String text) || text.codePointCount(0,text.length()) > 100
        || text.codePoints().anyMatch(ch -> Character.isISOControl(ch) || ch == 0x2028 || ch == 0x2029))
      throw new Fault(422, "VALIDATION_FAILED");
    return s.tx.execute(tx -> {
      s.require("SELECT id FROM focus_session WHERE user_id=? AND id=? AND state='ENDED' FOR UPDATE",
          principal.getName(), id);
      s.db.update("""
          INSERT INTO focus_keepsake(session_id,memo) VALUES(?,?)
          ON DUPLICATE KEY UPDATE memo=VALUES(memo)
          """, id, text.isBlank() ? null : text);
      return obj("id", id);
    });
  }
}
