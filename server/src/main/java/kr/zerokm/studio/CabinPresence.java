package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.io.IOException;
import java.nio.file.Path;
import java.security.Principal;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;

/** Transient, single-server animation samples. Never mutate tickets, clocks or focus here. */
@RestController
class CabinPresence {
  private static final long TTL = 8000;
  private static final Set<String> MOTIONS = Set.of("seated", "walk", "idle", "return", "rise");
  private final Store s;
  private final Journeys journeys;
  private final Map<String,Object> defaults;
  private final Map<String,Anchor> anchors = new HashMap<>();
  private final Map<Key,Sample> poses = new ConcurrentHashMap<>();
  // One narrow passage per flight. Keep the lease through the entire row transfer.
  // Insertion order is the queue. A seated claim lets a waiting user keep studying.
  private record Turn(String ticket,long at) {}
  private final Map<String,LinkedHashMap<String,Turn>> queues=new HashMap<>();
  private record Signal(String ticket, String state, long at) {}
  private final Map<Key, Signal> signals = new ConcurrentHashMap<>();
  record Key(String room, String user) {}
  record Anchor(double x, double z, double crossing) {}
  record Sample(String ticket, long at, double x, double z, double yaw, String motion, double sit) {}
  private final double halfWidth,minZ,maxZ;

  CabinPresence(Store s,Journeys journeys,@Value("${studio.models}") String models) throws IOException {
    this.s=s;
    this.journeys=journeys;
    var root=Path.of(models);
    defaults=s.decode(s.json.readTree(root.resolve("wardrobe.json").toFile()).get("defaults").toString());
    var layout=s.json.readTree(root.resolve("aircraft-cabin-studio.json").toFile());
    var aisle=layout.required("aisle");
    halfWidth=aisle.required("halfWidth").asDouble();
    minZ=aisle.required("minZ").asDouble();
    maxZ=aisle.required("maxZ").asDouble();
    for(var seat:layout.required("seats"))
      anchors.put(seat.get("seatId").asText(),new Anchor(seat.get("camera").get(0).asDouble(),
          seat.get("windowZ").asDouble()-.246,seat.required("aisleZ").asDouble()));
  }

  @Scheduled(fixedDelay=15000)
  synchronized void expire(){
    long before=System.currentTimeMillis()-TTL;
    signals.values().removeIf(signal -> signal.at() < before);
    poses.values().removeIf(p->p.at()<before);
    queues.values().removeIf(q->{q.values().removeIf(t->t.at()<before);return q.isEmpty();});
  }

  static double finite(Map<String,Object> body,String key){
    if(body.get(key) instanceof Number n && Double.isFinite(n.doubleValue()))return n.doubleValue();
    throw new Fault(422,"INVALID_CABIN_POSE");
  }

  Sample read(Map<String,Object> body,String ticket,Anchor a,long now){
    String motion=str(body,"motion",10);
    if(!MOTIONS.contains(motion))throw new Fault(422,"INVALID_CABIN_POSE");
    if(motion.equals("seated"))return seated(ticket,a,now);
    double x=finite(body,"x"),z=finite(body,"z"),yaw=finite(body,"yaw"),sit=finite(body,"sit");
    boolean aisle=Math.abs(x)<=halfWidth+.015 && z>=minZ-.015 && z<=maxZ+.015;
    // During a row transfer allow only the corridor to this passenger's own chair.
    boolean transit=(motion.equals("rise")||motion.equals("return"))
        && x>=Math.min(0,a.x())-.12 && x<=Math.max(0,a.x())+.12
        && z>=a.crossing()-.20 && z<=a.z()+.28;
    if(!(aisle||transit)||sit<0||sit>1)throw new Fault(422,"INVALID_CABIN_POSE");
    return new Sample(ticket,now,x,z,Math.atan2(Math.sin(yaw),Math.cos(yaw)),motion,sit);
  }

  static Sample seated(String ticket,Anchor a,long now){
    return new Sample(ticket,now,a.x(),a.z(),0,"seated",1);
  }

  @PostMapping("/api/v1/study-flights/{id}/cabin")
  Object sync(Principal principal,@PathVariable String id,@RequestBody Map<String,Object> body){
    if(principal==null)throw new Fault(401,"LOGIN_REQUIRED");
    String uid=principal.getName();
    long now=System.currentTimeMillis();
    // One consistent roster snapshot. Never trust a client-supplied member, outfit or seat.
    var members=s.rows("""
        SELECT p.user_id AS uid,p.ticket,p.seat,m.nickname,
               CASE WHEN m.share_state THEN focus.state END AS studyState,f.departure,f.arrival,j.state AS journeyState,CAST(o.outfit AS CHAR) AS outfit,
               CASE WHEN f.departure>? THEN p.ready_ms IS NOT NULL
                    ELSE (j.id IS NULL OR f.departure+?>? OR f.arrival-?<=? OR focus.state='FOCUS')
               END AS waiting
        FROM study_flight f JOIN study_passenger p ON p.flight_id=f.id
        JOIN member m ON m.id=p.user_id LEFT JOIN atlas_outfit o ON o.user_id=p.user_id
        LEFT JOIN journey j ON j.id=p.journey_id
        LEFT JOIN focus_session focus ON focus.id=j.focus_id
        WHERE f.id=? AND f.phase NOT IN ('ARRIVED','CANCELLED') AND f.arrival>?
          AND p.seat IS NOT NULL AND p.ticket IS NOT NULL
          AND (f.departure>? OR j.state='ACTIVE' OR (?<=f.departure+300000 AND p.journey_id IS NULL))
        """,now,journeys.departureMs,now,journeys.landingMs,now,id,now,now,now);
    var mine=members.stream().filter(m->uid.equals(m.get("uid"))).findFirst()
        .orElseThrow(()->new Fault(403,"CABIN_SEAT_REQUIRED"));
    var anchor=anchors.get(mine.get("seat"));
    if(anchor==null)throw new Fault(409,"CABIN_SEAT_REQUIRED");
    String ticket=(String)mine.get("ticket");
    var next=read(body,ticket,anchor,now);
    if(number(mine,"waiting")!=0 && !next.motion().equals("return"))next=seated(ticket,anchor,now);
    boolean cruise=(number(mine,"departure")>now && number(mine,"waiting")==0) || "ACTIVE".equals(mine.get("journeyState"))
        && number(mine,"departure")+journeys.departureMs<=now
        && number(mine,"arrival")-journeys.landingMs>now;
    boolean request=Boolean.TRUE.equals(body.get("requestAisle"));
    // Piggyback only the delta on the existing single-flight pose exchange.
    // Old clients neither fetch nor publish chat. Do not hold the aisle lock for SQL.
    var extra = new LinkedHashMap<String, Object>();
    if (body.containsKey("chatAfter")) {
      extra.put("speaker", CabinChat.speaker(id, uid));
      var key = new Key(id,uid);
      String signal = String.valueOf(body.get("activity"));
      if (Set.of("TYPING","AWAY","GAME").contains(signal))
        signals.put(key, new Signal(ticket,signal,now));
      else signals.remove(key);
      CabinChat.exchange(s, id, uid, ticket, body, extra);
    }
    // Avoid holding a monitor during SQL or the network exchange.
    synchronized(this){
    now=System.currentTimeMillis();
    var q=queues.computeIfAbsent(id,k->new LinkedHashMap<>());
    long cutoff=now-TTL;
    q.entrySet().removeIf(e->e.getValue().at()<cutoff || members.stream().noneMatch(m->
        e.getKey().equals(m.get("uid")) && e.getValue().ticket().equals(m.get("ticket"))));
    boolean moving=!next.motion().equals("seated");
    if((cruise && (request||moving)) || (moving && next.motion().equals("return") && q.containsKey(uid)))
      q.put(uid,new Turn(ticket,now));
    else q.remove(uid);
    int place=new ArrayList<>(q.keySet()).indexOf(uid)+1;
    if(place!=1)next=seated(ticket,anchor,now);
    if(q.isEmpty())queues.remove(id);
    poses.put(new Key(id,uid),next);
    var people=new ArrayList<Map<String,Object>>();
    for(var m:members){
      String other=(String)m.get("uid");
      if(uid.equals(other))continue;
      var a=anchors.get(m.get("seat"));
      if(a==null)continue;
      var sample=poses.get(new Key(id,other));
      if(q.isEmpty()||!q.keySet().iterator().next().equals(other)||sample==null||now-sample.at()>TTL||!sample.ticket().equals(m.get("ticket"))
          || (number(m,"waiting")!=0 && !sample.motion().equals("return")))
        sample=seated("",a,now);
      var signal = signals.get(new Key(id,other));
      String state = signal != null && signal.ticket().equals(m.get("ticket"))
          && now - signal.at() < 3000 ? signal.state() : "CLEAR";
      people.add(obj("seat",m.get("seat"),"nickname",m.get("nickname"),
          "speaker",CabinChat.speaker(id, other),"activity",state,"studyState",m.get("studyState"),
          "outfit",m.get("outfit")==null?defaults:s.decode(m.get("outfit").toString()),
          "x",sample.x(),"z",sample.z(),"yaw",sample.yaw(),"motion",sample.motion(),"sit",sample.sit()));
    }
    extra.put("people",people);
    extra.put("aislePlace",place);
    extra.put("aisleWaiting",Math.max(0,q.size()-1));
    return extra;
    }
  }
}
