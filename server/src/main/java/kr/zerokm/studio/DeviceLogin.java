package kr.zerokm.studio;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
class DeviceLogin {
  final Store s;
  final StudyInvites invites;
  final int days;
  static final String DEVICE="deviceGrant";
  DeviceLogin(Store s,StudyInvites invites,@Value("${ZKM_REMEMBER_DAYS:30}") int days){
    this.s=s;this.invites=invites;this.days=Math.max(1,Math.min(days,30));
  }
  static boolean guest(HttpServletRequest r){return "1".equals(r.getHeader("X-Study-Guest"));}
  String audience(HttpServletRequest r){return guest(r)?invites.activeOrigin():"local";}
  String name(HttpServletRequest r){
    return guest(r)?"__Host-0km-remember":"ZKM_DEVICE_"+r.getLocalPort();
  }
  String hash(HttpServletRequest r){
    if(r.getCookies()!=null)for(var c:r.getCookies())
      if(name(r).equals(c.getName()) && c.getValue().matches("[a-f0-9]{64}"))return digest(c.getValue());
    return "";
  }
  static String digest(String v){return Store.digest(v.getBytes(StandardCharsets.US_ASCII));}
  void cookie(HttpServletRequest r,HttpServletResponse res,String token,long seconds){
    res.addHeader("Set-Cookie",ResponseCookie.from(name(r),token).path("/").httpOnly(true)
      .secure(guest(r)||r.isSecure()).sameSite("Lax").maxAge(seconds).build().toString());
  }
  void forget(HttpServletRequest r,HttpServletResponse res){
    var session=r.getSession(false);
    String id=session==null?"":Objects.toString(session.getAttribute(DEVICE),"");
    String old=hash(r);
    if(!id.isEmpty()||!old.isEmpty()){
      s.db.update("DELETE FROM device_login WHERE id=? OR token_hash=?",id,old);
      cookie(r,res,"",0);
    }
  }
  void issue(String user,HttpServletRequest r,HttpServletResponse res){
    String token=StudyInvites.random(32),id=s.id(),scope=audience(r);
    if(scope.isEmpty())return;
    long now=System.currentTimeMillis(),ttl=days*86400L;
    s.db.update("DELETE FROM device_login WHERE expires_ms<=?",now);
    s.db.update("INSERT INTO device_login(id,user_id,token_hash,audience,expires_ms) VALUES(?,?,?,?,?)",
      id,user,digest(token),scope,now+ttl*1000);
    r.getSession().setAttribute(DEVICE,id);
    cookie(r,res,token,ttl);
  }
  OncePerRequestFilter filter(Accounts accounts){
    return new OncePerRequestFilter(){
      protected void doFilterInternal(HttpServletRequest r,HttpServletResponse res,FilterChain chain)
          throws java.io.IOException,ServletException{
        var session=r.getSession(false);
        Object grant=session==null?null:session.getAttribute(DEVICE);
        if(grant!=null && s.first("SELECT id FROM device_login WHERE id=? AND audience=? AND expires_ms>?",
            grant,audience(r),System.currentTimeMillis())==null){
          session.invalidate();SecurityContextHolder.clearContext();
        }
        // One bootstrap request restores an identity. Never authenticate a
        // cross-site mutation from the long-lived cookie alone.
        if("GET".equals(r.getMethod()) && "/api/v1/me".equals(r.getRequestURI()) &&
            SecurityContextHolder.getContext().getAuthentication()==null)restore(r,res,accounts);
        chain.doFilter(r,res);
      }
    };
  }
  void restore(HttpServletRequest r,HttpServletResponse res,Accounts accounts){
    String old=hash(r),scope=audience(r);
    if(old.isEmpty()||scope.isEmpty())return;
    var row=s.first("SELECT id,user_id,expires_ms FROM device_login WHERE token_hash=? AND audience=?",old,scope);
    if(row==null)return;
    String uid=(String)row.get("user_id"),token=StudyInvites.random(32);
    long now=System.currentTimeMillis(),seconds=(((Number)row.get("expires_ms")).longValue()-now)/1000;
    if(seconds<1 || guest(r)&&!accounts.remoteMember(r,uid))return;
    if(s.db.update("UPDATE device_login SET token_hash=? WHERE id=? AND token_hash=? AND expires_ms>?",
        digest(token),row.get("id"),old,now)!=1)return;
    if(r.getSession(false)!=null)r.getSession().invalidate();
    accounts.bind(uid,r,res);
    r.getSession().setAttribute(DEVICE,row.get("id"));
    cookie(r,res,token,seconds);
  }
}
