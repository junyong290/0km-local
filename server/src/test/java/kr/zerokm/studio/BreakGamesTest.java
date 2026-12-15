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
  JsonNode game(Person p,JsonNode membership,int status,Object... body)throws Exception{
    return p.call("POST","/break",b(body).put("key",membership.path("id").asText())
      .put("tab",p.tab),status);
  }
  @Test void cafeLobbiesArePrivateAndReconnectToTheSameSeat()throws Exception{
    check();
    var a=new Person();var friend=new Person();var other=new Person();
    String room=a.call("GET","/spaces/hangang-sunset",null,200).path("roomId").asText();
    var ma=a.join(room);var mb=friend.join(room);var mc=other.join(room);
    var lobby=game(a,ma,200,"op","create","group",true,"game","tower").path("match");
    String id=lobby.path("id").asText(),code=lobby.path("code").asText();
    assertTrue(code.matches("[0-9]{6}"));
    var rooms=game(friend,mb,200,"op","list").path("rooms");
    assertTrue(rooms.findValuesAsText("id").contains(id));
    assertFalse(rooms.toString().contains("messages"));
    var joined=game(friend,mb,200,"op","join","code",code).path("match");
    assertEquals(id,joined.path("id").asText());
    assertEquals(2,game(friend,mb,200,"op","join","match",id).path("match").path("roster").size());
    var third=game(other,mc,200,"op","create","group",true,"game","gate").path("match");
    assertNotEquals(code,third.path("code").asText());
    game(other,mc,409,"op","join","match",id);
    game(other,mc,409,"op","chat","match",id,"run","","text","다른 방","clientId","abc");
    game(friend,mb,403,"op","start","match",id,"run","");
    game(a,ma,409,"op","start","match",id,"run","");
    game(other,mc,200,"op","leave","match",third.path("id"),"run","");
    game(other,mc,200,"op","join","match",id);
    game(other,mc,200,"op","ready","match",id,"run","","ready",true);
    // Even two ready players cannot silently eject a third player.
    game(a,ma,409,"op","start","match",id,"run","");
    game(other,mc,200,"op","leave","match",id,"run","");
    String text="오늘도 함께 <출발>!";
    for(int i=0;i<2;i++)game(a,ma,200,"op","chat","match",id,"run","","text",text,"clientId","same");
    var lines=game(friend,mb,200,"op","sync").path("match").path("messages");
    assertEquals(1,lines.findValuesAsText("text").stream().filter(text::equals).count());
    assertEquals(joined.path("roster").get(0).path("id"),lines.get(lines.size()-1).path("author"));
    assertFalse(game(other,mc,200,"op","sync").toString().contains(text));
    friend.call("POST","/rooms/"+room+"/leave",friend.ctrl(mb),200);
    var refreshed=friend.join(room);
    assertNotEquals(mb.path("id"),refreshed.path("id"));
    game(friend,mb,403,"op","sync");
    assertEquals(id,game(friend,refreshed,200,"op","list").path("resumeId").asText());
    var resumed=game(friend,refreshed,200,"op","sync").path("match");
    assertEquals(joined.path("roster").get(1).path("id"),resumed.path("roster").get(1).path("id"));
    assertEquals(lines,resumed.path("messages"));
    game(a,ma,200,"op","leave","match",id,"run","");
    assertTrue(game(friend,refreshed,200,"op","sync").path("match").path("roster").get(0).path("host").asBoolean());
    game(friend,refreshed,200,"op","leave","match",id,"run","");
    game(a,ma,404,"op","join","code",code);
  }
  @Test void everySharedGameHasOneServerClockAndOrder()throws Exception{
    check();
    var a=new Person();var friend=new Person();
    String room=a.call("GET","/spaces/hangang-sunset",null,200).path("roomId").asText();
    var ma=a.join(room);var mb=friend.join(room);
    for(String mode:new String[]{"mole","circle","signal","gate","shop","tower","blocks","draw","trio"}){
      var lobby=game(a,ma,200,"op","create","group",true,"game",mode).path("match");
      var id=lobby.path("id");
      game(friend,mb,200,"op","join","match",id);
      game(friend,mb,200,"op","ready","match",id,"run","","ready",true);
      var first=game(a,ma,200,"op","start","match",id,"run","").path("match");
      var second=game(friend,mb,200,"op","sync").path("match");
      for(String field:new String[]{"id","run","start","end","mode","order","round"})
        assertEquals(first.path(field),second.path(field),field);
      assertEquals(mode.equals("draw")?50000:20000,first.path("end").asLong()-first.path("start").asLong());
      if(mode.equals("trio"))assertEquals(3,first.path("order").size());
      game(friend,mb,200,"op","leave","match",id,"run",first.path("run"));
      game(a,ma,200,"op","leave","match",id,"run",first.path("run"));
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
      var lobby=a.call("POST","/break",b("op","create","key",j,"game","blocks","group",true),200).path("match");
      var id=lobby.get("id");
      assertTrue(b.call("POST","/break",b("op","list","key",k),200).path("rooms").findValuesAsText("id").contains(id.asText()));
      var other=new Person();
      var cafe=other.call("GET","/spaces/hangang-sunset",null,200);
      var token=other.join(cafe.path("roomId").asText()).path("id");
      other.call("POST","/break",b("op","join","key",token,"tab",other.tab,"match",id),404);
      other.call("POST","/break",b("op","join","key",token,"tab",other.tab,"code",lobby.path("code")),404);
      b.call("POST","/break",b("op","join","key",k,"match",id),200);
      b.call("POST","/break",b("op","chat","key",k,"match",id,"run","","text","비행 중","clientId","inflight"),200);
      assertTrue(a.call("POST","/break",b("op","sync","key",j),200).path("match").path("messages").findValuesAsText("text").contains("비행 중"));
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
