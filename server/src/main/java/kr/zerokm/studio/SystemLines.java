package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.util.Map;
import java.util.UUID;
import java.nio.charset.StandardCharsets;

final class SystemLines {
  record Posted(String room,Map<String,Object> payload){}
  static String key(String id,boolean air){
    return (air?"b:":"s:")+UUID.nameUUIDFromBytes(id.getBytes(StandardCharsets.UTF_8)).toString().replace("-","");
  }
  static void add(Store s,String id,String uid,boolean air,String text){
    String channel=key(id,air);
    s.tx.executeWithoutResult(tx->{
      s.db.update("INSERT INTO room_chat(room_id,user_id,body) VALUES(?,?,?)",channel,uid,text);
      if(!air){
        var row=s.require("SELECT LAST_INSERT_ID() AS messageId,nickname FROM member WHERE id=?",uid);
        row.putAll(obj("system",true,"userId",uid,"text",text));
        s.events.publishEvent(new Posted(id,row));
      }
    });
  }
  static void leave(Store s,String room,String user){
    s.db.update("DELETE FROM community_listing WHERE owner_id=? AND room_id=?",user,room);
    s.db.update("UPDATE travel_offer SET state='ENDED' WHERE sender=? AND destination=? AND state='PENDING'",user,room);
    add(s,room,user,false,"님이 공간을 떠났어요.");
  }
}
