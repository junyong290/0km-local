package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.*;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** Run only against the disposable -Check service, never a personal database. */
@EnabledIfEnvironmentVariable(named="ZKM_V5_LIVE_TEST", matches="true")
class StudyFlightTest {
  final JdbcTemplate db=new JdbcTemplate(new DriverManagerDataSource(IsolatedDatabase.url(),"zkm_v5_app",IsolatedDatabase.password()));
  static final String BASE_PATH="/study-flights/";
  final ArrayList<Person> accounts=new ArrayList<>();
  @BeforeEach void requireCheckPorts(){
    assertEquals("13388",System.getenv("ZKM_V5_DB_PORT"),"Run against the isolated -Check DB");
    assertEquals("18389",System.getenv("ZKM_V5_SERVER_PORT"),"Run against the isolated -Check API");
  }
  Person synthetic()throws Exception{
    Person p=new Person();
    accounts.add(p);
    return p;
  }
  @AfterEach void closeSyntheticSessions()throws Exception{
    for(var p:accounts){
      var state=p.call("GET","/me/active-state",null,200);
      var f=state.path("focus");
      var j=state.path("journey");
      if(j.has("id") && j.hasNonNull("partyId")){
        p.call("POST","/journeys/"+j.path("id").asText()+"/exit",b(),200);
        continue;
      }
      if(j.has("id"))p.call("POST","/journeys/"+j.path("id").asText()+"/cancel",b("expectedVersion",j.get("version")),200);
      if(f.has("id"))p.call("POST","/focus-sessions/"+f.path("id").asText()+"/end",b("expectedVersion",f.get("version")),200);
    }
  }
  static String future(int minutes){
    long slot=Math.floorDiv(System.currentTimeMillis()+minutes*60_000L+299_999L,300_000L);
    return LocalDateTime.ofInstant(Instant.ofEpochMilli(slot*300_000L),ZoneOffset.UTC).toString();
  }

  @Test void staleSeatTokenNeverCommitsAndOnlySameBrowserKeepsControl()throws Exception{
    var host=synthetic();var guest=synthetic();var stranger=synthetic();
    String room=BASE_PATH+create(host,30,4).path("id").asText();
    var entry=b("invite",host.call("GET",room,null,200).path("inviteToken"),"revision",1);
    guest.call("POST",room+"/enter",entry,200);
    var preview=b("stage","seat","candidate","10D","layoutVersion","6.0.0");
    guest.call("POST",room+"/presence",preview,200);
    var login=b("email",guest.email,"password",guest.pass);
    guest.call("POST","/auth/login",login,200);
    var rejected=guest.call("POST",room+"/presence",preview,403);
    assertEquals("CSRF_STALE",rejected.path("code").asText());
    assertTrue(rejected.path("requestId").asText().matches("[0-9a-f]{12}"));
    assertEquals("CSRF_STALE",seat(guest,room,"10D",403).path("code").asText());
    assertFalse(guest.call("GET",room,null,200).path("mine").hasNonNull("ticket"));
    assertEquals(guest.user,guest.call("GET","/auth/csrf",null,200).path("account").asText());
    guest.token();
    guest.call("POST",room+"/presence",preview,200);
    var ticket=seat(guest,room,"10D",200).at("/mine/ticket");
    assertEquals(ticket,seat(guest,room,"10D",200).at("/mine/ticket"));
    assertEquals("ACCEPT_REQUIRED",seat(stranger,room,"06C",403).path("code").asText());
    assertEquals("HOST_ONLY",guest.call("POST",room+"/cancel",b("revision",1),403).path("code").asText());
    stranger.call("POST","/auth/login",login,200);
    stranger.token();
    assertEquals("DEVICE_MOVED",seat(stranger,room,"06C",409).path("code").asText());
    assertEquals("10D",guest.call("GET",room,null,200).at("/mine/seat").asText());
  }

  @Test void hostLaunchUsesActualRosterAndOneDurableClock()throws Exception{
    var a=synthetic();var bUser=synthetic();var outside=synthetic();
    String room=BASE_PATH+create(a,25,4).path("id").asText();
    var before=a.call("GET",room,null,200);
    var entry=b("invite",before.path("inviteToken"),"revision",1);
    bUser.call("POST",room+"/enter",entry,200);
    bUser.call("POST",room+"/presence",b("stage","seat","candidate","06C","layoutVersion","6.0.0"),200);
    assertEquals("06C",a.call("GET",room,null,200).at("/people/1/candidate").asText());
    var ta=seat(a,room,"06C",200).at("/mine/ticket");
    seat(bUser,room,"06C",409);
    var tb=seat(bUser,room,"10D",200).at("/mine/ticket");
    ready(a,room);
    var start=b("revision",1,"ticket",ta);
    a.call("POST",room+"/launch",start,409);
    ready(bUser,room);
    bUser.call("POST",room+"/launch",b("revision",1,"ticket",tb),403);
    var launch=a.call("POST",room+"/launch",start,200);
    assertEquals(2,launch.path("count").asInt());
    assertEquals(before.path("departure"),launch.path("scheduledMs"));
    long time=launch.path("departure").asLong();
    assertTrue(time<=System.currentTimeMillis()+8000);
    assertEquals(before.path("arrival").asLong()-before.path("departure").asLong(),launch.path("arrival").asLong()-time);
    assertEquals(time,a.call("POST",room+"/launch",start,200).path("departure").asLong());
    bUser.call("POST",room+"/standby",b("revision",1,"ticket",tb),409);
    outside.call("POST",room+"/enter",entry,409);
    Thread.sleep(Math.max(1,time-System.currentTimeMillis()+80));
    for(var user:List.of(a,bUser)){
      var trip=user.call("POST",room+"/presence",b(),200).at("/mine/journeyId");
      assertTrue(trip.isTextual());
      assertEquals(trip,user.call("POST",room+"/presence",b(),200).at("/mine/journeyId"));
      assertEquals(time,user.call("GET","/journeys/"+trip.asText(),null,200).path("startedMs").asLong());
    }
  }

  @Test void boardingGateIsPassengerOnlyAndDoesNotReticket() throws Exception {
    var a=synthetic();var friend=synthetic();var stranger=synthetic();
    String room=BASE_PATH+create(a,20,2).path("id").asText();
    String token=a.call("GET",room,null,200).path("inviteToken").asText();
    var accepted=friend.call("POST",room+"/accept",b("invite",token),200);
    var body=b("revision",1,"text","안녕 <3","clientId","one");
    stranger.call("POST",room+"/chat",body,403);
    assertFalse(stranger.call("GET",room+"?invite="+token,null,200).has("messages"));
    for(int i=0;i<2;i++)friend.call("POST",room+"/chat",body,200);
    var messages=a.call("GET",room,null,200).path("messages");
    assertEquals(2,messages.size());
    assertEquals(accepted.at("/people/1/speaker"),messages.at("/1/author"));
    assertEquals("안녕 <3",messages.at("/1/text").asText());
    var ticket=seat(friend,room,"04F",200).at("/mine/ticket");
    ready(friend,room);
    var standby=friend.call("POST",room+"/standby",b("revision",1,"ticket",ticket),200);
    assertEquals(ticket,standby.at("/mine/ticket"));
    assertFalse(standby.at("/mine/readyMs").isNumber());
    assertTrue(ready(friend,room).at("/mine/readyMs").isNumber());
    friend.call("POST",room+"/leave",b("revision",1),200);
    friend.call("POST",room+"/chat",body,403);
    a.call("POST",room+"/cancel",b("revision",1),200);
  }
  @Test void validateOnlyNewSchedules() throws Exception {
    var host=synthetic();
    var clock=host.call("GET",BASE_PATH+"clock",null,200);
    assertTrue(clock.path("serverMs").asLong()>0);
    assertEquals(366L*86_400_000,clock.path("horizonMs").asLong());
    var route=host.call("GET","/routes",null,200).get(0);
    var start=LocalDateTime.parse(future(20));
    for(var invalid:List.of(start.plusMinutes(1),start.plusSeconds(1),start.plusNanos(1000000),
                             start.minusDays(1),start.plusDays(367))){
      host.call("POST","/study-flights",b("name","검증","zone","UTC","local",invalid.toString(),
        "capacity",2,"routeId",route.get("id"),"routeVersion",route.get("routeVersion")),422);
    }
    var id=create(host,30,3).path("id").asText();
    var room=BASE_PATH+id;
    long legacy=start.plusMinutes(2).toInstant(ZoneOffset.UTC).toEpochMilli();
    db.update("UPDATE study_flight SET departure=?,arrival=? WHERE id=?",legacy,legacy+3600000,id);
    assertEquals(legacy,host.call("GET",room,null,200).path("departure").asLong());
    var list=host.call("GET","/study-flights",null,200).get(0);
    assertEquals(1,list.path("count").asInt());
    assertEquals(3,list.path("capacity").asInt());
    assertEquals(legacy,list.path("departure").asLong());
    for(var invalid:List.of(start.plusMinutes(3),start.plusSeconds(9),start.minusDays(1))){
      host.call("POST",room+"/reschedule",b("revision",1,"zone","UTC","local",invalid.toString()),422);
      assertEquals(legacy,host.call("GET",room,null,200).path("departure").asLong());
    }
    var midnight=LocalDate.now(ZoneOffset.UTC).plusDays(1).atStartOfDay();
    var changed=host.call("POST",room+"/reschedule",b("revision",1,"zone","UTC","local",midnight.toString()),200);
    assertEquals(midnight.toInstant(ZoneOffset.UTC).toEpochMilli(),changed.path("departure").asLong());
    host.call("POST",room+"/cancel",b("revision",2),200);
  }
  static JsonNode create(Person a,int minutes,int capacity)throws Exception{
    var routes=a.call("GET","/routes",null,200);
    var route=routes.get(0);
    for(var candidate:routes) if("CJU".equals(candidate.path("arrivalAirport").asText()))route=candidate;
    return a.call("POST","/study-flights",b("name","두 사람의 하늘","zone","UTC","local",future(minutes),"capacity",capacity,
        "routeId",route.get("id"),"routeVersion",route.get("routeVersion")),200);
  }
  static JsonNode seat(Person p,String room,String code,int status)throws Exception{
    return p.call("POST",room+"/seat",b("revision",1,"seat",code,"layoutVersion","6.0.0"),status);
  }
  static JsonNode ready(Person p,String room)throws Exception{
    var ticket=p.call("GET",room,null,200).path("mine").path("ticket");
    return p.call("POST",room+"/ready",b("revision",1,"ticket",ticket),200);
  }
  @Test void onlyBookedPassengersExchangePosesAndSeatsStayReserved()throws Exception{
    Person a=synthetic(),friend=synthetic(),visitor=synthetic();
    String room=BASE_PATH+create(a,15,3).path("id").asText();
    String token=a.call("GET",room,null,200).path("inviteToken").asText();
    friend.call("POST",room+"/accept",b("invite",token),200);
    seat(a,room,"08C",200);
    seat(friend,room,"09C",200);
    var walk=b("x",-.4,"z",3.645,"yaw",1.2,"motion","walk","sit",0,"seat","09C");
    var run=b("x",-.4,"z",4.765,"yaw",0,"motion","run","sit",0,"jump",.04);
    var still=b("motion","seated");
    visitor.call("POST",room+"/cabin",still,403);
    a.call("POST",room+"/cabin",b("x",2,"z",9,"yaw",0,"motion","walk","sit",0),422);
    var claim=b("motion","seated","requestAisle",true);
    for(var rider : java.util.List.of(a,friend))
      assertEquals(1,rider.call("POST",room+"/cabin",claim,200).path("aislePlace").asInt());
    Thread.sleep(500); // Elapsed wall time for the first validated metre to the aisle.
    assertEquals("09C",a.call("POST",room+"/cabin",walk,200).path("people").get(0).path("seat").asText());
    var other=friend.call("POST",room+"/cabin",run,200).path("people").get(0);
    assertEquals("08C",other.path("seat").asText());
    assertEquals("walk",other.path("motion").asText());
    assertEquals(3.645,other.path("z").asDouble());
    assertEquals("run",a.call("POST",room+"/cabin",walk,200).path("people").get(0).path("motion").asText());
    var resume=a.call("POST",room+"/cabin",b("motion","seated","resume",true),200);
    assertEquals(3.645,resume.path("resume").path("z").asDouble());
    var teleport=b("x",.4,"z",-8,"yaw",0,"motion","run","sit",0);
    assertTrue(friend.call("POST",room+"/cabin",teleport,200).path("reset").asBoolean());
    assertTrue(other.path("outfit").has("kind"));
    assertFalse(other.has("ticket"));
    seat(friend,room,"08C",409);
    ready(a,room);
    a.call("POST",room+"/cabin",walk,200);
    assertEquals("seated",friend.call("POST",room+"/cabin",still,200).path("people").get(0).path("motion").asText());
  }
  @Test void departureSeatRaceAndLateFocus()throws Exception{
    Person host=synthetic(),friend=synthetic(),late=synthetic();
    String id=create(host,18,3).path("id").asText(),room=BASE_PATH+id;
    String token=host.call("GET",room,null,200).path("inviteToken").asText();
    var visit=friend.call("GET",room+"?invite="+token,null,200);
    assertEquals(1,visit.path("count").asInt());
    assertFalse(visit.has("people"));
    for(int i=0;i<2;i++)assertEquals(2,friend.call("POST",room+"/accept",b("invite",token),200).path("count").asInt());
    var a=CompletableFuture.supplyAsync(()->race(host,room));
    var b=CompletableFuture.supplyAsync(()->race(friend,room));
    JsonNode one=a.get(),two=b.get();
    assertNotEquals(one.has("mine"),two.has("mine"));
    assertEquals("SEAT_OCCUPIED",(one.has("mine")?two:one).path("code").asText());
    seat(one.has("mine")?friend:host,room,"04F",200);
    for(Person p:new Person[]{host,friend}){
      var r=ready(p,room);
      assertEquals("SCHEDULED",r.path("phase").asText());
      assertTrue(r.path("mine").path("journeyId").isNull());
      assertTrue(p.call("GET","/me/active-state",null,200).path("focus").isNull());
    }
    // Advance only this disposable fixture's dates. No host request until
    // after the server scheduler and the other passenger have departed.
    long start=System.currentTimeMillis()-70000;
    db.update("UPDATE study_flight SET arrival=arrival-departure+?,departure=? WHERE id=?",start,start,id);
    for(int i=0;i<50 && !"FLYING".equals(db.queryForObject("SELECT phase FROM study_flight WHERE id=?",String.class,id));i++)Thread.sleep(150);
    assertEquals("FLYING",db.queryForObject("SELECT phase FROM study_flight WHERE id=?",String.class,id));
    var first=friend.call("POST",room+"/presence",b(),200).path("mine").path("journeyId");
    assertTrue(first.isTextual());
    assertEquals(first,friend.call("POST",room+"/presence",b(),200).path("mine").path("journeyId"));
    assertEquals(1,db.queryForObject("SELECT COUNT(journey_id) FROM study_passenger WHERE flight_id=?",Integer.class,id));
    host.call("POST",room+"/presence",b(),200);
    late.call("POST",room+"/accept",b("invite",token),200);
    seat(late,room,"05A",200);
    ready(late,room);
    var state=late.call("GET","/me/active-state",null,200);
    assertEquals(start,state.path("journey").path("startedMs").asLong());
    assertTrue(state.path("focus").path("startedMs").asLong()>start+60000);
    var trip=late.call("GET","/journeys/"+state.path("journey").path("id").asText(),null,200);
    assertEquals(visit.path("route"),trip.path("routeSnapshot"));
    assertEquals(id,trip.path("partyId").asText());
    var f=state.path("focus");
    late.call("POST","/focus-sessions/"+f.path("id").asText()+"/pause",b("expectedVersion",f.get("version")),200);
    assertEquals("FOCUS",friend.call("GET","/me/active-state",null,200).path("focus").path("state").asText());
    assertEquals("PAUSED",late.call("GET","/me/active-state",null,200).path("focus").path("state").asText());
    assertEquals(3,db.queryForObject("SELECT COUNT(DISTINCT journey_id) FROM study_passenger WHERE flight_id=?",Integer.class,id));
    db.update("UPDATE study_flight SET arrival=? WHERE id=?",System.currentTimeMillis()-1,id);
    db.update("UPDATE journey SET end_ms=? WHERE id IN (SELECT journey_id FROM study_passenger WHERE flight_id=?)",System.currentTimeMillis()-1,id);
    assertTrue(late.call("GET",room,null,200).has("focusedSeconds"));
  }

  @Test void concurrentExitAndArrivalHaveOneTerminalResult() throws Exception {
    Person a=synthetic(),other=synthetic();
    String id=create(a,15,3).path("id").asText(),room=BASE_PATH+id;
    String token=a.call("GET",room,null,200).path("inviteToken").asText();
    other.call("POST",room+"/accept",b("invite",token),200);
    seat(a,room,"04A",200);seat(other,room,"04F",200);
    ready(a,room);ready(other,room);
    db.update("UPDATE study_flight SET departure=? WHERE id=?",System.currentTimeMillis()-45000,id);
    String first=a.call("POST",room+"/presence",b(),200).at("/mine/journeyId").asText();
    String second=other.call("POST",room+"/presence",b(),200).at("/mine/journeyId").asText();
    String path="/journeys/"+first+"/exit";
    var one=CompletableFuture.supplyAsync(()->{
      try{return a.call("POST",path,b(),200);}catch(Exception e){throw new CompletionException(e);}
    });
    var two=a.call("POST",path,b(),200);
    assertEquals("LEFT",two.path("state").asText());
    assertEquals(one.get().get("leftMs"),two.get("leftMs"));
    assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM journey_exit WHERE journey_id=?",Integer.class,first));
    assertTrue(other.call("GET",room,null,200).path("host").asBoolean());
    assertEquals("FOCUS",other.call("GET","/me/active-state",null,200).at("/focus/state").asText());
    a.call("POST",room+"/accept",b("invite",token),409);
    db.update("UPDATE journey SET end_ms=? WHERE id=?",System.currentTimeMillis(),second);
    assertEquals("ARRIVED",other.call("POST","/journeys/"+second+"/exit",b(),200).path("state").asText());
    assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM journey_exit WHERE journey_id=?",Integer.class,second));
  }

  static JsonNode race(Person p,String room){
    try{return seat(p,room,"04A",0);}catch(Exception e){throw new CompletionException(e);}
  }

  @Test void scheduleRevisionAndStudyConflict()throws Exception{
    Person a=synthetic(),b=synthetic(),c=synthetic();
    String id=create(a,4,2).path("id").asText(),room=BASE_PATH+id;
    var f=b.call("POST","/focus-sessions",b("timezone","UTC","targetMinutes",25),200);
    String token=a.call("GET",room,null,200).path("inviteToken").asText();
    b.call("POST",room+"/accept",b("invite",token),200);
    assertEquals(f.path("id"),b.call("GET","/me/active-state",null,200).path("focus").path("id"));
    c.call("POST",room+"/accept",b("invite",token),409);
    var ticket=seat(b,room,"04A",200).path("mine").path("ticket");
    b.call("POST",room+"/ready",b("revision",1,"ticket",ticket),409);
    for(int i=0;i<45 && a.call("GET","/study-alarms",null,200).path("alarms").isEmpty();i++)Thread.sleep(150);
    assertEquals(1,a.call("GET","/study-alarms",null,200).path("alarms").size());
    b.call("POST",room+"/reschedule",b("revision",1,"zone","UTC","local",future(30)),403);
    a.call("POST",room+"/reschedule",b("revision",1,"zone","UTC","local",future(30)),200);
    assertTrue(a.call("GET","/study-alarms",null,200).path("alarms").isEmpty());
    assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM study_alarm WHERE flight_id=? AND revision=1 AND status='VOID'",Integer.class,id));
    b.call("POST",room+"/ready",b("revision",1,"ticket",ticket),409);
    b.call("POST",room+"/leave",b("revision",2),200);
    a.call("POST",room+"/cancel",b("revision",2),200);
    assertEquals("ROOM_CANCELLED",c.call("POST",room+"/accept",b("invite",token),410).path("code").asText());
    assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM study_alarm WHERE flight_id=? AND status<>'VOID'",Integer.class,id));
  }
  @Test void returningPassengerNeverConsumesAnotherPlace()throws Exception{
    var a=synthetic();var b=synthetic();var c=synthetic();var d=synthetic();var e=synthetic();
    String room=BASE_PATH+create(a,30,4).path("id").asText();
    var token=a.call("GET",room,null,200).path("inviteToken");
    var join=b("invite",token,"revision",1);
    for(int i=0;i<3;i++){
      var state=b.call("POST",room+"/enter",join,200).path("room");
      assertEquals(2,state.path("count").asInt());
      assertEquals("MEMBER",state.path("admission").asText());
      assertEquals(2,b.call("POST",room+"/accept",join,200).path("count").asInt());
    }
    assertEquals(3,c.call("POST",room+"/enter",join,200).path("room").path("count").asInt());
    d.call("POST",room+"/enter",join,200);
    assertEquals("FULL",e.call("GET",room+"?invite="+token.asText(),null,200).path("admission").asText());
    assertEquals("ROOM_FULL",e.call("POST",room+"/enter",join,409).path("code").asText());
    a.call("POST",room+"/rotate",join,200);
    assertTrue(b.call("POST",room+"/enter",join,200).path("rejoined").asBoolean());
    assertEquals(4,b.call("GET",room+"?invite="+token.asText(),null,200).path("count").asInt());
    c.call("POST",room+"/leave",b("revision",1),200);
    var fresh=a.call("GET",room,null,200);
    assertEquals(3,fresh.path("count").asInt());
    e.call("POST",room+"/enter",b("invite",fresh.path("inviteToken"),"revision",1),200);
    assertEquals(4,b.call("GET",room,null,200).path("people").size());
    a.call("POST",room+"/cancel",b("revision",1),200);
  }

  @Test void privatePreviewRotationAndCapacityRace()throws Exception{
    Person a=synthetic(),b=synthetic(),c=synthetic();
    var route=a.call("GET","/routes",null,200).get(0);
    var request=b("name","A & <B>","zone","UTC","local",future(30),"capacity",2,
        "routeId",route.get("id"),"routeVersion",route.get("routeVersion"));
    var id=a.keyed("POST","/study-flights",request,200,"one-room");
    assertEquals(id,a.keyed("POST","/study-flights",request,200,"one-room"));
    String room=BASE_PATH+id.path("id").asText();
    var original=a.call("GET",room,null,200);
    String old=original.path("inviteToken").asText();
    assertTrue(old.matches("[a-f0-9]{64}"));
    b.call("GET",room,null,410);
    b.call("POST",room+"/accept",b(),410);
    var preview=b.call("GET",room+"?invite="+old,null,200);
    assertFalse(preview.has("inviteToken")||preview.has("people")||preview.has("hostId"));
    assertEquals(1,preview.path("count").asInt());
    var http=java.net.http.HttpClient.newHttpClient();
    var link=java.net.http.HttpRequest.newBuilder(java.net.URI.create(BASE+"/api/v1/study-invites/"+old)).build();
    var html=http.send(link,java.net.http.HttpResponse.BodyHandlers.ofString());
    assertEquals(200,html.statusCode());
    assertTrue(html.body().contains("og:image") && html.body().contains("A &amp; &lt;B&gt;"));
    assertFalse(html.body().contains(a.email)||html.body().contains(a.user));
    var art=java.net.http.HttpRequest.newBuilder(java.net.URI.create(BASE+original.path("inviteImage").asText())).build();
    var png=http.send(art,java.net.http.HttpResponse.BodyHandlers.ofByteArray());
    assertEquals(200,png.statusCode());
    assertEquals(1200,javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(png.body())).getWidth());
    String fresh=a.call("POST",room+"/rotate",b("revision",1,"invite",old),200).path("inviteToken").asText();
    assertNotEquals(old,fresh);
    assertEquals(410,http.send(link,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
    b.call("POST",room+"/accept",b("invite",old),410);
    var left=CompletableFuture.supplyAsync(()->accept(b,room,fresh));
    var right=CompletableFuture.supplyAsync(()->accept(c,room,fresh));
    var winner=left.get().has("mine")?b:c;
    assertEquals("ROOM_FULL",(winner==b?right:left).get().path("code").asText());
    winner.call("POST",room+"/rotate",b("revision",1,"invite",fresh),403);
    assertEquals(2,a.call("GET",room,null,200).path("count").asInt());
    assertTrue(winner.call("GET","/me/active-state",null,200).path("focus").isNull());
    a.call("POST",room+"/cancel",b("revision",1),200);
  }
  static JsonNode accept(Person p,String room,String token) {
    try{return p.call("POST",room+"/accept",b("invite",token,"revision",1),0);}
    catch(Exception ex){throw new CompletionException(ex);}
  }
}
