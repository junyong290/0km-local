package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me")
class TravelFriends {
  final Store s;
  TravelFriends(Store s){this.s=s;}

  // Activity is opt-in, independent of the legacy public focus preference.
  @PostMapping("/presence")
  Object presence(Principal p,@RequestBody Map<String,Object> body){
    String uid=p.getName();
    s.db.update("""
        INSERT INTO travel_presence(user_id,last_ms) VALUES(?,?)
        ON DUPLICATE KEY UPDATE last_ms=VALUES(last_ms)
        """,uid,System.currentTimeMillis());
    if(body.get("visible") instanceof Boolean visible){
      s.db.update("UPDATE travel_presence SET visible=? WHERE user_id=?",visible,uid);
      for(var r:s.rows("SELECT IF(lo=?,hi,lo) AS peer FROM travel_pair WHERE friends=1 AND ? IN(lo,hi)",uid,uid))
        Inbox.refresh(s,(String)r.get("peer"));
    }
    return s.require("SELECT visible FROM travel_presence WHERE user_id=?",uid);
  }

  @GetMapping({"/friends","/friends/{id}"})
  Object friends(Principal p,@PathVariable(required=false) String id,
                 @RequestParam(required=false) String flight){
    String uid=p.getName();
    // Cabin speaker IDs are scoped. Only a fellow passenger can resolve one.
    if(flight!=null && id!=null){
      s.require(StudyFlights.RIDER,flight,uid);
      String speaker=id;
      id=s.rows("SELECT user_id FROM study_passenger WHERE flight_id=?",flight).stream()
          .map(row->(String)row.get("user_id")).filter(u->CabinChat.speaker(flight,u).equals(speaker))
          .findFirst().orElseThrow(()->new Fault(404,"NOT_FOUND"));
    }
    String sql="""
        SELECT m.id,m.nickname,COALESCE(o.outfit->>'$.kind',m.avatar) AS avatar,
          CASE WHEN m.id=? THEN 'SELF' WHEN IF(t.lo=?,t.lo_block,t.hi_block) THEN 'BLOCKED'
          WHEN t.lo_block OR t.hi_block THEN 'UNAVAILABLE' WHEN t.friends THEN 'FRIEND'
          WHEN t.sender=? THEN 'SENT' WHEN t.sender=m.id THEN 'RECEIVED' ELSE 'NONE' END AS relation,
          t.request_id AS requestId,
          CASE WHEN t.friends AND a.visible THEN
            CASE WHEN a.last_ms<? THEN '오프라인'
            WHEN EXISTS(SELECT 1 FROM journey j WHERE j.user_id=m.id AND j.state='ACTIVE' AND j.end_ms>?) THEN '비행 중'
            WHEN EXISTS(SELECT 1 FROM focus_session f WHERE f.active_user=m.id AND f.state='FOCUS') THEN '집중 중'
            ELSE '온라인' END END AS activity
        """+(id==null?"":",m.bio,o.outfit ")+"""
        FROM member m LEFT JOIN atlas_outfit o ON o.user_id=m.id
        LEFT JOIN travel_presence a ON a.user_id=m.id
        LEFT JOIN travel_pair t ON t.lo=LEAST(m.id,?) AND t.hi=GREATEST(m.id,?)
        """;
    long now=System.currentTimeMillis();
    if(id==null)return s.rows(sql+" WHERE (t.lo=? OR t.hi=?) AND (t.sender IS NOT NULL OR t.friends OR IF(t.lo=?,t.lo_block,t.hi_block)) ORDER BY m.nickname",
        uid,uid,uid,now-90000,now,uid,uid,uid,uid,uid);
    var row=s.require(sql+" WHERE m.id=?",uid,uid,uid,now-90000,now,uid,uid,id);
    if(Set.of("BLOCKED","UNAVAILABLE").contains(row.get("relation"))){row.remove("bio");row.remove("outfit");}
    return row;
  }

  static boolean linked(Store s,String uid,String other){
    return s.first("SELECT lo FROM travel_pair WHERE lo=LEAST(?,?) AND hi=GREATEST(?,?) AND friends=1 FOR UPDATE",
        uid,other,uid,other)!=null;
  }

  @PostMapping("/friends")
  Object change(Principal p,@RequestBody Map<String,Object> b){
    String uid=p.getName(),other=str(b,"id",36),op=str(b,"action",12);
    if(uid.equals(other)||!other.matches("[a-f0-9-]{36}"))throw new Fault(422,"VALIDATION_FAILED");
    String lo=uid.compareTo(other)<0?uid:other,hi=lo.equals(uid)?other:uid;
    return s.tx.execute(tx->{
      // Request pairs always lock in the same order, even for simultaneous cross-requests.
      for(String u:List.of(lo,hi))s.require("SELECT id FROM member WHERE id=? FOR UPDATE",u);
      s.db.update("INSERT IGNORE INTO travel_pair(lo,hi) VALUES(?,?)",lo,hi);
      var t=s.require("SELECT * FROM travel_pair WHERE lo=? AND hi=? FOR UPDATE",lo,hi);
      boolean blocked=Community.visible(t.get("lo_block"))||Community.visible(t.get("hi_block"));
      boolean friends=Community.visible(t.get("friends"));
      String sender=(String)t.get("sender"),key=(String)t.get("request_id");
      if(Set.of("accept","decline","cancel","remove").contains(op) &&
          (key==null || !key.equals(b.get("requestId"))))throw new Fault(409,"VERSION_CONFLICT");
      switch(op){
        case "request" -> {
          if(blocked)throw new Fault(403,"FORBIDDEN");
          if(sender!=null || friends)throw new Fault(409,"VERSION_CONFLICT");
          long now=System.currentTimeMillis();
          if(now-number(t,"requested_ms")<60000 || s.first("SELECT id FROM atlas_notice WHERE actor=? AND kind='REQUEST' AND created_ms>? LIMIT 1 OFFSET 9",uid,now-60000)!=null)
            throw new Fault(429,"RATE_LIMITED");
          key=s.id();
          s.db.update("UPDATE travel_pair SET sender=?,requested_ms=?,request_id=? WHERE lo=? AND hi=?",uid,now,key,lo,hi);
          Inbox.send(s,other,uid,"REQUEST",key,"","request:"+key);
        }
        case "block","unblock" -> {
          String col=uid.equals(lo)?"lo_block":"hi_block";
          if(op.equals("unblock"))s.db.update("UPDATE travel_pair SET "+col+"=0 WHERE lo=? AND hi=?",lo,hi);
          else s.db.update("UPDATE travel_pair SET "+col+"=1,friends=0,sender=NULL,request_id=NULL WHERE lo=? AND hi=?",lo,hi);
        }
        case "accept","cancel","decline","remove" -> {
          if(blocked || (friends?!op.equals("remove"):op.equals("remove") ||
              !Objects.equals(sender,op.equals("cancel")?uid:other)))throw new Fault(403,"FORBIDDEN");
          boolean accept=op.equals("accept");
          s.db.update("UPDATE travel_pair SET sender=NULL,friends=?,request_id=? WHERE lo=? AND hi=?",accept,accept?key:null,lo,hi);
          if(accept)Inbox.send(s,other,uid,"FRIEND",key,"","accepted:"+key);
        }
        default -> throw new Fault(422,"VALIDATION_FAILED");
      }
      if(sender!=null && !op.equals("unblock"))
        s.db.update("UPDATE atlas_notice SET seen=1 WHERE target=? AND kind='REQUEST'",key);
      if(op.equals("remove")||op.equals("block"))
        s.db.update("UPDATE travel_offer SET state='REVOKED' WHERE ((sender=? AND recipient=?) OR (sender=? AND recipient=?)) AND state='PENDING'",uid,other,other,uid);
      Inbox.refresh(s,uid);
      Inbox.refresh(s,other);
      return obj("ok",true);
    });
  }
}
