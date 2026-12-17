package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me/offers")
class TravelOffers {
  private final Store s;
  TravelOffers(Store s){this.s=s;}

  // Sending never creates a passenger or membership. Review and admission both
  // read the current destination; no invitation capability is copied to the feed.
  static Map<String,Object> trip(Store s,String mode,String id,String host,boolean lock){
    boolean air=mode.equals("FLIGHT");
    if(!air&&!mode.equals("SPACE"))throw new Fault(422,"VALIDATION_FAILED");
    if(lock)s.require("SELECT id FROM "+(air?"study_flight":"room")+" WHERE id=? FOR UPDATE",id);
    long now=System.currentTimeMillis();
    var r=air?s.first("""
        SELECT f.id,f.name,f.departure,f.arrival,f.capacity,f.phase,
          f.snapshot->>'$.origin' AS origin,f.snapshot->>'$.name' AS destination,
          f.snapshot->>'$.arrivalAirport' AS airport,l.booked_ms AS launching,
          (SELECT COUNT(*) FROM study_passenger WHERE flight_id=f.id) AS count
        FROM study_flight f LEFT JOIN study_launch l ON l.flight_id=f.id WHERE f.id=? AND f.host_id=?
        """,id,host):s.first("""
        SELECT r.id,sp.slug,sp.name,30 AS capacity,m.id AS visitId,
          (SELECT COUNT(*) FROM membership WHERE room_id=r.id) AS count
        FROM room r JOIN study_space sp ON sp.id=r.space_id JOIN membership m ON m.room_id=r.id
        WHERE r.id=? AND m.user_id=? AND (m.expires_at IS NULL OR m.expires_at>CURRENT_TIMESTAMP(3))
        """,id,host);
    if(r==null)return obj("status","ENDED");
    r.put("mode",mode);
    r.put("status",air && "CANCELLED".equals(r.get("phase"))?"CANCELLED":
        air && (r.get("launching")!=null||number(r,"departure")<=now)?"ENDED":
        number(r,"count")>=number(r,"capacity")?"FULL":"OPEN");
    return r;
  }
  static Map<String,Object> inspect(Store s,String uid,String key,boolean lock){
    var offer=s.first("SELECT * FROM travel_offer WHERE id=? AND recipient=? AND state='PENDING'"+(lock?" FOR UPDATE":""),key,uid);
    if(offer==null)return obj("status","ENDED");
    var info=trip(s,(String)offer.get("mode"),(String)offer.get("destination"),(String)offer.get("sender"),false);
    if(!Objects.equals(offer.get("visit_id"),info.remove("visitId")))return obj("status","ENDED");
    return info;
  }

  @GetMapping
  Object choices(Principal p,@RequestParam String mode,@RequestParam String id){
    String uid=p.getName();
    var r=trip(s,mode,id,uid,false);
    if(!"OPEN".equals(r.get("status")))return r;
    var taken=s.rows(mode.equals("FLIGHT")?"SELECT user_id FROM study_passenger WHERE flight_id=?":
        "SELECT user_id FROM membership WHERE room_id=?",id);
    var sent=s.rows("""
        SELECT recipient FROM travel_offer WHERE sender=? AND destination=? AND mode=?
        AND state='PENDING' AND visit_id<=>?
        """,uid,id,mode,r.remove("visitId"));
    r.put("aboard",taken.stream().map(m->m.get("user_id")).toList());
    r.put("sent",sent.stream().map(m->m.get("recipient")).toList());
    return r;
  }

  @PostMapping
  Object send(Principal p,@RequestBody Map<String,Object> b){
    String uid=p.getName(),id=str(b,"id",36),mode=str(b,"mode",8);
    if(!(b.get("friends") instanceof List<?> ids)||ids.isEmpty()||ids.size()>29)throw new Fault(422,"VALIDATION_FAILED");
    var recipients=new TreeSet<String>();
    for(Object u:ids)if(u instanceof String user && user.matches("[0-9a-f-]{36}")&&!uid.equals(user))recipients.add(user);
    if(recipients.size()!=ids.size())throw new Fault(422,"VALIDATION_FAILED");
    return s.tx.execute(tx->{
      s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
      var r=trip(s,mode,id,uid,true);
      if(!"OPEN".equals(r.get("status")))throw new Fault(409,"FULL".equals(r.get("status"))?"ROOM_FULL":"INVITE_CLOSED");
      if(recipients.size()>number(r,"capacity")-number(r,"count"))throw new Fault(409,"ROOM_FULL");
      long now=System.currentTimeMillis();
      if(s.db.queryForObject("SELECT COUNT(*) FROM travel_offer WHERE sender=? AND created_ms>?",Integer.class,uid,now-60000)+ids.size()>30)
        throw new Fault(429,"RATE_LIMITED");
      for(String other:recipients){
        if(!TravelFriends.linked(s,uid,other))throw new Fault(403,"FORBIDDEN");
        if(s.first(mode.equals("FLIGHT")?StudyFlights.RIDER:"SELECT id FROM membership WHERE room_id=? AND user_id=?",id,other)!=null ||
            s.first("""
                SELECT id FROM travel_offer WHERE sender=? AND recipient=? AND
                mode=? AND (created_ms>? OR (destination=? AND visit_id<=>? AND state='PENDING')) LIMIT 1
                """,uid,other,mode,now-30000,id,r.get("visitId"))!=null)throw new Fault(409,"ALREADY_INVITED");
        String key=s.id();
        s.db.update("INSERT INTO travel_offer(id,sender,recipient,mode,destination,visit_id,created_ms) VALUES(?,?,?,?,?,?,?)",
            key,uid,other,mode,id,r.get("visitId"),now);
        Inbox.send(s,other,uid,mode,key,(String)r.get("name"),"invite:"+key);
      }
      Inbox.refresh(s,uid);
      return obj("ok",true);
    });
  }

  @PostMapping("/decline")
  Object decline(Principal p,@RequestBody Map<String,Object> b){
    String key=str(b,"id",36),uid=p.getName();
    return s.tx.execute(tx->{
      if(s.db.update("UPDATE travel_offer SET state='DECLINED' WHERE recipient=? AND id=? AND state='PENDING'",uid,key)!=1)
        throw new Fault(409,"VERSION_CONFLICT");
      s.db.update("UPDATE atlas_notice SET seen=1 WHERE recipient=? AND target=?",uid,key);
      Inbox.refresh(s,uid);
      return obj("ok",true);
    });
  }

  static boolean check(Store s,String uid,String id,String mode,Object token,boolean lock){
    if(uid==null||!(token instanceof String code))return false;
    if(code.startsWith("direct-")){
      var info=inspect(s,uid,code.substring(7),lock);
      if(!id.equals(info.get("id"))||!mode.equals(info.get("mode")))throw new Fault(403,"FORBIDDEN");
      if("FULL".equals(info.get("status")))throw new Fault(409,"ROOM_FULL");
      if(!"OPEN".equals(info.get("status")))throw new Fault(410,"INVITE_EXPIRED");
      return true;
    }
    if(code.startsWith("listing-")){
      var row=s.require("SELECT * FROM community_listing WHERE id=?"+(lock?" FOR UPDATE":""),code.substring(8));
      if(!id.equals(row.get(mode.equals("FLIGHT")?"flight_id":"room_id")))throw new Fault(403,"FORBIDDEN");
      var info=trip(s,mode,id,(String)row.get("owner_id"),false);
      if("ENDED".equals(info.get("status"))||"CANCELLED".equals(info.get("status")))throw new Fault(410,"INVITE_EXPIRED");
      return true;
    }
    return false;
  }

  // Called only on a committed membership transition, never on the invitation preview.
  static void joined(Store s,String uid,String id,String mode,Object token,String name){
    String code=Objects.toString(token,"");
    String owner=null;
    if(code.startsWith("direct-"))owner=(String)s.require("SELECT sender FROM travel_offer WHERE id=? AND recipient=?",code.substring(7),uid).get("sender");
    if(code.startsWith("listing-"))owner=(String)s.require("SELECT owner_id FROM community_listing WHERE id=?",code.substring(8)).get("owner_id");
    if(s.db.update("UPDATE travel_offer SET state='JOINED' WHERE recipient=? AND destination=? AND mode=? AND state='PENDING'",uid,id,mode)>0){
      s.db.update("UPDATE atlas_notice a JOIN travel_offer t ON t.id=a.target SET a.seen=1 WHERE a.recipient=? AND t.destination=? AND t.state='JOINED'",uid,id);
      Inbox.refresh(s,uid);
    }
    if(owner!=null)Inbox.send(s,owner,uid,mode.equals("FLIGHT")?"JOIN":"VISIT",id,name,"join:"+id+uid);
    if(mode.equals("FLIGHT") && s.first("SELECT id FROM community_listing WHERE flight_id=?",id)!=null){
      var f=s.require("SELECT host_id,capacity FROM study_flight WHERE id=?",id);
      if(s.db.queryForObject("SELECT COUNT(*) FROM study_passenger WHERE flight_id=?",Integer.class,id)>=number(f,"capacity"))
        Inbox.send(s,(String)f.get("host_id"),null,"FULL",id,name,"full:"+id);
    }
  }
}
