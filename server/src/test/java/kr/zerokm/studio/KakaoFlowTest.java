package kr.zerokm.studio;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static kr.zerokm.studio.Store.obj;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.mock.web.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.core.context.SecurityContextHolder;

class KakaoFlowTest {
  @Test void destination(){
    var next="/study-flights/"+UUID.randomUUID()+"?invite="+"a".repeat(64);
    assertEquals(next,KakaoLogin.safe(next));
    for(String unsafe:List.of("//evil","https://evil","/auth","/flight%0d","/study-flights/../../admin"))
      assertEquals("/",KakaoLogin.safe(unsafe));
  }

  // Only the remote provider response is substituted. Use the real transaction,
  // schema, security context, session rotation and cookie issuance on -Check.
  @Test @EnabledIfEnvironmentVariable(named="ZKM_V5_LIVE_TEST",matches="true")
  void callbackAndLink(){
    assertEquals("13388",System.getenv("ZKM_V5_DB_PORT"));
    var ds=new DriverManagerDataSource(IsolatedDatabase.url(),"zkm_v5_app",IsolatedDatabase.password());
    var s=new Store(new JdbcTemplate(ds),new com.fasterxml.jackson.databind.ObjectMapper(),
        new TransactionTemplate(new DataSourceTransactionManager(ds)));
    var devices=new DeviceLogin(s,null,30);
    var accounts=new Accounts(devices,mock(AccountSessions.class),s,new HttpSessionSecurityContextRepository(),
        new BCryptPasswordEncoder(),null,"");
    String subject="8"+System.nanoTime(),next="/study-flights/"+UUID.randomUUID()+"?invite="+"a".repeat(64);
    var k=new KakaoLogin(accounts,s,null,devices){
      Properties config(){var p=new Properties();p.setProperty("key","test");return p;}
      String subject(String code,String cb){if(!"valid".equals(code))throw new IllegalArgumentException();return subject;}
    };
    try {
      var r=new MockHttpServletRequest();var res=new MockHttpServletResponse();
      k.start(obj("next",next,"remember",true),null,r);
      var flow=(KakaoLogin.Flow)r.getSession().getAttribute(KakaoLogin.FLOW);
      r.setParameter("state","wrong");k.callback(r,res,null);
      assertTrue(res.getHeader("Location").contains("expired"));
      r.setParameter("state",flow.state());r.setParameter("code","valid");k.callback(r,res,null);
      assertTrue(res.getHeader("Location").contains("oauth=join&next="+KakaoLogin.enc(next)));
      k.callback(r,res,null);assertTrue(res.getHeader("Location").contains("expired"));
      assertThrows(Fault.class,()->k.finish(obj("nickname","나래"),r,res));
      k.finish(obj("nickname","나래"+subject.substring(2,11),"terms",true),r,res);
      String uid=SecurityContextHolder.getContext().getAuthentication().getName();
      assertEquals(1,s.db.queryForObject("SELECT COUNT(*) FROM device_login WHERE user_id=?",Integer.class,uid));
      assertThrows(Fault.class,()->k.finish(obj("nickname","나래","terms",true),r,res));
      k.complete(subject,flow,null,r,res);
      assertTrue(res.getHeader("Location").contains("oauth=ok"));
      assertEquals(uid,SecurityContextHolder.getContext().getAuthentication().getName());
      String other=s.id(),password=UUID.randomUUID().toString();
      s.db.update("INSERT INTO member(id,email,nickname,password_hash) VALUES(?,?,?,?)",other,other+"@test.invalid","연결"+other.substring(0,8),accounts.passwords.encode(password));
      assertThrows(Fault.class,()->k.start(obj("link",true,"password","wrong"),()->other,r));
      k.start(obj("link",true,"password",password),()->other,r);
      var link=(KakaoLogin.Flow)r.getSession().getAttribute(KakaoLogin.FLOW);
      k.complete(subject,link,()->other,r,res);
      assertTrue(res.getHeader("Location").contains("linkedElsewhere"));
      k.complete(subject+"2",link,()->other,r,res);
      assertTrue(res.getHeader("Location").contains("oauth=linked&"));
      k.complete(subject+"2",flow,null,r,res);
      assertEquals(other,SecurityContextHolder.getContext().getAuthentication().getName());
      for(String outcome:List.of("cancel","failed")){
        k.start(obj("next",next),null,r);
        r.setParameter("state",((KakaoLogin.Flow)r.getSession().getAttribute(KakaoLogin.FLOW)).state());
        if(outcome.equals("cancel"))r.removeParameter("code");else r.setParameter("code","invalid");
        k.callback(r,res,null);assertTrue(res.getHeader("Location").contains("oauth="+outcome+"&"));
      }
    } finally {SecurityContextHolder.clearContext();}
  }
}
