package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/community/listings")
class Listings {
  final Store s;
  Listings(Store s){this.s=s;}

  @GetMapping
  Object list(Principal p){
    var rows=s.rows("""
        SELECT l.id,l.title,l.intro,l.owner_id AS owner,m.nickname,COALESCE(o.outfit->>'$.kind',m.avatar) AS avatar,
            COALESCE(l.flight_id,l.room_id) AS target,IF(l.room_id IS NULL,'FLIGHT','SPACE') AS mode
        FROM community_listing l JOIN member m ON m.id=l.owner_id LEFT JOIN atlas_outfit o ON o.user_id=m.id
        LEFT JOIN study_flight f ON f.id=l.flight_id
        WHERE l.owner_id=? OR (f.phase='SCHEDULED' AND f.departure>? AND f.host_id=l.owner_id)
          OR EXISTS(SELECT 1 FROM membership r WHERE r.room_id=l.room_id AND r.user_id=l.owner_id)
        ORDER BY l.created_ms DESC LIMIT 40
        """,p.getName(),System.currentTimeMillis());
    for(var row:rows){
      String mode=(String)row.get("mode"),id=(String)row.get("target");
      var trip=TravelOffers.trip(s,mode,id,(String)row.get("owner"),false);
      trip.remove("visitId");
      row.put("trip",trip);
      if("ENDED".equals(trip.get("status"))) continue;
      String from=mode.equals("FLIGHT")?"study_passenger x":"membership x";
      String field=mode.equals("FLIGHT")?"flight_id":"room_id";
      // A public listing does not make private passengers discoverable to strangers.
      boolean aboard=s.first("SELECT user_id FROM "+from+" WHERE x."+field+"=? AND x.user_id=?",id,p.getName())!=null;
      row.put("crew",s.rows("SELECT "+(aboard?"m.id,m.nickname,":"")+"COALESCE(o.outfit->>'$.kind',m.avatar) AS avatar,x.user_id=? AS mine,x.user_id=? AS host FROM "+from+
          " JOIN member m ON m.id=x.user_id LEFT JOIN atlas_outfit o ON o.user_id=m.id WHERE x."+field+"=?",p.getName(),row.get("owner"),id));
    }
    return rows;
  }

  @PostMapping
  Object publish(Principal p,@RequestBody Map<String,Object> b){
    String id=str(b,"id",36),uid=p.getName(),mode=str(b,"mode",8);
    return s.tx.execute(tx->{
      if(!Boolean.TRUE.equals(b.get("publish"))||!"OPEN".equals(TravelOffers.trip(s,mode,id,uid,true).get("status")))
        throw new Fault(403,"FORBIDDEN");
      String key=s.id();
      if(s.db.update("INSERT IGNORE INTO community_listing VALUES(?,?,?,?,?,?,?)",key,uid,
          mode.equals("FLIGHT")?id:null,mode.equals("SPACE")?id:null,str(b,"title",80),str(b,"intro",300),System.currentTimeMillis())!=1)
        throw new Fault(409,"VERSION_CONFLICT");
      return obj("id",key);
    });
  }

  @DeleteMapping("/{id}")
  Object remove(Principal p,@PathVariable String id){
    if(s.db.update("DELETE FROM community_listing WHERE id=? AND owner_id=?",id,p.getName())==0)throw new Fault(403,"FORBIDDEN");
    return obj("ok",true);
  }
}
