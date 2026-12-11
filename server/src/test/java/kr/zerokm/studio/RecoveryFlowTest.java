package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.b;
import static org.junit.jupiter.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "ZKM_V5_LIVE_TEST", matches = "true")
class RecoveryFlowTest {
  @Test void recoveryRotatesAndEndsExistingLogin() throws Exception {
    var a = new LiveFlowTest.Person();
    var b = new LiveFlowTest.Person();
    String root = "/auth/recovery/";
    var first = a.call("POST", root+"issue", b("password", a.pass), 200);
    var second = a.call("POST", root+"issue", b("password", a.pass), 200);
    b.call("POST","/auth/logout",b(),200);
    b.token();
    b.call("POST",root+"email",first.deepCopy(),422);
    assertEquals(a.email,b.call("POST",root+"email",second.deepCopy(),200).path("email").asText());
    String password = UUID.randomUUID().toString();
    var form = b("email",a.email,"code",second.path("code").asText(),"password",password);
    var next = b.call("POST",root+"reset",form,200);
    b.call("POST",root+"reset",form,422);
    assertEquals(a.email,b.call("POST",root+"email",next.deepCopy(),200).path("email").asText());
    a.call("GET","/me",null,401);
    b.call("POST","/auth/login",b("email",a.email,"password",a.pass),401);
    assertEquals(a.user,b.call("POST","/auth/login",b("email",a.email,"password",password),200).path("id").asText());
  }
}
