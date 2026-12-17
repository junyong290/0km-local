package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import jakarta.servlet.http.HttpServletRequest;
import java.security.SecureRandom;
import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.web.context.request.*;

/** The six digits are exchanged once. The browser never gets the underlying
 * link through a lookup. Rotation also revokes unconsumed session proofs. */
@RestController
class StudyNumbers {
  private final Store s;
  private static final SecureRandom random=new SecureRandom();
  StudyNumbers(Store s){this.s=s;}
  private static final String LIVE="f.phase IN ('SCHEDULED','FLYING') AND f.arrival>? AND f.departure>=?";
  private final Map<String,Deque<Long>> attempts=new HashMap<>();

  static String issue(Store s,String id,String old){
    for(int i=0;i<12;i++){
      String digits=String.format(Locale.ROOT,"%06d",random.nextInt(1_000_000));
      if(digits.equals(old))continue;
      try {
        s.db.update("INSERT INTO study_number(flight_id,digits,proof) VALUES(?,?,?)",id,digits,StudyInvites.random(32));
        return digits;
      }catch(DuplicateKeyException collision){
        var found=s.first("SELECT digits FROM study_number WHERE flight_id=? FOR UPDATE",id);
        if(found!=null)return (String)found.get("digits");
      }
    }
    throw new Fault(503,"NUMBER_BUSY");
  }
  static void rotate(Store s,String id){
    var row=s.first("SELECT digits FROM study_number WHERE flight_id=? FOR UPDATE",id);
    s.db.update("DELETE FROM study_number WHERE flight_id=?",id);
    issue(s,id,row==null?null:(String)row.get("digits"));
  }

  @Scheduled(fixedDelay=60000)
  public void maintain(){
    long now=System.currentTimeMillis();
    s.db.update("DELETE n FROM study_number n JOIN study_flight f ON f.id=n.flight_id WHERE NOT ("+LIVE+")",now,now-StudyFlights.GRACE);
    for(var r:s.rows("SELECT f.id FROM study_flight f LEFT JOIN study_number n ON n.flight_id=f.id WHERE n.flight_id IS NULL AND "+LIVE+" LIMIT 100",now,now-StudyFlights.GRACE)){
      String id=(String)r.get("id");
      s.tx.executeWithoutResult(tx->{
        if(s.first("SELECT f.id FROM study_flight f WHERE f.id=? AND "+LIVE+" FOR UPDATE",id,now,now-StudyFlights.GRACE)!=null
            && s.first("SELECT flight_id FROM study_number WHERE flight_id=?",id)==null)issue(s,id,null);
      });
    }
    synchronized(attempts){attempts.values().removeIf(q->q.isEmpty()||q.peekLast()<now-300000);}
  }
  private Map<String,Object> resolve(String key,String input){
    long now=System.currentTimeMillis();
    synchronized(attempts){
      var q=attempts.computeIfAbsent(key,k->new ArrayDeque<>());
      while(!q.isEmpty()&&q.peekFirst()<=now-300000)q.removeFirst();
      if(q.size()>=6)throw new Fault(429,"NUMBER_RATE");
      q.addLast(now);
    }
    String code=input==null?"":input.trim().replace(" ","");
    var row=code.matches("[0-9]{6}")?s.first("SELECT f.id,n.proof FROM study_number n JOIN study_flight f ON f.id=n.flight_id WHERE n.digits=? AND "+LIVE,code,now,now-StudyFlights.GRACE):null;
    if(row==null)throw new Fault(410,"NUMBER_INVALID");
    return row;
  }
  @PostMapping("/api/v1/study-codes/resolve")
  Map<String,Object> lookup(Principal principal,HttpServletRequest req,@RequestBody Map<String,Object> body){
    var hit=resolve("user:"+principal.getName(),str(body,"code",12));
    req.getSession().setAttribute("join:"+hit.get("id"),hit.remove("proof"));
    return hit;
  }

  // Loopback gateway exchange only. The proxy never forwards this endpoint or
  // guest-supplied scope headers. Its separate IP budget runs before this one.
  @GetMapping("/api/v1/study-invites/entry")
  Map<String,Object> entry(HttpServletRequest req){
    if(!"127.0.0.1".equals(req.getRemoteAddr())||!"1".equals(req.getHeader("X-Study-Guest"))
        ||req.getHeader("Origin")!=null||req.getHeader("Sec-Fetch-Site")!=null)
      throw new Fault(403,"FORBIDDEN");
    return resolve("gateway:"+strKey(req.getHeader("X-Study-Client")),req.getHeader("X-Study-Number"));
  }
  private String strKey(String value){
    if(value==null||!value.matches("[a-f0-9]{64}"))throw new Fault(403,"FORBIDDEN");
    return value;
  }
  static boolean granted(Store s,String id){
    if(!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs))return false;
    var req=attrs.getRequest();
    var session=req.getSession(false);
    Object proof="1".equals(req.getHeader("X-Study-Guest"))?req.getHeader("X-Study-Proof"):
      session==null?null:session.getAttribute("join:"+id);
    if(proof==null && session!=null)proof=session.getAttribute("join:"+id);
    if(!(proof instanceof String p)||!p.matches("[0-9a-f]{64}"))return false;
    long now=System.currentTimeMillis();
    return s.first("SELECT f.id FROM study_number n JOIN study_flight f ON f.id=n.flight_id WHERE f.id=? AND n.proof=? AND "+LIVE,id,p,now,now-StudyFlights.GRACE)!=null;
  }
}
