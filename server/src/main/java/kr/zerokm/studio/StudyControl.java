package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.*;

/** All writes take the member lock first. Browser ownership is distinct from a
 * paid/issued ticket and from whether a focus interval is currently running. */
@RestController
class StudyControl {
  final Store s;
  final Rooms rooms;
  final Focus focus;
  StudyControl(Store s,Rooms rooms,Focus focus){this.s=s;this.rooms=rooms;this.focus=focus;}
  static String device(){
    if(!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attr))return null;
    return digest(attr.getRequest().getSession().getId().getBytes(StandardCharsets.UTF_8));
  }
  static Map<String,Object> owner(Store s,String uid){
    return s.first("SELECT device,generation,gate,seen FROM study_controller WHERE user_id=?",uid);
  }
  static boolean other(Map<String,Object> row){
    String key=device();
    return key!=null&&row!=null&&!key.equals(row.get("device"));
  }
  static void guard(Store s,String uid){
    var row=owner(s,uid);
    if(other(row)&&live(s,uid,row))throw new Fault(409,"DEVICE_MOVED");
  }
  static void claim(Store s,String uid,String gate){
    String key=device();
    if(key==null)return;
    s.db.update("""
        INSERT INTO study_controller(user_id,device,gate,seen) VALUES(?,?,?,?)
        ON DUPLICATE KEY UPDATE generation=generation+IF(device<>VALUES(device) OR NOT(gate<=>VALUES(gate)),1,0),
          gate=VALUES(gate),device=VALUES(device),seen=VALUES(seen),background=FALSE
        """,uid,key,gate,System.currentTimeMillis());
  }
  static void start(Store s,String uid,String gate){
    var row=owner(s,uid);
    if(other(row)&&live(s,uid,row))throw new Fault(409,"DEVICE_MOVED");
    claim(s,uid,gate);
  }
  static String waiting(Store s,String uid,Map<String,Object> row){
    if(row==null||row.get("gate")==null)return null;
    long now=System.currentTimeMillis();
    var g=s.first("""
        SELECT p.flight_id FROM study_passenger p JOIN study_flight f ON f.id=p.flight_id
        WHERE p.user_id=? AND p.flight_id=? AND p.journey_id IS NULL AND f.phase NOT IN ('ARRIVED','CANCELLED')
        AND f.arrival>? AND (p.ready_ms IS NOT NULL OR f.departure>=?)
        """,uid,row.get("gate"),now,now-StudyFlights.GRACE);
    return g==null?null:(String)row.get("gate");
  }
  static boolean live(Store s,String uid,Map<String,Object> row){
    return waiting(s,uid,row)!=null || s.first("""
        SELECT 1 WHERE EXISTS(SELECT id FROM membership WHERE user_id=?) OR
        EXISTS(SELECT id FROM focus_session WHERE active_user=?) OR
        EXISTS(SELECT id FROM journey WHERE active_user=? AND end_ms>?)
        """,uid,uid,uid,System.currentTimeMillis())!=null;
  }

  @PostMapping("/api/v1/me/study-control")
  Object check(Principal principal,@RequestBody Map<String,Object> request){
    String uid=principal.getName();
    return s.tx.execute(tx->{
      s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
      var row=owner(s,uid);
      if(row==null || !live(s,uid,row))return obj("active",false);
      if(other(row)){
        if(!Boolean.TRUE.equals(request.get("take"))||number(request,"generation")!=number(row,"generation"))
          return obj("active",true,"moved",true,"generation",row.get("generation"));
        String tab=str(request,"tabId",80);
        rooms.orderControllerChanges(uid);
        if(s.db.update("""
            UPDATE membership SET tab_id=?,controller_version=controller_version+1,version=version+1,
            expires_at=TIMESTAMPADD(SECOND,60,CURRENT_TIMESTAMP(3)) WHERE user_id=?
            """,tab,uid)>0){
          var m=rooms.membership(uid);
          rooms.after(()->rooms.actor(m));
        }
        claim(s,uid,(String)row.get("gate"));
        row=owner(s,uid);
      }
      s.db.update("UPDATE study_controller SET seen=?,background=? WHERE user_id=?",System.currentTimeMillis(),Boolean.TRUE.equals(request.get("background")),uid);
      return obj("active",true,"gate",row.get("gate"),"generation",row.get("generation"));
    });
  }

  // A missing heartbeat is not a departure. Preserve the seat and the original
  // focus ID and pause only after a sustained loss, never on pagehide alone.
  @Scheduled(fixedDelay=30000)
  public void reconcile(){
    long now=System.currentTimeMillis();
    // Timers on hidden pages may run only once per minute. Give them half
    // an hour, but never let a killed mobile browser count a whole day.
    long until=now-300000,hidden=now-1800000;
    for(var row:s.rows("""
        SELECT c.user_id AS uid FROM study_controller c JOIN focus_session f ON f.active_user=c.user_id
        WHERE c.seen<IF(c.background,?,?) AND f.state='FOCUS'
          AND NOT EXISTS (SELECT 1 FROM membership m WHERE m.user_id=c.user_id AND m.expires_at IS NULL)
        ORDER BY c.seen LIMIT 100
        """,hidden,until)){
      String uid=(String)row.get("uid");
      s.tx.executeWithoutResult(tx->{
        s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
        var lost=s.first("""
            SELECT f.id,c.seen,IF(c.background,1800000,300000) AS grace FROM study_controller c JOIN focus_session f ON f.active_user=c.user_id
            WHERE c.user_id=? AND c.seen<IF(c.background,?,?) AND f.state='FOCUS'
              AND NOT EXISTS (SELECT 1 FROM membership WHERE user_id=? AND expires_at IS NULL)
            """,uid,hidden,until,uid);
        if(lost==null)return;
        focus.cap(uid);
        long stop=number(lost,"seen")+number(lost,"grace");
        if(s.db.update("UPDATE focus_interval SET end_ms=? WHERE session_id=? AND end_ms IS NULL AND start_ms<=?",stop,lost.get("id"),stop)>0)
          s.db.update("UPDATE focus_session SET state='PAUSED',version=version+1 WHERE id=? AND state='FOCUS'",lost.get("id"));
      });
    }
  }
}
