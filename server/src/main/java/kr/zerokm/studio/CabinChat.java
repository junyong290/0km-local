package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Only called after CabinPresence verifies the passenger and active flight.
 * The chat ledger already stores 36-character room keys. Flight keys have a
 * separate namespace from room UUIDs. No new profile fields or migrations. */
final class CabinChat {
  private CabinChat() {}

  static String speaker(String flight, String uid) {
    return UUID.nameUUIDFromBytes((flight + "/" + uid).getBytes(StandardCharsets.UTF_8)).toString();
  }

  static void exchange(Store s, String flight, String user, String ticket,
                       Map<String,Object> body, Map<String,Object> out) {
    String scope = "f:" + UUID.fromString(flight).toString().replace("-", "");
    long after = number(body, "chatAfter");
    if (body.containsKey("chatText")) {
      String text = str(body, "chatText", 500);
      String client = str(body, "clientMessageId", 80);
      // Serialise sends for this flight, including retries. This also orders
      // commits monotonically for readers advancing a message ID cursor.
      String result = s.tx.execute(tx -> {
        s.require("SELECT id FROM study_flight WHERE id=? AND phase NOT IN ('CANCELLED','ARRIVED')"
            + " AND arrival>? FOR UPDATE",flight,System.currentTimeMillis());
        s.require("SELECT ticket FROM study_passenger WHERE flight_id=? AND user_id=? AND ticket=?"
            + " FOR UPDATE",flight,user,ticket);
        var old = s.first("SELECT c.body FROM chat_command k JOIN room_chat c ON c.id=k.chat_id"
            + " WHERE k.room_id=? AND k.user_id=? AND k.client_id=?",scope,user,client);
        if (old != null) return text.equals(old.get("body")) ? "OK" : "CONFLICT";
        if (s.first("SELECT id FROM room_chat WHERE room_id=? AND user_id=?"
            + " AND created_at > CURRENT_TIMESTAMP(3) - INTERVAL 500000 MICROSECOND LIMIT 1",
            scope,user) != null) return "RATE_LIMITED";
        s.db.update("INSERT INTO room_chat(room_id,user_id,body) VALUES(?,?,?)",scope,user,text);
        Long id = s.db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        s.db.update("INSERT INTO chat_command VALUES(?,?,?,?)",user,scope,client,id);
        return "OK";
      });
      out.put("chatResult",result);
    }
    String query = "SELECT c.room_id<>? AS `system`,c.id,c.user_id AS userId,m.nickname,c.body AS text,c.created_at AS createdAt"
        + " FROM room_chat c JOIN member m ON m.id=c.user_id WHERE c.room_id IN (?,?) ";
    var messages = after < 0 ? s.rows(query+"ORDER BY c.id DESC LIMIT 50",scope,scope,SystemLines.key(flight,true)).reversed()
        : s.rows(query+"AND c.id>? ORDER BY c.id LIMIT 50",scope,scope,SystemLines.key(flight,true),after);
    for (var m : messages) m.put("userId",speaker(flight,(String)m.get("userId")));
    out.put("messages",messages);
  }
}
