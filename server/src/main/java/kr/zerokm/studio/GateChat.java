package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.util.*;

/** Called only inside the passenger check. l: and n: never overlap a cabin or game. */
final class GateChat {
  private GateChat() {}
  private static String key(String id){return UUID.fromString(id).toString().replace("-","");}

  // StudyFlights locks the member and flight before writing, including retries.
  static void send(Store s,String id,String uid,Map<String,Object> b){
    String scope="l:"+key(id),client=str(b,"clientId",64);
    String text=str(b,"text",300).replaceAll("[\\p{Cntrl}&&[^\\n]]","").strip();
    if(text.isBlank())throw new Fault(422,"VALIDATION_FAILED");
    var old=s.first("SELECT c.body FROM chat_command k JOIN room_chat c ON c.id=k.chat_id WHERE k.room_id=? AND k.user_id=? AND k.client_id=?",scope,uid,client);
    if(old!=null){
      if(text.equals(old.get("body")))return;
      throw new Fault(409,"VERSION_CONFLICT");
    }
    if(s.first("SELECT id FROM room_chat WHERE room_id=? AND user_id=? AND created_at>CURRENT_TIMESTAMP(3)-INTERVAL 500000 MICROSECOND LIMIT 1",scope,uid)!=null)
      throw new Fault(429,"CHAT_RATE");
    s.db.update("INSERT INTO room_chat(room_id,user_id,body) VALUES(?,?,?)",scope,uid,text);
    s.db.update("INSERT INTO chat_command VALUES(?,?,?,LAST_INSERT_ID())",uid,scope,client);
  }
  static void announce(Store s,String id,String uid,boolean joined){
    s.db.update("INSERT INTO room_chat(room_id,user_id,body) VALUES(?,?,?)","n:"+key(id),uid,joined?"님이 여행에 합류했어요.":"님이 대기실을 떠났어요.");
  }
  static List<Map<String,Object>> recent(Store s,String id){
    String suffix=key(id);
    var rows=s.rows("""
        SELECT c.id,c.user_id AS author,m.nickname AS name,c.body AS text,c.room_id AS scope,
               CAST(UNIX_TIMESTAMP(c.created_at)*1000 AS SIGNED) AS atMs
        FROM room_chat c JOIN member m ON m.id=c.user_id WHERE c.room_id IN (?,?)
        ORDER BY c.id DESC LIMIT 40
        ""","l:"+suffix,"n:"+suffix);
    for(var m:rows){
      m.put("author",CabinChat.speaker(id,(String)m.get("author")));
      m.put("at",m.remove("atMs"));
      if(m.remove("scope").equals("n:"+suffix)){
        m.put("system",true);
        m.put("text",m.get("name").toString()+m.get("text"));
      }
    }
    return rows.reversed();
  }
}
