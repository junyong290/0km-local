package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.security.Principal;
import java.time.*;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/study-flights")
class StudyFlights {
  final Store s;
  final Journeys j;
  final Focus focus;
  final StudyInvites invites;
  static final long GRACE = 300_000;
  static final String ROOM = "SELECT id,host_id AS hostId,name,capacity,zone,departure,arrival,revision,phase,CAST(snapshot AS CHAR) AS facts FROM study_flight WHERE id=?";
  static final String RIDER = "SELECT seat,layout_version AS layoutVersion,ticket,ready_ms AS readyMs,journey_id AS journeyId FROM study_passenger WHERE flight_id=? AND user_id=?";

  private final StudySignals signals;
  StudyFlights(Store s, Journeys j, Focus focus, StudyInvites invites, StudySignals signals) {
    this.signals=signals;
    this.s = s;
    this.j = j;
    this.focus = focus;
    this.invites = invites;
  }

  // Durable dates remain authoritative during restarts. No host lease, browser
  // timer, media callback or notification worker controls the shared clock.
  @Scheduled(fixedDelay = 1000)
  public void depart() {
    long now = System.currentTimeMillis();
    // Avoid locking a range of future departures in the opposite order to
    // reschedule/cancel. Recheck the deadline under the individual row lock.
    for(var row:s.rows("""
        SELECT id FROM study_flight WHERE (phase='SCHEDULED' AND departure<=?)
        OR (phase='FLYING' AND arrival<=?) ORDER BY id
        """,now,now))
      if(s.db.update("""
          UPDATE study_flight SET phase=IF(arrival<=?,'ARRIVED','FLYING')
          WHERE id=? AND ((phase='SCHEDULED' AND departure<=?) OR (phase='FLYING' AND arrival<=?))
          """,now,row.get("id"),now,now)>0){
        String flight=(String)row.get("id");
        var state=s.require("SELECT host_id,phase FROM study_flight WHERE id=?",flight);
        SystemLines.add(s,flight,(String)state.get("host_id"),true,"FLYING".equals(state.get("phase"))?"✈ 함께하는 비행이 출발했어요.":"✈ 목적지에 도착했어요.");
      }
    s.db.update("UPDATE journey j JOIN study_passenger p ON p.journey_id=j.id SET j.state='ARRIVED',j.version=j.version+1 WHERE j.state='ACTIVE' AND j.end_ms<=?",now);
  }

  Map<String,Object> room(String id, boolean lock) {
    var r=s.require(ROOM+(lock?" FOR UPDATE":""),id);
    r.put("route",s.decode((String)r.remove("facts")));
    long now=System.currentTimeMillis();
    if (!"CANCELLED".equals(r.get("phase")))
      r.put("phase",now>=number(r,"arrival")?"ARRIVED":now>=number(r,"departure")?"FLYING":"SCHEDULED");
    var launch=s.first("SELECT booked_ms FROM study_launch WHERE flight_id=?",id);
    if(launch!=null)r.put("scheduledMs",launch.get("booked_ms"));
    r.put("serverMs",now);
    r.put("cutoff",Math.min(number(r,"arrival"),number(r,"departure")+GRACE));
    return r;
  }

  int passengers(String id) {
    return s.db.queryForObject("SELECT COUNT(*) FROM study_passenger WHERE flight_id=?",Integer.class,id);
  }

  Map<String,Object> view(String id, String uid) {
    var r=room(id,false);
    var p=uid==null?null:s.first(RIDER,id,uid);
    int n=passengers(id);
    r.put("count",n);
    r.put("admission",p!=null?"MEMBER":
        !"SCHEDULED".equals(r.get("phase")) && !"FLYING".equals(r.get("phase"))?"ENDED":
        number(r,"serverMs")>number(r,"cutoff")?"CLOSED":
        r.containsKey("scheduledMs") && "SCHEDULED".equals(r.get("phase"))?"COUNTING_DOWN":
        n>=number(r,"capacity")?"FULL":"OPEN");
    r.put("mine",p);
    r.put("host",Objects.equals(r.remove("hostId"),uid));
    if (p!=null) {
      invites.attach(r,id);
      var people=s.rows("""
          SELECT p.user_id AS speaker,CAST(o.outfit AS CHAR) AS outfit,m.nickname,m.avatar,p.seat,p.ready_ms AS readyMs,p.seen,j.state AS journeyState,
                 IF(v.updated_ms>=?,v.stage,NULL) AS boardingStage,IF(v.updated_ms>=?,v.candidate,NULL) AS candidate,
                 (p.user_id=?) AS mine,(p.user_id=f.host_id) AS host
          FROM study_passenger p JOIN member m ON m.id=p.user_id
          LEFT JOIN study_preview v ON v.flight_id=p.flight_id AND v.user_id=p.user_id
          LEFT JOIN atlas_outfit o ON o.user_id=p.user_id
          JOIN study_flight f ON f.id=p.flight_id LEFT JOIN journey j ON j.id=p.journey_id
          WHERE p.flight_id=? ORDER BY host DESC,m.nickname
          """,number(r,"serverMs")-20000,number(r,"serverMs")-12000,uid,id);
      for(var person:people){
        person.put("speaker",CabinChat.speaker(id,(String)person.get("speaker")));
        if(person.get("outfit") instanceof String outfit)person.put("outfit",s.decode(outfit));
      }
      r.put("people",people);
      if(p.get("journeyId")==null && ("SCHEDULED".equals(r.get("phase")) || "FLYING".equals(r.get("phase"))))
        r.put("messages",GateChat.recent(s,id));
      if (p.get("journeyId")!=null) {
        var trip=j.trip(uid,(String)p.get("journeyId"));
        r.put("journeyState",trip.get("state"));
        if ("ARRIVED".equals(trip.get("state"))) {
          r.put("focusedSeconds",s.db.queryForObject("""
              SELECT COALESCE(SUM(GREATEST(0,LEAST(COALESCE(i.end_ms,?),?)-GREATEST(i.start_ms,p.joined_ms))),0) DIV 1000
              FROM study_passenger p JOIN journey j ON j.id=p.journey_id JOIN focus_interval i ON i.session_id=j.focus_id
              WHERE p.flight_id=? AND p.user_id=?
              """,Long.class,r.get("arrival"),r.get("arrival"),id,uid));
        }
      }
    }
    return r;
  }

  @GetMapping("/{id}")
  public Object invite(Principal principal,
      @RequestHeader(value="X-Study-Viewer",required=false) String viewer,@PathVariable String id,@RequestParam(required=false) String invite) {
    return s.tx.execute(status -> inviteState(principal,viewer,id,invite));
  }

  private Object inviteState(Principal principal,String viewer,String id,String invite) {
    String uid=principal==null?null:principal.getName();
    if ("member".equals(viewer) && uid==null) throw new Fault(401,"AUTH_REQUIRED");
    if (uid!=null && s.first(RIDER,id,uid)!=null) return view(id,uid);
    if(!TravelOffers.check(s,uid,id,"FLIGHT",invite,false))invites.check(id,invite);
    var card=view(id,null);
    if(uid!=null)card.put("crew",s.rows("""
      SELECT IF(p.user_id=f.host_id,m.nickname,NULL) AS nickname,
             COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.outfit,'$.kind')),m.avatar) AS kind
      FROM study_passenger p JOIN study_flight f ON f.id=p.flight_id JOIN member m ON m.id=p.user_id
      LEFT JOIN atlas_outfit o ON o.user_id=m.id WHERE p.flight_id=? ORDER BY p.user_id=f.host_id DESC,p.user_id
      """,id));
    return card;
  }

  static final long HORIZON_MS = 366L * 86_400_000;

  @GetMapping("/clock")
  Object clock() {
    return org.springframework.http.ResponseEntity.ok()
        .cacheControl(org.springframework.http.CacheControl.noStore())
        .body(obj("serverMs", System.currentTimeMillis(), "horizonMs", HORIZON_MS));
  }

  @GetMapping
  Object list(Principal principal) {
    return s.rows("""
        SELECT f.id,f.name,f.zone,f.departure,f.arrival,f.phase,p.seat,f.capacity,
               (f.host_id=p.user_id) AS host,
               (SELECT COUNT(*) FROM study_passenger riders WHERE riders.flight_id=f.id) AS count,
               JSON_UNQUOTE(JSON_EXTRACT(f.snapshot,'$.name')) AS destination,
               JSON_UNQUOTE(JSON_EXTRACT(f.snapshot,'$.origin')) AS origin,
               JSON_UNQUOTE(JSON_EXTRACT(f.snapshot,'$.arrivalAirport')) AS airport
        FROM study_flight f JOIN study_passenger p ON p.flight_id=f.id
        WHERE p.user_id=? ORDER BY (f.arrival>? AND f.phase<>'CANCELLED') DESC,
        CASE WHEN f.arrival>? THEN f.departure ELSE -f.departure END LIMIT 100
        """,principal.getName(),System.currentTimeMillis(),System.currentTimeMillis());
  }

  // Parse the user's wall clock in their selected zone. Reject ambiguous DST
  // times instead of silently moving an invitation to a different hour.
  long departure(Map<String,Object> b) {
    try {
      var zone=ZoneId.of(str(b,"zone",80));
      var local=LocalDateTime.parse(str(b,"local",30));
      if (local.getMinute()%5!=0 || local.getSecond()!=0 || local.getNano()!=0)
        throw new Fault(422,"INVALID_DEPARTURE_STEP");
      var offsets=zone.getRules().getValidOffsets(local);
      if (offsets.size()!=1) throw new Fault(422,"INVALID_DEPARTURE");
      long t=local.toInstant(offsets.getFirst()).toEpochMilli();
      long now=System.currentTimeMillis();
      if (t<=now || t>now+HORIZON_MS)
        throw new Fault(422,"INVALID_DEPARTURE");
      return t;
    } catch (DateTimeException ex) { throw new Fault(422,"INVALID_DEPARTURE"); }
  }

  void alarms(String id) {
    s.db.update("""
        INSERT INTO study_alarm(flight_id,user_id,revision,kind,due)
        SELECT f.id,p.user_id,f.revision,'TEN_MINUTES',f.departure-600000
        FROM study_flight f JOIN study_passenger p ON p.flight_id=f.id WHERE f.id=? AND f.phase='SCHEDULED'
        ON DUPLICATE KEY UPDATE status=IF(status='VOID','WAITING',status)
        """,id);
  }

  @PostMapping
  Object create(Principal principal,@RequestHeader("Idempotency-Key") String key,@RequestBody Map<String,Object> b) {
    String uid=principal.getName();
    return s.command(uid,"study-create",key,b,()->{
      var route=j.route(str(b,"routeId",36),str(b,"routeVersion",64));
      long start=departure(b),capacity=number(b,"capacity");
      if (capacity<2 || capacity>30) throw new Fault(422,"VALIDATION_FAILED");
      // The shared flight still ends at the published route duration.
      var snapshot=new LinkedHashMap<>(route);
      if (b.containsKey("targetMinutes")) {
        long target=number(b,"targetMinutes");
        if(target<1 || target>Math.min(1440,number(route,"durationMinutes")))
          throw new Fault(422,"VALIDATION_FAILED");
        snapshot.put("studyTargetMinutes",target);
      }
      String id=s.id(),name=str(b,"name",60);
      if (name.chars().anyMatch(Character::isISOControl)) throw new Fault(422,"VALIDATION_FAILED");
      s.db.update("INSERT INTO study_flight(id,host_id,name,capacity,zone,departure,arrival,snapshot) VALUES(?,?,?,?,?,?,?,?)",
          id,uid,name,capacity,str(b,"zone",80),start,start+number(route,"routeDurationMs"),s.encode(snapshot));
      s.db.update("INSERT INTO study_passenger(flight_id,user_id,seen) VALUES(?,?,?)",id,uid,System.currentTimeMillis());
      invites.create(id);
      var owner=StudyControl.owner(s,uid);
      if(!StudyControl.live(s,uid,owner))StudyControl.claim(s,uid,id);
      alarms(id);
      return obj("id",id);
    });
  }

  void clearForBoarding(String uid) {
    if (s.first("SELECT id FROM membership WHERE user_id=?",uid)!=null) throw new Fault(409,"ROOM_LEAVE_REQUIRED");
    if (j.active(uid)!=null) throw new Fault(409,"ACTIVE_JOURNEY_EXISTS");
    // A previously paused session remains untouched. Finish it explicitly in
    // the journal before starting a new personal clock for this reservation.
    if (focus.active(uid)!=null) throw new Fault(409,"STUDY_FOCUS_CONFLICT");
  }

  void board(String uid,String id,Map<String,Object> r,Map<String,Object> p) {
    if (p.get("journeyId")!=null || p.get("readyMs")==null || !"FLYING".equals(r.get("phase"))) return;
    clearForBoarding(uid);
    StudyControl.start(s,uid,id);
    j.cabin((String)p.get("layoutVersion"),(String)p.get("seat"));
    var route=s.decode(s.encode(r.get("route")));
    String draft=s.id(),journey=s.id();
    long target=route.containsKey("studyTargetMinutes")?number(route,"studyTargetMinutes"):1440;
    long remaining=Math.max(1,(number(r,"arrival")-number(r,"serverMs")+59999)/60000);
    var f=focus.start(uid,obj("targetMinutes",Math.min(target,remaining),"timezone",r.get("zone")));
    s.db.update("""
        INSERT INTO trip_draft(id,user_id,route_id,route_version,seat_id,layout_version,ticket_id,expires_ms,consumed)
        VALUES(?,?,?,?,?,?,?,?,TRUE)
        """,draft,uid,route.get("id"),route.get("routeVersion"),p.get("seat"),p.get("layoutVersion"),p.get("ticket"),r.get("arrival"));
    s.db.update("INSERT INTO journey(id,draft_id,user_id,focus_id,start_ms,end_ms,state) VALUES(?,?,?,?,?,?,'ACTIVE')",
        journey,draft,uid,f.get("id"),r.get("departure"),r.get("arrival"));
    s.db.update("INSERT INTO journey_route_snapshot VALUES(?,?)",journey,s.encode(route));
    SystemLines.add(s,id,uid,true,"님이 탑승했어요.");
    s.db.update("UPDATE study_passenger SET journey_id=?,joined_ms=? WHERE flight_id=? AND user_id=?",journey,f.get("startedMs"),id,uid);
  }

  // Both admission paths hold the flight row lock. Only new passengers consume capacity.
  void checkNew(String uid,String id,Map<String,Object> b,Map<String,Object> r,boolean open) {
    if(r.containsKey("scheduledMs") && "SCHEDULED".equals(r.get("phase"))) throw new Fault(409,"COUNTING_DOWN");
    if(!TravelOffers.check(s,uid,id,"FLIGHT",b.get("invite"),true))invites.check(id,b.get("invite"));
    if(s.first("SELECT journey_id FROM journey_exit WHERE flight_id=? AND user_id=?",id,uid)!=null)
      throw new Fault(409,"ALREADY_LEFT");
    if (!open) throw new Fault(410,"CANCELLED".equals(r.get("phase"))?"ROOM_CANCELLED":
        "FLYING".equals(r.get("phase"))?"ALREADY_DEPARTED":"INVITE_EXPIRED");
    if (b.containsKey("revision") && number(b,"revision")!=number(r,"revision"))
      throw new Fault(409,"VERSION_CONFLICT");
    if(passengers(id)>=number(r,"capacity"))throw new Fault(409,"ROOM_FULL");
  }

  void reserve(String uid,String id,Map<String,Object> b,Map<String,Object> r,boolean open,long now) {
        checkNew(uid,id,b,r,open);
        s.db.update("INSERT INTO study_passenger(flight_id,user_id,seen) VALUES(?,?,?)",id,uid,now);
        GateChat.announce(s,id,uid,true);
        TravelOffers.joined(s,uid,id,"FLIGHT",b.get("invite"),(String)r.get("name"));
        alarms(id);
  }

  // Called with the flight locked. One host click fixes the clock for all
  // passengers. It never starts a focus session for an unattended browser.
  void launch(String id,Map<String,Object> r,long now){
    if(r.containsKey("scheduledMs"))return;
    if(!"SCHEDULED".equals(r.get("phase")))throw new Fault(409,"INVITE_CLOSED");
    var riders=s.rows("""
        SELECT p.ready_ms,p.ticket,p.seat,p.seen,c.gate,
          EXISTS(SELECT 1 FROM focus_session WHERE active_user=p.user_id) AS focusing,
          EXISTS(SELECT 1 FROM membership WHERE user_id=p.user_id) AS studying,
          EXISTS(SELECT 1 FROM journey WHERE active_user=p.user_id AND end_ms>?) AS flying
        FROM study_passenger p LEFT JOIN study_controller c ON c.user_id=p.user_id
        WHERE p.flight_id=?
        """,now,id);
    if(riders.size()<2)throw new Fault(409,"NEED_COMPANION");
    for(var rider:riders){
      if(rider.get("seat")==null||rider.get("ticket")==null||rider.get("ready_ms")==null)
        throw new Fault(409,"NOT_ALL_READY");
      if(number(rider,"seen")<now-30000||!id.equals(rider.get("gate"))||
         number(rider,"studying")+number(rider,"focusing")+number(rider,"flying")>0)
        throw new Fault(409,"CHECK_BOARDING");
    }
    long booked=number(r,"departure"),start=Math.min(booked,now+8000);
    s.db.update("INSERT INTO study_launch(flight_id,booked_ms,requested_ms) VALUES(?,?,?)",id,booked,now);
    s.db.update("UPDATE study_flight SET departure=?,arrival=? WHERE id=?",start,start+number(r,"arrival")-booked,id);
    s.db.update("UPDATE study_alarm SET status='VOID' WHERE flight_id=?",id);
    invites.refreshArtwork(id);
  }

  boolean preview(String id,String uid,Map<String,Object> b,long now){
    String stage=str(b,"stage",12);
    if(!Set.of("seat","ticket","lounge").contains(stage))throw new Fault(422,"INVALID_STAGE");
    String candidate="seat".equals(stage)&&b.get("candidate")!=null?str(b,"candidate",3):null;
    if(candidate!=null)j.cabin(str(b,"layoutVersion",60),candidate);
    var last=s.first("SELECT stage,candidate FROM study_preview WHERE flight_id=? AND user_id=?",id,uid);
    s.db.update("""
        INSERT INTO study_preview(flight_id,user_id,stage,candidate,updated_ms) VALUES(?,?,?,?,?)
        ON DUPLICATE KEY UPDATE stage=VALUES(stage),candidate=VALUES(candidate),updated_ms=VALUES(updated_ms)
        """,id,uid,stage,candidate,now);
    return last==null || !stage.equals(last.get("stage")) || !Objects.equals(candidate,last.get("candidate"));
  }

  @PostMapping("/{id}/{action}")
  Object change(Principal principal,@PathVariable String id,@PathVariable String action,@RequestBody Map<String,Object> b) {
    String uid=principal.getName();
    boolean[] notify={!action.equals("presence")};
    // Match the existing solo lock order. Presence requests never append to
    // command_result. State transitions are conditional and safe to retry.
    var result=s.tx.execute(tx->{
      s.require("SELECT id FROM member WHERE id=? FOR UPDATE",uid);
      var r=room(id,true);
      var p=s.first(RIDER,id,uid);
      boolean scheduled="SCHEDULED".equals(r.get("phase")),host=uid.equals(r.get("hostId"));
      long now=number(r,"serverMs");
      boolean open=scheduled || ("FLYING".equals(r.get("phase")) && now<=number(r,"cutoff"));
      if ("accept".equals(action) && p==null) {
        reserve(uid,id,b,r,open,now);
        return view(id,uid);
      }
      if (p==null) throw new Fault(403,"ACCEPT_REQUIRED");
      if (!"presence".equals(action) && !"accept".equals(action) && number(b,"revision")!=number(r,"revision"))
        throw new Fault(409,"VERSION_CONFLICT");
      if(Set.of("seat","ready").contains(action))StudyControl.start(s,uid,id);
      else if(!"accept".equals(action))StudyControl.guard(s,uid);
      if(scheduled&&r.containsKey("scheduledMs")&&Set.of("standby","unready","cancel","reschedule","seat").contains(action))
        throw new Fault(409,"COUNTING_DOWN");
      switch(action) {
        case "launch" -> {
          if(!host)throw new Fault(403,"HOST_ONLY");
          if(!Objects.equals(p.get("ticket"),str(b,"ticket",36)))throw new Fault(409,"TICKET_REVOKED");
          launch(id,r,now);
        }
        case "accept" -> {}
        case "number" -> {
          if(!host)throw new Fault(403,"HOST_ONLY");
          if(!open)throw new Fault(410,"INVITE_CLOSED");
          var old=s.first("SELECT digits FROM study_number WHERE flight_id=?",id);
          if(old!=null && Objects.equals(old.get("digits"),b.get("previous")))StudyNumbers.rotate(s,id);
        }
        case "rotate" -> {
          if (!host) throw new Fault(403,"HOST_ONLY");
          if (!scheduled) throw new Fault(410,"INVITE_CLOSED");
          invites.rotate(id,b.get("invite"));
        }
        case "presence" -> {
          s.db.update("UPDATE study_passenger SET seen=? WHERE flight_id=? AND user_id=?",now,id,uid);
          // Only an authenticated passenger actually present in the waiting
          // room starts personal study. Ready passengers retain their booking.
          if(p.get("journeyId")==null && b.containsKey("stage") && (scheduled || open))
            notify[0]=preview(id,uid,b,now);
          board(uid,id,r,p);
          if(p.get("journeyId")==null && p.get("readyMs")!=null && "FLYING".equals(r.get("phase")))notify[0]=true;
        }
        case "seat" -> {
          if (!open || p.get("readyMs")!=null) throw new Fault(409,"INVITE_CLOSED");
          String seat=str(b,"seat",3),layout=str(b,"layoutVersion",60);
          j.cabin(layout,seat);
          if (s.first("SELECT user_id FROM study_passenger WHERE flight_id=? AND seat=? AND user_id<>?",id,seat,uid)!=null)
            throw new Fault(409,"SEAT_OCCUPIED");
          s.db.update("DELETE FROM study_preview WHERE flight_id=? AND (user_id=? OR candidate=?)",id,uid,seat);
          if (!seat.equals(p.get("seat")) || !layout.equals(p.get("layoutVersion")))
            s.db.update("UPDATE study_passenger SET seat=?,layout_version=?,ticket=? WHERE flight_id=? AND user_id=?",seat,layout,s.id(),id,uid);
        }
        case "ready" -> {
          if (!str(b,"ticket",36).equals(p.get("ticket"))) throw new Fault(409,"TICKET_REVOKED");
          if (p.get("readyMs")==null) {
            if (!open) throw new Fault(410,"INVITE_CLOSED");
            clearForBoarding(uid);
            s.db.update("UPDATE study_passenger SET ready_ms=?,seen=? WHERE flight_id=? AND user_id=?",now,now,id,uid);
            p.put("readyMs",now);
          }
          board(uid,id,r,p);
        }
        case "chat" -> {
          if(!open || p.get("journeyId")!=null)throw new Fault(409,"INVITE_CLOSED");
          GateChat.send(s,id,uid,b);
        }
        case "standby" -> {
          if(!scheduled || p.get("journeyId")!=null)throw new Fault(409,"INVITE_CLOSED");
          if(!str(b,"ticket",36).equals(p.get("ticket")))throw new Fault(409,"TICKET_REVOKED");
          s.db.update("UPDATE study_passenger SET ready_ms=NULL WHERE flight_id=? AND user_id=?",id,uid);
        }
        case "unready" -> {
          if (!scheduled) throw new Fault(409,"INVITE_CLOSED");
          s.db.update("UPDATE study_passenger SET ready_ms=NULL,ticket=NULL,seat=NULL,layout_version=NULL WHERE flight_id=? AND user_id=?",id,uid);
        }
        case "leave" -> {
          if (p.get("journeyId")!=null) throw new Fault(409,"CANNOT_LEAVE");
          GateChat.announce(s,id,uid,false);
          FlightExit.release(s,id,uid);
        }
        case "cancel","reschedule" -> {
          if (!host) throw new Fault(403,"HOST_ONLY");
          if (!scheduled) throw new Fault(409,"INVITE_CLOSED");
          s.db.update("UPDATE study_alarm SET status='VOID' WHERE flight_id=?",id);
          if ("cancel".equals(action)) {
            s.db.update("UPDATE study_flight SET phase='CANCELLED',revision=revision+1 WHERE id=?",id);
          } else {
            long t=departure(b);
            s.db.update("UPDATE study_flight SET departure=?,arrival=?,zone=?,revision=revision+1 WHERE id=?",t,t+number(r,"arrival")-number(r,"departure"),str(b,"zone",80),id);
            s.db.update("UPDATE study_passenger SET ready_ms=NULL,ticket=NULL,seat=NULL,layout_version=NULL WHERE flight_id=?",id);
            s.db.update("DELETE FROM study_preview WHERE flight_id=?",id);
            invites.refreshArtwork(id);
            alarms(id);
          }
          for(var rider:s.rows("SELECT user_id FROM study_passenger WHERE flight_id=?",id))
            Inbox.send(s,(String)rider.get("user_id"),uid,action.equals("cancel")?"CANCEL":"CHANGE",id,
                r.get("name")+"|"+r.get("departure"),"schedule:"+id+":"+r.get("revision"));
          for(var offer:s.rows("SELECT recipient FROM travel_offer WHERE destination=? AND state='PENDING'",id))
            Inbox.refresh(s,(String)offer.get("recipient"));
        }
        default -> throw new Fault(404,"NOT_FOUND");
      }
      return view(id,uid);
    });
    if(notify[0])signals.changed(id);
    return result;
  }
}
