package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.*;
import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

@EnabledIfEnvironmentVariable(named="ZKM_V5_LIVE_TEST", matches="true")
class BreakGamesTest {
  void check(){
    assertEquals("13388",System.getenv("ZKM_V5_DB_PORT"));
    assertEquals("18389",System.getenv("ZKM_V5_SERVER_PORT"));
  }
  @Test void capacityTransferAndTiming()throws Exception{
    check();
    var players=new ArrayList<Person>();
    var keys=new ArrayList<String>();
    String id="",room="";
    for(int i=0;i<9;i++){
      var p=new Person();
      players.add(p);
      if(i==0)room=p.call("GET","/spaces/hangang-sunset",null,200).path("roomId").asText();
      String key=p.join(room).path("id").asText();
      keys.add(key);
      if(i==0){
        id=p.call("POST","/break",b("key",key,"tab",p.tab,"op","create","group",true,"game","trio"),200).path("match").path("id").asText();
        assertFalse(id.isBlank());assertNotEquals(room,id);
      }else{
        var res=p.call("POST","/break",b("key",key,"tab",p.tab,"op","join","match",id),i==8?409:200);
        if(i==8)assertEquals("BREAK_FULL",res.path("code").asText());
        else{
          assertEquals(i+1,res.path("match").path("roster").size());
          p.call("POST","/break",b("key",key,"tab",p.tab,"op","ready","match",id,"run","","ready",true),200);
        }
      }
    }
    var host=players.getFirst();
    var nine=players.getLast();
    nine.call("POST","/break",b("key",keys.getFirst(),"tab",host.tab,"op","sync"),403);
    var started=host.call("POST","/break",b("key",keys.getFirst(),"tab",host.tab,"op","start","match",id,"run",""),200).path("match");
    assertEquals(8,started.path("roster").size());
    assertEquals(20000,started.path("end").asLong()-started.path("start").asLong());
    assertEquals(3,started.path("order").size());
    nine.call("POST","/break",b("key",keys.getLast(),"tab",nine.tab,"op","join","match",id),409);
    for(int i=0;i<8;i++){
      var p=players.get(i);
      var state=p.call("POST","/break",b("key",keys.get(i),"tab",p.tab,"op","sync"),200).path("match");
      assertEquals(started.path("order"),state.path("order"));
      assertEquals(started.path("start"),state.path("start"));
      assertTrue(state.path("roster").get(0).path("host").asBoolean());
      assertTrue(state.path("roster").get(0).path("me").asBoolean());
      p.call("POST","/break",b("key",keys.get(i),"tab",p.tab,"op","leave","match",id,"run",state.path("run")),200);
    }
  }
  @Test void sameFlightOnly()throws Exception{
    check();
    var db=new JdbcTemplate(new DriverManagerDataSource(IsolatedDatabase.url(),"zkm_v5_app",IsolatedDatabase.password()));
    var a=new Person();var b=new Person();
    String flight=StudyFlightTest.create(a,20,2).path("id").asText(),room="/study-flights/"+flight;
    var invite=a.call("GET",room,null,200).path("inviteToken");
    b.call("POST",room+"/accept",b("invite",invite),200);
    StudyFlightTest.seat(a,room,"04F",200);StudyFlightTest.seat(b,room,"05F",200);
    StudyFlightTest.ready(a,room);StudyFlightTest.ready(b,room);
    long start=System.currentTimeMillis()-70000;
    db.update("UPDATE study_flight SET arrival=arrival-departure+?,departure=? WHERE id=?",start,start,flight);
    for(int i=0;i<60&&!"FLYING".equals(db.queryForObject("SELECT phase FROM study_flight WHERE id=?",String.class,flight));i++)Thread.sleep(150);
    var j=a.call("POST",room+"/presence",b(),200).path("mine").path("journeyId");
    var k=b.call("POST",room+"/presence",b(),200).path("mine").path("journeyId");
    try{
      var id=a.call("POST","/break",b("op","create","key",j,"game","blocks","group",true),200).path("match").get("id");
      var other=new Person();
      var cafe=other.call("GET","/spaces/hangang-sunset",null,200);
      var token=other.join(cafe.path("roomId").asText()).path("id");
      other.call("POST","/break",b("op","join","key",token,"tab",other.tab,"match",id),404);
      b.call("POST","/break",b("op","join","key",k,"match",id),200);
      b.call("POST","/break",b("op","ready","key",k,"match",id,"run","","ready",true),200);
      var s=a.call("POST","/break",b("op","start","key",j,"match",id,"run",""),200).path("match");
      var t=b.call("POST","/break",b("op","sync","key",k),200).path("match");
      assertEquals(s.path("start"),t.path("start"));
      assertEquals(s.path("board"),t.path("board"));
      assertEquals("PAUSED",a.call("GET","/me/active-state",null,200).path("focus").path("state").asText());
      assertEquals("PAUSED",b.call("GET","/me/active-state",null,200).path("focus").path("state").asText());
    }finally{
      a.call("POST","/journeys/"+j.asText()+"/exit",b(),200);
      b.call("POST","/journeys/"+k.asText()+"/exit",b(),200);
    }
  }
}
