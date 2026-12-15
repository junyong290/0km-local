package kr.zerokm.studio;

import java.security.Principal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** A read-only journal. Prefer the airports saved on the user's actual boarding. */
@RestController
class TravelRecords {
  private final Store store;

  TravelRecords(Store store) {
    this.store = store;
  }

  @GetMapping("/api/v1/me/travel-records")
  Object recent(Principal principal) {
    return store.rows(
        """
        SELECT j.id, j.state, CASE WHEN f.state='ENDED' THEN f.id END AS pageId,
               j.start_ms AS startedMs, d.seat_id AS seat, e.focused_ms AS focusedMs, e.left_ms AS leftMs,
               COALESCE(JSON_UNQUOTE(JSON_EXTRACT(s.metadata,'$.origin')),r.origin) AS origin,
               COALESCE(JSON_UNQUOTE(JSON_EXTRACT(s.metadata,'$.arrivalAirport')),dest.airport) AS airport
        FROM journey j
        LEFT JOIN focus_session f ON f.id=j.focus_id AND f.user_id=j.user_id
        JOIN trip_draft d ON d.id=j.draft_id AND d.user_id=j.user_id
        LEFT JOIN journey_exit e ON e.journey_id=j.id
        LEFT JOIN journey_route_snapshot s ON s.journey_id=j.id
        LEFT JOIN route r ON r.id=d.route_id
        LEFT JOIN destination dest ON dest.id=r.destination_id
        WHERE j.user_id=?
        ORDER BY j.start_ms DESC, j.id DESC LIMIT 100
        """, principal.getName());
  }
}
