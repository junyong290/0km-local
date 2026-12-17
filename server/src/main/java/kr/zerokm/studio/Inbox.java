package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me/notices")
class Inbox {
  private final Store s;
  Inbox(Store s){this.s=s;}
  record Changed(String uid){}
  static void refresh(Store s,String uid){ s.events.publishEvent(new Changed(uid)); }
  static void send(Store s,String uid,String actor,String kind,String target,String detail,String key){
    if(uid.equals(actor))return;
    if(s.db.update("""
        INSERT IGNORE INTO atlas_notice(recipient,actor,kind,target,detail,event_key,created_ms)
        VALUES(?,?,?,?,?,?,?)
        """,uid,actor,kind,target,detail,key,System.currentTimeMillis())>0) refresh(s,uid);
  }

  @GetMapping
  Object list(Principal p,@RequestParam(defaultValue="9223372036854775807") long before,
              @RequestParam(defaultValue="false") boolean unread){
    String uid=p.getName();
    return s.tx.execute(tx->{
      var meta=s.require("SELECT COALESCE(MAX(id),0) AS latest,COUNT(IF(seen=0,1,NULL)) AS unread FROM atlas_notice WHERE recipient=?",uid);
      var rows=s.rows("""
          SELECT n.id,n.kind,n.target,n.detail,n.seen,n.created_ms AS atMs,n.actor,m.nickname,
            COALESCE(o.outfit->>'$.kind',m.avatar) AS avatar,LEFT(c.body,75) AS snippet,
            post.title, f.phase, f.departure, t.state AS offerState,t.destination,
            (pair.sender=n.actor AND pair.friends=0) AS pending
          FROM atlas_notice n LEFT JOIN member m ON m.id=n.actor
          LEFT JOIN atlas_outfit o ON o.user_id=n.actor
          LEFT JOIN comment_entry c ON n.kind='COMMENT' AND c.id=n.detail
          LEFT JOIN post ON n.kind IN ('COMMENT','LIKE') AND post.id=n.target
          LEFT JOIN travel_offer t ON t.id=n.target AND t.recipient=n.recipient
          LEFT JOIN travel_pair pair ON pair.lo=LEAST(n.actor,n.recipient) AND pair.hi=GREATEST(n.actor,n.recipient)
            AND pair.request_id=n.target
          LEFT JOIN study_flight f ON f.id=n.target
          WHERE n.recipient=? AND n.id<? AND (?=0 OR n.seen=0) ORDER BY n.id DESC LIMIT 20
          """,uid,before,unread);
      for(var row:rows) if("PENDING".equals(row.get("offerState")))
        row.put("trip",TravelOffers.inspect(s,uid,(String)row.get("target"),false));
      meta.put("items",rows);
      return meta;
    });
  }

  @PostMapping("/read")
  Object read(Principal p,@RequestBody Map<String,Object> body){
    String uid=p.getName();
    boolean all=body.containsKey("through");
    if(s.db.update("UPDATE atlas_notice SET seen=1 WHERE recipient=? AND seen=0 AND id"+(all?"<=?":"=?"),
        uid,number(body,all?"through":"id"))>0)refresh(s,uid);
    return obj("ok",true);
  }
}
