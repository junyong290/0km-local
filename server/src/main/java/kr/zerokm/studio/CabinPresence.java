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
  private static final long TTL = 60000;
  private static final Set<String> MOTIONS = Set.of("seated", "walk", "run", "idle", "return", "rise");
  private final Store s;
  private final Journeys journeys;
  private final Map<String,Object> defaults;
  private final Map<String,Anchor> anchors = new HashMap<>();
  private final Map<Key,Sample> poses = new ConcurrentHashMap<>();
  private record Signal(String ticket, String state, long at) {}
  private final Map<Key, Signal> signals = new ConcurrentHashMap<>();
  record Key(String room, String user) {}
  record Anchor(double x, double z, double crossing) {}
  record Sample(String ticket, long at, double x, double z, double yaw, String motion, double sit, long jumpAt) {
    double jump(long now) {
      long age = now-jumpAt;
      return jumpAt>0 && age>=0 && age<660 ? age*.001 : -1;
    }
    Map<String,Object> pose(long now) {
      return obj("x",x,"z",z,"yaw",yaw,"motion",motion,"sit",sit,"jump",jump(now));
    }
  }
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
    credit.keySet().retainAll(poses.keySet());
    stamps.keySet().retainAll(poses.keySet());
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
    if(!(aisle||transit)||sit<0||sit>1||(!transit&&sit!=0))throw new Fault(422,"INVALID_CABIN_POSE");
    double elapsed = body.containsKey("jump") ? finite(body,"jump") : -1;
    if(elapsed>=0 && (transit || elapsed>.66))throw new Fault(422,"INVALID_CABIN_POSE");
    long jump=elapsed>=0?now-Math.round(elapsed*1000):0;
    return new Sample(ticket,now,x,z,Math.atan2(Math.sin(yaw),Math.cos(yaw)),motion,sit,jump);
  }

  static Sample seated(String ticket,Anchor a,long now){
    return new Sample(ticket,now,a.x(),a.z(),0,"seated",1,0);
  }

  // One token bucket per passenger. A delayed packet can catch up within the
  // signed-in passenger's aisle / footwell, never mint a new burst every poll.
  private final Map<Key,Double> credit = new HashMap<>();
  // The last request can have spent seconds in transit while the next pose
  // is already being animated. Use monotonic client deltas ONLY to defer
  // some server time to the next sample. Never advance past receipt time.
  record Stamp(long sent,long received,long deferred) {}
  private final Map<Key,Stamp> stamps = new HashMap<>();
  static Stamp stamp(Stamp old,long sent,long received){
    if(old==null || sent<=old.sent() || received<=old.received() || received-old.received()>TTL)
      return new Stamp(sent,received,0);
    long lag=received-old.received()-(sent-old.sent());
    return new Stamp(sent,received,Math.max(0,Math.min(12000,lag)));
  }
  static double allowance(Sample old, Sample next, double reserve, Stamp prev, Stamp current) {
    double normal=allowance(old,next,reserve);
    if(normal>=0 || prev==null || current.sent()<=prev.sent())return normal;
    long gap=next.at()-old.at();
    if(gap<0 || gap>TTL || prev.received()!=old.at())return normal;
    long recovered=Math.min(prev.deferred(),current.sent()-prev.sent()-gap);
    return recovered>0 ? Math.min(.38,normal+recovered*.00225) : normal;
  }
  static double allowance(Sample old, Sample next, double reserve) {
    double distance=Math.hypot(next.x()-old.x(),next.z()-old.z());
    long elapsed=next.at()-old.at();
    if(elapsed<0 || elapsed>TTL)return -1;
    // Both endpoints already passed read()'s aisle or assigned-row bounds.
    // Limit elapsed travel by server time, not a fixed packet length. During
    // a network stall a legitimate walker can cover more than five metres.
    // Cap only the unused credit so no subsequent packet inherits the stall.
    return Math.min(.38,reserve+elapsed*.001*2.25-distance);
  }

  // A pair of close arrivals must not eject a walker from the aisle.
  // Only interpolate inside the convex aisle, never across a seat or row.
  private boolean inAisle(Sample p) {
    return p.sit()==0 && Math.abs(p.x())<=halfWidth+.015
        && p.z()>=minZ-.015 && p.z()<=maxZ+.015;
  }

  static Sample paced(Sample from, Sample to, double remaining) {
    double dx=to.x()-from.x(),dz=to.z()-from.z();
    double distance=Math.hypot(dx,dz);
    if(distance==0 || remaining>=0)return to;
    double t=Math.max(0,1+remaining/distance);
    return new Sample(to.ticket(),to.at(),from.x()+dx*t,from.z()+dz*t,
        to.yaw(),to.motion(),0,to.jumpAt());
  }

  @PostMapping("/api/v1/study-flights/{id}/cabin")
  Object sync(Principal principal,@PathVariable String id,@RequestBody Map<String,Object> body){
    if(principal==null)throw new Fault(401,"LOGIN_REQUIRED");
    String uid=principal.getName();
    StudyControl.guard(s,uid);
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
    long sent=body.get("sampleMs") instanceof Number n ? Math.max(0,n.longValue()) : 0;
    // Piggyback only the delta on the existing single-flight pose exchange.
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
    Key owner=new Key(id,uid);
    Sample previous=poses.get(owner);
    if(previous==null || !ticket.equals(previous.ticket()) || now-previous.at()>TTL){
      previous=seated(ticket,anchor,now);
      credit.remove(owner);
      stamps.remove(owner);
    }
    boolean resuming=Boolean.TRUE.equals(body.get("resume")) && cruise && number(mine,"waiting")==0
        && Set.of("idle","walk","run").contains(previous.motion());
    boolean walking=!next.motion().equals("seated");
    boolean eligible=cruise || (next.motion().equals("return")&&!previous.motion().equals("seated"));
    var lastStamp=stamps.remove(owner);
    if(resuming) {
      next=new Sample(ticket,now,previous.x(),previous.z(),previous.yaw(),"idle",0,0);
      extra.put("resume",next.pose(now));
    } else if(!eligible || !walking) {
      next=seated(ticket,anchor,now);
      credit.remove(owner);
    } else {
      var current=stamp(lastStamp,sent,next.at());
      double left=allowance(previous,next,credit.getOrDefault(owner,.38),lastStamp,current);
      if(left<0 && sent>0 && next.at()>=previous.at() && next.at()-previous.at()<=TTL
          && inAisle(previous) && inAisle(next)) {
        next=paced(previous,next,left);
        left=0;
      }
      if(left<0) {
        // Never relay the untrusted position. The owner can reset locally and
        // request another stand-up instead of looping on invalid samples.
        extra.put("reset",true);
        next=seated(ticket,anchor,now);
        credit.remove(owner);
      } else {
        credit.put(owner,left);
        if(sent>0){
          // Only unused distance from this one gap may be deferred. Do not
          // roll a prior deferral forward or mint credit by changing clocks.
          double travelled=Math.hypot(next.x()-previous.x(),next.z()-previous.z());
          long unused=Math.max(0,next.at()-previous.at()-(long)Math.ceil(travelled/.00225));
          stamps.put(owner,new Stamp(sent,next.at(),Math.min(unused,current.deferred())));
        }
        // A jump is an edge. The server owns its fixed duration and cooldown.
        if(previous.jumpAt()>0 && now-previous.jumpAt()<660)
          next=new Sample(ticket,now,next.x(),next.z(),next.yaw(),next.motion(),next.sit(),previous.jumpAt());
      }
    }
    poses.put(owner,next);
    var people=new ArrayList<Map<String,Object>>();
    for(var m:members){
      String other=(String)m.get("uid");
      if(uid.equals(other))continue;
      var a=anchors.get(m.get("seat"));
      if(a==null)continue;
      var sample=poses.get(new Key(id,other));
      if(sample==null||now-sample.at()>8000||!sample.ticket().equals(m.get("ticket"))
          || (number(m,"waiting")!=0 && !sample.motion().equals("return")))
        sample=seated("",a,now);
      var signal = signals.get(new Key(id,other));
      String state = signal != null && signal.ticket().equals(m.get("ticket"))
          && now - signal.at() < 3000 ? signal.state() : "CLEAR";
      people.add(obj("seat",m.get("seat"),"nickname",m.get("nickname"),
          "speaker",CabinChat.speaker(id, other),"activity",state,"studyState",m.get("studyState"),
          "outfit",m.get("outfit")==null?defaults:s.decode(m.get("outfit").toString()),
          "x",sample.x(),"z",sample.z(),"yaw",sample.yaw(),"motion",sample.motion(),"sit",sample.sit(),"jump",sample.jump(now)));
    }
    extra.put("people",people);
    // Compatibility for existing clients. No exclusive passage or queue.
    extra.put("aislePlace",eligible && (request||walking||resuming) ? 1 : 0);
    extra.put("aisleWaiting",0);
    return extra;
    }
  }
}
