package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.*;
import static org.junit.jupiter.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

@EnabledIfEnvironmentVariable(named="ZKM_V5_LIVE_TEST", matches="true")
class DiaryTest {
  @Test void ownershipSchedulingAndMidnight() throws Exception {
    assertEquals("13388", System.getenv("ZKM_V5_DB_PORT"));
    assertEquals("18389", System.getenv("ZKM_V5_SERVER_PORT"));
    var p = new Person();
    var q = new Person();
    String day="2026-02-28", root="/me/diary", tasks=root+"/tasks", selection=root+"/selection";
    var plan=p.call("POST","/me/plans",b("title","기존 계획","goalMinutes",15,"planDate",day),200);
    var item=p.call("POST","/me/plans/"+plan.path("id").asText()+"/items",b("title","연습"),200);
    String id=item.path("id").asText(), path="/me/plan-items/"+id;
    assertEquals(day,p.call("GET",tasks,null,200).get(0).path("scheduled").asText());
    String key=UUID.randomUUID().toString();
    var cmd=b("title","독서","scheduled",day);
    var added=p.keyed("POST",tasks,cmd,200,key);
    assertEquals(added,p.keyed("POST",tasks,cmd,200,key));
    assertEquals(2,p.call("GET",tasks,null,200).size());
    String second=added.path("id").asText();
    var entry=b("title","기록","body","# 오늘\n- 연습\n한글","revision",0);
    p.call("PUT",root+"/"+day,entry,200);
    p.call("PUT",root+"/"+day,entry,200);
    p.call("PUT",root+"/"+day,b("title","다른 값","body","충돌","revision",0),409);
    assertTrue(q.call("GET",root+"?day="+day,null,200).path("entry").isNull());
    assertTrue(q.call("GET",tasks,null,200).isEmpty());
    q.call("PATCH",path,b("done",true),404);
    q.call("PUT",selection,b("itemId",id),404);
    p.call("PUT",selection,b("itemId",id),200);
    var focus=p.call("POST","/focus-sessions",b("timezone","Asia/Seoul","targetMinutes",15),200);
    String sid=focus.path("id").asText();
    assertEquals(plan.path("id"),focus.path("planId"));
    q.call("PUT",selection,b("itemId",q.call("POST",tasks,cmd,200).path("id"),"sessionId",sid),404);
    p.call("PUT",selection,b("itemId",second,"sessionId",sid),200);
    p.call("POST","/focus-sessions/"+sid+"/end",b("expectedVersion",1),200);
    assertEquals(0,p.call("GET","/me/passport",null,200).path("completed").size());
    p.call("PATCH",path,b("scheduled","2026-03-04","done",true,"timezone","Asia/Seoul"),200);
    p.call("PATCH","/me/plan-items/"+second,b("done",true),200);
    var db=new JdbcTemplate(new DriverManagerDataSource(
        IsolatedDatabase.url(),"zkm_v5_app",IsolatedDatabase.password()));
    long midnight=java.time.Instant.parse("2026-02-28T15:00:00Z").toEpochMilli();
    db.update("UPDATE focus_session SET started_ms=?,ended_ms=? WHERE id=? AND user_id=?",
        midnight-70000,midnight+81000,sid,p.user);
    db.update("UPDATE focus_interval SET start_ms=?,end_ms=? WHERE session_id=?",midnight-70000,midnight+81000,sid);
    var feb=p.call("GET",root+"?day="+day,null,200);
    assertEquals(70,feb.path("days").get(0).path("focusedSeconds").asInt());
    assertEquals(2,feb.path("visits").get(0).path("itemIds").size());
    assertEquals(entry.path("body"),feb.path("entry").path("body"));
    var march=p.call("GET",root+"?day=2026-03-01",null,200);
    assertEquals(81,march.path("visits").get(0).path("focusedSeconds").asInt());
    var page=p.call("GET","/me/passport",null,200);
    assertEquals(151,page.path("focusedSeconds").asInt());
    assertEquals(2,page.path("completed").size());
    p.call("PATCH",path,b("done",false),200);
    assertEquals(1,p.call("GET","/me/passport",null,200).path("completed").size());
  }
}
