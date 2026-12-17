package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import jakarta.servlet.http.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.Principal;
import java.time.Duration;
import java.util.*;
import org.springframework.web.bind.annotation.*;

/** Authorization code stays on the server. Never request contacts, email or a Kakao messaging scope. */
@RestController
@RequestMapping("/api/v1/auth/kakao")
class KakaoLogin {
  final Accounts accounts;
  final Store s;
  final StudyInvites invites;
  final DeviceLogin devices;
  final HttpClient client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
  static final String CALLBACK="/api/v1/auth/kakao/callback";
  static final String FLOW="kakao.flow", JOIN="kakao.join";
  static final long TTL=600000;
  record Flow(String state,String next,String callback,String link,boolean remember,long until){}
  record Join(String subject,String next,boolean remember,long until){}
  KakaoLogin(Accounts accounts,Store s,StudyInvites invites,DeviceLogin devices){
    this.accounts=accounts;this.s=s;this.invites=invites;this.devices=devices;
  }
  static Path runtime(){return Path.of(System.getenv().getOrDefault("ZKM_V5_RUNTIME",".runtime"));}
  Properties config(){
    Properties c=new Properties();
    try(var input=Files.newInputStream(runtime().resolve("kakao-login.properties"))){c.load(input);}
    catch(Exception ignored){c.clear();}
    return c;
  }
  String origin(HttpServletRequest r){
    return DeviceLogin.guest(r)?invites.activeOrigin():
      "http://127.0.0.1:"+("18389".equals(System.getenv("ZKM_V5_SERVER_PORT"))?"18390":"18388");
  }
  static String enc(String t){return URLEncoder.encode(t,StandardCharsets.UTF_8);}
  static String safe(Object value){
    String v=Objects.toString(value,"/");
    return v.matches("/(?:mypage|avatar-studio|journal|community|spaces|flight|study-flights(?:\\?code=resume|/[a-f0-9-]{36}(?:\\?(?:invite=[a-f0-9]{64}|action=join))?)?)?")?v:"/";
  }
  @GetMapping("/status")
  Object status(Principal p,HttpServletRequest r,HttpServletResponse res){
    res.setHeader("Cache-Control","no-store");
    var session=r.getSession(false);
    boolean pending=session!=null && session.getAttribute(JOIN) instanceof Join j && j.until()>System.currentTimeMillis();
    return obj("enabled",!config().getProperty("key","").isBlank()&&!origin(r).isEmpty(),
      "linked",p!=null&&s.first("SELECT user_id FROM kakao_identity WHERE user_id=?",p.getName())!=null,
      "local",p!=null&&s.first("SELECT id FROM member WHERE id=? AND password_hash<>'!KAKAO'",p.getName())!=null,
      "pending",pending,"days",devices.days);
  }
  @PostMapping("/start")
  Object start(@RequestBody Map<String,Object> b,Principal p,HttpServletRequest r){
    String key=config().getProperty("key",""),base=origin(r);
    if(key.isBlank()||base.isEmpty())throw new Fault(503,"KAKAO_CONFIG");
    String link=null;
    if(Boolean.TRUE.equals(b.get("link"))){
      if(p==null||DeviceLogin.guest(r))throw new Fault(403,"FORBIDDEN");
      link=p.getName();
      var row=s.require("SELECT password_hash FROM member WHERE id=?",link);
      if(!accounts.matches(Objects.toString(b.get("password"),""),(String)row.get("password_hash")))
        throw new Fault(401,"INVALID_CREDENTIALS");
    }
    String next=link==null?safe(b.get("next")):"/mypage";
    String state=StudyInvites.random(32),callback=base+CALLBACK;
    var h=r.getSession();
    synchronized(h){
      h.removeAttribute(JOIN);
      h.setAttribute(FLOW,new Flow(state,next,callback,link,Boolean.TRUE.equals(b.get("remember")),System.currentTimeMillis()+TTL));
    }
    return obj("url","https://kauth.kakao.com/oauth/authorize?response_type=code&client_id="+enc(key)
      +"&redirect_uri="+enc(callback)+"&state="+state+(link==null?"":"&prompt=login"));
  }
  String subject(String code,String callback) throws Exception {
    var c=config();
    String body="grant_type=authorization_code&client_id="+enc(c.getProperty("key"))+"&redirect_uri="+enc(callback)
      +"&code="+enc(code)+(c.getProperty("secret","").isBlank()?"":"&client_secret="+enc(c.getProperty("secret")));
    var token=json(HttpRequest.newBuilder(URI.create("https://kauth.kakao.com/oauth/token"))
      .header("Content-Type","application/x-www-form-urlencoded;charset=utf-8")
      .POST(HttpRequest.BodyPublishers.ofString(body))).path("access_token").asText("");
    if(token.isBlank())throw new IllegalArgumentException();
    String id=json(HttpRequest.newBuilder(URI.create("https://kapi.kakao.com/v2/user/me"))
      .header("Authorization","Bearer "+token).header("Content-Type","application/x-www-form-urlencoded;charset=utf-8")
      .POST(HttpRequest.BodyPublishers.ofString("property_keys=%5B%5D"))).path("id").asText("");
    if(!id.matches("[1-9][0-9]{0,30}"))throw new IllegalArgumentException();
    return id;
  }
  com.fasterxml.jackson.databind.JsonNode json(HttpRequest.Builder b)throws Exception{
    var res=client.send(b.timeout(Duration.ofSeconds(8)).build(),HttpResponse.BodyHandlers.ofString());
    if(res.statusCode()!=200)throw new IllegalArgumentException();
    return s.json.readTree(res.body());
  }
  void back(HttpServletResponse res,String status,String next){
    res.setStatus(303);
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Location","/#/auth?oauth="+status+"&next="+enc(next));
  }
  @GetMapping("/callback")
  void callback(HttpServletRequest r,HttpServletResponse res,Principal p){
    var h=r.getSession(false);
    Flow f=null;
    if(h!=null)synchronized(h){
      if(h.getAttribute(FLOW) instanceof Flow v && v.state().equals(r.getParameter("state"))){
        f=v;h.removeAttribute(FLOW);
      }
    }
    if(f==null||f.until()<System.currentTimeMillis()||!f.callback().equals(origin(r)+CALLBACK)){
      back(res,"expired","/");return;
    }
    String code=r.getParameter("code");
    if(code==null||r.getParameter("error")!=null){back(res,"cancel",f.next());return;}
    try{
      String id=subject(code,f.callback());
      complete(id,f,p,r,res);
    }catch(Exception ignored){back(res,"failed",f.next());}
  }
  void complete(String id,Flow f,Principal p,HttpServletRequest r,HttpServletResponse res){
    var row=s.first("SELECT user_id FROM kakao_identity WHERE provider_id=?",id);
    if(f.link()!=null){
      if(p==null||!p.getName().equals(f.link())||DeviceLogin.guest(r)){back(res,"expired",f.next());return;}
      try{s.db.update("INSERT INTO kakao_identity VALUES(?,?,?,NULL)",id,f.link(),System.currentTimeMillis());}
      catch(org.springframework.dao.DuplicateKeyException conflict){back(res,"linkedElsewhere",f.next());return;}
      r.changeSessionId();back(res,"linked",f.next());return;
    }
    if(row==null){
      r.getSession().setAttribute(JOIN,new Join(id,f.next(),f.remember(),System.currentTimeMillis()+TTL));
      back(res,"join",f.next());return;
    }
    String uid=(String)row.get("user_id");
    if(DeviceLogin.guest(r)&&!accounts.remoteMember(r,uid)){back(res,"restricted",f.next());return;}
    accounts.signIn(uid,r,res,f.remember());
    back(res,"ok",f.next());
  }
  @PostMapping("/finish")
  Object finish(@RequestBody Map<String,Object>b,HttpServletRequest r,HttpServletResponse res){
    var h=r.getSession(false);
    if(h==null||!(h.getAttribute(JOIN) instanceof Join j)||j.until()<System.currentTimeMillis())
      throw new Fault(410,"KAKAO_EXPIRED");
    if(!Boolean.TRUE.equals(b.get("terms")))throw new Fault(422,"TERMS_REQUIRED");
    String name=Accounts.nickname(b),uid=s.id();
    try{
      s.tx.executeWithoutResult(tx->{
        // The legacy schema requires a unique email. This non-routable internal
        // identifier is hidden from the profile and cannot authenticate.
        s.db.update("INSERT INTO member(id,email,nickname,password_hash) VALUES(?,?,?,'!KAKAO')",
          uid,uid+"@identity.0km.invalid",name);
        s.db.update("INSERT INTO kakao_identity VALUES(?,?,?,?)",j.subject(),uid,System.currentTimeMillis(),"study-1");
      });
    }catch(org.springframework.dao.DuplicateKeyException duplicate){throw new Fault(409,"KAKAO_DUPLICATE");}
    accounts.signIn(uid,r,res,j.remember());
    return obj("id",uid,"next",j.next());
  }
}
