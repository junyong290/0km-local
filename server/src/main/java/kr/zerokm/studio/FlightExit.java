package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.security.Principal;
import org.springframework.web.bind.annotation.*;

@RestController
class FlightExit {
  final Store s;
  final Journeys trips;
  final Focus focus;

  FlightExit(Store s, Journeys trips, Focus focus) {
    this.s=s;
    this.trips=trips;
    this.focus=focus;
  }

  // Caller holds the flight lock. Only live memberships occupy seats.
  // Prefer a passenger already aboard, then a ready passenger. Break ties by immutable id.
  static void release(Store s,String flight,String uid) {
    s.db.update("UPDATE study_alarm SET status='VOID' WHERE flight_id=? AND user_id=?",flight,uid);
    s.db.update("DELETE FROM study_passenger WHERE flight_id=? AND user_id=?",flight,uid);
    var next=s.first("""
        SELECT user_id AS uid FROM study_passenger WHERE flight_id=?
        ORDER BY journey_id IS NULL,ready_ms IS NULL,ready_ms,user_id LIMIT 1 FOR UPDATE
        """,flight);
    if(next==null) {
      s.db.update("UPDATE study_flight SET phase='CANCELLED',revision=revision+1 WHERE id=? AND phase<>'ARRIVED'",flight);
      s.db.update("UPDATE study_alarm SET status='VOID' WHERE flight_id=?",flight);
    } else {
      if(s.db.update("UPDATE study_flight SET host_id=? WHERE id=? AND host_id=?",next.get("uid"),flight,uid)>0){
        String host=(String)next.get("uid");
        s.db.update("DELETE FROM community_listing WHERE flight_id=?",flight);
        s.db.update("INSERT INTO room_chat(room_id,user_id,body) VALUES(?,?,?)","n:"+flight.replace("-",""),host,"님이 방장이 되었어요.");
        if(s.first("SELECT id FROM study_flight WHERE id=? AND phase='FLYING'",flight)!=null)
          SystemLines.add(s,flight,host,true,"님이 방장이 되었어요.");
      }
    }
  }

  // The journey itself is the retry key, even across browsers. Match boarding's
  // member -> room -> journey -> focus lock order. The scheduler also only
  // transitions ACTIVE rows. Never end another session started after boarding.
  @PostMapping("/api/v1/journeys/{id}/exit")
  java.util.Map<String,Object> exit(Principal principal,@PathVariable String id) {
    String uid=principal.getName();
    return s.tx.execute(tx->{
      s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
      StudyControl.guard(s,uid);
      return exitLocked(uid,id);
    });
  }

  java.util.Map<String,Object> exitLocked(String uid,String id) {
      var room=s.first("""
          SELECT id FROM study_flight WHERE id=(
            SELECT flight_id FROM study_passenger WHERE journey_id=? AND user_id=?
          ) FOR UPDATE
          """,id,uid);
      String flight=room==null?null:(String)room.get("id");
      var trip=s.require("SELECT state,focus_id AS focusId,start_ms AS startMs,end_ms AS endMs,draft_id AS draft FROM journey WHERE id=? AND user_id=? FOR UPDATE",id,uid);
      // Make the first consistent read after taking the journey lock, including on retries.
      if(!"ACTIVE".equals(trip.get("state"))) return trips.trip(uid,id);
      String fid=(String)trip.get("focusId");
      var session=s.require("SELECT state,started_ms AS startMs FROM focus_session WHERE user_id=? AND id=? FOR UPDATE",uid,fid);
      long now=System.currentTimeMillis();
      if(now>=number(trip,"endMs"))return trips.trip(uid,id);
      if(!"ENDED".equals(session.get("state")))
        focus.end(fid,Math.min(now,number(session,"startMs")+Focus.DAY),"FLIGHT_EXIT");
      long ms=s.db.queryForObject("""
          SELECT COALESCE(SUM(GREATEST(0,LEAST(end_ms,?)-GREATEST(start_ms,?))),0)
          FROM focus_interval WHERE session_id=?
          """,Long.class,now,number(trip,"startMs"),fid);
      s.db.update("""
          INSERT INTO journey_exit(journey_id,user_id,flight_id,seat,left_ms,focused_ms,outfit)
          SELECT ?,?,?,d.seat_id,?,?,o.outfit FROM trip_draft d
          LEFT JOIN atlas_outfit o ON o.user_id=d.user_id WHERE d.id=? AND d.user_id=?
          """,id,uid,flight,now,ms,trip.get("draft"),uid);
      s.db.update("UPDATE journey SET state='LEFT',version=version+1 WHERE id=? AND state='ACTIVE'",id);
      if(flight!=null){SystemLines.add(s,flight,uid,true,"님이 비행을 마쳤어요."); release(s,flight,uid);}
      return trips.trip(uid,id);
  }
}
