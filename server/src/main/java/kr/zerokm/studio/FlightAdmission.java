package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.web.bind.annotation.*;

@RestController
class FlightAdmission {
  private final Store s;
  private final StudyFlights flights;
  private final FlightExit exit;
  private final StudySignals signals;
  private final Rooms rooms;
  private final BreakGames games;
  private final TransactionTemplate tx;
  FlightAdmission(Store s,StudyFlights flights,FlightExit exit,StudySignals signals,Rooms rooms,BreakGames games){
    this.s=s;this.flights=flights;this.exit=exit;this.signals=signals;this.rooms=rooms;this.games=games;
    tx=new TransactionTemplate(s.tx.getTransactionManager());
    tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
  }

  private int count(String id){
    return s.db.queryForObject("SELECT COUNT(*) FROM study_passenger WHERE flight_id=?",Integer.class,id);
  }

  // Only the actual active gate is surrendered. Other future reservations are
  // independent. A prompt contains a fingerprint, never a client-chosen exit ID.
  @PostMapping("/api/v1/study-flights/{id}/enter")
  Object enter(Principal user,@PathVariable String id,@RequestBody Map<String,Object> b){
    String uid=user.getName();
    return tx.execute(status->{
      s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
      var owner=StudyControl.owner(s,uid);
      var prior=flights.j.active(uid);
      String previous=prior!=null?(String)prior.get("partyId"):StudyControl.waiting(s,uid,owner);
      var ids=new TreeSet<String>();
      ids.add(id);
      if(previous!=null)ids.add(previous);
      for(String flight:ids)s.require("SELECT id FROM study_flight WHERE id=? FOR UPDATE",flight);
      var room=flights.room(id,false);
      long now=number(room,"serverMs");
      var passenger=s.first(StudyFlights.RIDER,id,uid);
      boolean open="SCHEDULED".equals(room.get("phase")) ||
        ("FLYING".equals(room.get("phase")) && now<=number(room,"cutoff"));
      if(passenger==null){
        flights.invites.check(id,b.get("invite"));
        if(count(id)>=number(room,"capacity"))throw new Fault(409,"ROOM_FULL");
      }
      if(!open && !(passenger!=null && passenger.get("readyMs")!=null && "FLYING".equals(room.get("phase"))))
        throw new Fault(410,"CANCELLED".equals(room.get("phase"))?"ROOM_CANCELLED":
            "FLYING".equals(room.get("phase"))?"ALREADY_DEPARTED":"INVITE_EXPIRED");
      if(number(room,"revision")!=number(b,"revision"))throw new Fault(409,"VERSION_CONFLICT");
      if(prior!=null && id.equals(previous)){
        return obj("room",flights.view(id,uid),"rejoined",true);
      }
      var focus=flights.focus.active(uid);
      var m=rooms.membership(uid);
      boolean moved=StudyControl.other(owner)&&StudyControl.live(s,uid,owner);
      if(prior==null && previous!=null && !previous.equals(StudyControl.waiting(s,uid,owner)))previous=null;
      if(id.equals(previous))previous=null;
      String old=previous;
      boolean switching=m!=null || focus!=null || prior!=null || old!=null || moved;
      if(switching){
        var oldFlight=old==null?null:flights.room(old,false);
        var seat=old==null?null:s.first(StudyFlights.RIDER,old,uid);
        var space=m==null?null:s.require("""
          SELECT sp.name,(SELECT COUNT(*) FROM membership WHERE room_id=r.id) AS n
          FROM room r JOIN study_space sp ON sp.id=r.space_id WHERE r.id=?
          """,m.get("roomId"));
        var lastLocation=focus!=null&&m==null&&prior==null&&old==null?s.first(
          "SELECT sp.name,sp.slug FROM focus_keepsake c JOIN study_space sp ON sp.id=c.space_id WHERE c.session_id=?",focus.get("id")):null;
        var route=prior==null?null:(Map<?,?>)prior.get("routeSnapshot");
        String name=space!=null?(String)space.get("name"):oldFlight!=null?(String)oldFlight.get("name"):
          route!=null?route.get("name")+"행 비행":lastLocation!=null?(String)lastLocation.get("name"):"개인 공부";
        boolean host=oldFlight!=null&&uid.equals(oldFlight.get("hostId"));
        int n=old!=null?count(old):space!=null?(int)number(space,"n"):1;
        boolean close=host&&n==1;
        var proof=Arrays.asList(uid,id,room.get("revision"),old,seat,host,close,
          oldFlight==null?null:oldFlight.get("revision"),prior==null?null:prior.get("id"),
          m==null?null:m.get("id"),m==null?null:m.get("controllerVersion"),
          focus==null?null:focus.get("id"),focus==null?null:focus.get("version"),
          owner==null?null:owner.get("generation"));
        String stamp=digest(s.encode(proof).getBytes(StandardCharsets.UTF_8));
        if(!stamp.equals(b.get("confirm")) || (close&&!Boolean.TRUE.equals(b.get("close")))){
          return obj("conflict",obj("name",name,"count",n,"host",host,"close",close,"otherDevice",moved,
            "stamp",stamp,"previous",old,"slug",m!=null?m.get("slug"):lastLocation==null?null:lastLocation.get("slug"),"flying",prior!=null,
            "seat",seat==null?null:seat.get("seat"),"seconds",focus==null?0:focus.get("focusedSeconds"),
            "state",focus!=null?focus.get("state"):old!=null?"WAITING":"PRESENT"));
        }
      }
      // Hold the last seat before touching the previous activity. Nothing is
      // observable outside this transaction until old and new states commit.
      if(passenger==null)flights.reserve(uid,id,b,room,open,now);
      if(prior!=null){
        String trip=(String)prior.get("id");
        var ended=exit.exitLocked(uid,trip);
        if(!"LEFT".equals(ended.get("state")))throw new Fault(409,"VERSION_CONFLICT");
      }else if(old!=null){
        GateChat.announce(s,old,uid,false);
        FlightExit.release(s,old,uid);
      }
      if(focus!=null && (prior==null || !Objects.equals(focus.get("id"),prior.get("focusId"))))
        flights.focus.end((String)focus.get("id"),Math.min(System.currentTimeMillis(),number(focus,"startedMs")+Focus.DAY),"ROOM_SWITCH");
      if(m!=null)rooms.leave(uid,(String)m.get("roomId"),obj("controllerVersion",m.get("controllerVersion"),
          "tabId",m.get("tabId"),"expectedVersion",m.get("version")));
      StudyControl.claim(s,uid,id);
      var result=flights.view(id,uid);
      if(passenger==null||switching)rooms.after(()->{
        if(m!=null)games.departed(uid,(String)m.get("id"));
        if(prior!=null)games.departed(uid,(String)prior.get("id"));
        if(old!=null)signals.changed(old);
        signals.changed(id);
      });
      return obj("room",result,"rejoined",passenger!=null);
    });
  }
}
