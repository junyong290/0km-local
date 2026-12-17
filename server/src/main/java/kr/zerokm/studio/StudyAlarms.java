package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;

// Install a provider only after channel approval, account consent and a
// reviewed template. The provider must use the supplied key for deduplication.
interface KakaoStudyNotice {
  String request(String userId, String roomId, long revision, String key) throws Exception;
}

@RestController
@RequestMapping("/api/v1/study-alarms")
class StudyAlarms {
  final Store s;
  final ObjectProvider<KakaoStudyNotice> kakao;
  final AtomicBoolean sending=new AtomicBoolean();
  @Value("${ZKM_PUSH_PUBLIC:}") String publicKey;
  @Value("${ZKM_PUSH_PRIVATE_PKCS8:}") String privateKey;
  @Value("${ZKM_PUSH_CONTACT:}") String contact;
  final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
  static final String LIVE="""
      FROM study_alarm a JOIN study_flight f ON a.flight_id=f.id AND a.revision=f.revision
      JOIN study_passenger p ON p.flight_id=f.id AND p.user_id=a.user_id
      WHERE a.status='AVAILABLE' AND f.phase='SCHEDULED' AND f.departure>?
      """;

  StudyAlarms(Store s,ObjectProvider<KakaoStudyNotice> kakao){this.s=s;this.kakao=kakao;}
  boolean configured(){return !publicKey.isBlank() && !privateKey.isBlank() && !contact.isBlank();}

  @GetMapping
  Object list(Principal principal) {
    String uid=principal.getName();
    return obj("pushKey",configured()?publicKey:"",
        "alarms",s.rows("SELECT a.flight_id AS id,a.revision,f.name,f.zone,f.departure,a.push_state AS pushState,a.kakao_state AS kakaoState "+LIVE+
            " AND a.user_id=? AND a.acknowledged=FALSE ORDER BY f.departure",System.currentTimeMillis(),uid));
  }

  @PostMapping("/read")
  Object read(Principal principal,@RequestBody Map<String,Object> b) {
    s.db.update("UPDATE study_alarm SET acknowledged=TRUE WHERE user_id=? AND flight_id=? AND revision=?",
        principal.getName(),str(b,"id",36),number(b,"revision"));
    return obj("read",true);
  }

  static URI destination(String endpoint) {
    try {
      URI u=URI.create(endpoint);
      String host=Objects.toString(u.getHost(),"");
      boolean known=host.equals("fcm.googleapis.com") || host.equals("updates.push.services.mozilla.com")
          || host.equals("web.push.apple.com") || host.endsWith(".notify.windows.com");
      if (known && "https".equals(u.getScheme()) && u.getUserInfo()==null && u.getPort()==-1
          && u.getFragment()==null && u.getPath().length()>1) return u;
    } catch (IllegalArgumentException ignored) {}
    throw new Fault(422,"INVALID_PUSH_ENDPOINT");
  }

  @PostMapping("/push")
  Object subscribe(Principal principal,@RequestBody Map<String,Object> b) {
    String uid=principal.getName(),url=str(b,"endpoint",2048),hash=digest(url.getBytes(StandardCharsets.UTF_8));
    if (Boolean.TRUE.equals(b.get("enabled"))) {
      if (!configured()) throw new Fault(409,"PUSH_UNAVAILABLE");
      destination(url);
      s.db.update("INSERT INTO study_push(endpoint_hash,endpoint,user_id) VALUES(?,?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)",hash,url,uid);
    } else s.db.update("DELETE FROM study_push WHERE endpoint_hash=? AND user_id=?",hash,uid);
    return obj("enabled",Boolean.TRUE.equals(b.get("enabled")));
  }

  @Scheduled(fixedDelay=3000)
  public void due() {
    long now=System.currentTimeMillis();
    s.db.update("""
        UPDATE study_alarm a JOIN study_flight f ON f.id=a.flight_id AND a.revision=f.revision
        SET a.status=IF(f.departure>?, 'AVAILABLE','EXPIRED')
        WHERE a.status='WAITING' AND a.due<=? AND f.phase='SCHEDULED'
        """,now,now);
    for(var a:s.rows("SELECT a.user_id,a.flight_id,a.revision,f.name "+LIVE+
        " AND NOT EXISTS(SELECT 1 FROM atlas_notice n WHERE n.recipient=a.user_id AND n.event_key=CONCAT('alarm:',a.flight_id,':',a.revision))",now))
      Inbox.send(s,(String)a.get("user_id"),null,"ALARM",(String)a.get("flight_id"),(String)a.get("name"),
          "alarm:"+a.get("flight_id")+":"+a.get("revision"));
    if (!sending.compareAndSet(false,true)) return;
    Thread.startVirtualThread(()->{
      try {
        for (var a:s.rows("SELECT a.flight_id,a.user_id,a.revision,a.kind "+LIVE+
            " AND (a.push_state='PENDING' OR a.kakao_state='PENDING') ORDER BY a.due LIMIT 64",System.currentTimeMillis())) {
          for (String channel:List.of("push_state","kakao_state")) dispatch(a,channel);
        }
      } finally { sending.set(false); }
    });
  }

  void dispatch(Map<String,Object> a,String channel) {
    String uid=(String)a.get("user_id"),id=(String)a.get("flight_id");
    long revision=number(a,"revision");
    String sql="UPDATE study_alarm SET "+channel+"=? WHERE flight_id=? AND user_id=? AND revision=? AND kind=? AND status='AVAILABLE' AND "+channel+"=?";
    if (s.db.update(sql,"REQUESTING",id,uid,revision,a.get("kind"),"PENDING")!=1) return;
    String result;
    try {
      if (s.first("SELECT f.id "+LIVE+" AND a.flight_id=? AND a.user_id=? AND a.revision=?",System.currentTimeMillis(),id,uid,revision)==null) result="VOID";
      else if ("push_state".equals(channel)) result=push(uid);
      else {
        var adapter=kakao.getIfAvailable();
        result=adapter==null?"UNCONFIGURED":adapter.request(uid,id,revision,id+"/"+uid+"/"+revision+"/TEN_MINUTES");
      }
    } catch (Exception e) { result="UNKNOWN"; } // Never retry an ambiguous provider request blindly.
    s.db.update(sql,result,id,uid,revision,a.get("kind"),"REQUESTING");
  }

  static String b64(byte[] bytes){return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);}
  // Empty Web Push payload. The worker retrieves only the signed-in user's
  // current reminders, so an old push never carries private room information.
  String push(String uid) throws Exception {
    if (!configured()) return "UNCONFIGURED";
    int accepted=0,failed=0;
    for (var sub:s.rows("SELECT endpoint,endpoint_hash FROM study_push WHERE user_id=?",uid)) {
      try {
        URI uri=destination((String)sub.get("endpoint"));
        String claims=s.encode(obj("aud","https://"+uri.getHost(),"exp",Instant.now().getEpochSecond()+3600,"sub",contact));
        String unsigned=b64("{\"typ\":\"JWT\",\"alg\":\"ES256\"}".getBytes(StandardCharsets.UTF_8))+"."+b64(claims.getBytes(StandardCharsets.UTF_8));
        Signature sig=Signature.getInstance("SHA256withECDSAinP1363Format");
        sig.initSign(KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(privateKey))));
        sig.update(unsigned.getBytes(StandardCharsets.US_ASCII));
        var request=HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(5)).header("TTL","60")
            .header("Authorization","vapid t="+unsigned+"."+b64(sig.sign())+", k="+publicKey)
            .POST(HttpRequest.BodyPublishers.noBody()).build();
        int status=http.send(request,HttpResponse.BodyHandlers.discarding()).statusCode();
        if (status==404 || status==410) s.db.update("DELETE FROM study_push WHERE endpoint_hash=? AND user_id=?",sub.get("endpoint_hash"),uid);
        if (status/100==2) accepted++; else failed++;
      } catch (Exception ignored) {failed++;}
    }
    return failed>0?(accepted>0?"PARTIAL":"FAILED"):accepted>0?"REQUEST_ACCEPTED":"NO_SUBSCRIPTION";
  }
}
