package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.*;
import static org.junit.jupiter.api.Assertions.*;

import java.time.Instant;
import java.time.ZoneId;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

@EnabledIfEnvironmentVariable(named="ZKM_V5_LIVE_TEST", matches="true")
class PassportTest {
  JdbcTemplate db;
  @BeforeEach void isolated() {
    assertEquals("13388",System.getenv("ZKM_V5_DB_PORT"));
    assertEquals("18389",System.getenv("ZKM_V5_SERVER_PORT"));
    db = new JdbcTemplate(new DriverManagerDataSource(
        IsolatedDatabase.url(), "zkm_v5_app", IsolatedDatabase.password()));
  }

  @Test void oldSessionDoesNotNeedSupplementOrCurrentAvatar() throws Exception {
    var owner = new Person();
    var other = new Person();
    var id = UUID.randomUUID().toString();
    long start = Instant.parse("2026-01-01T23:30:00Z").toEpochMilli();
    db.update("""
        INSERT INTO focus_session(id,user_id,state,zone,started_ms,ended_ms,target_minutes)
        VALUES(?,?,'ENDED','Asia/Seoul',?,?,25)
        """, id,owner.user,start,start+500000);
    for (long offset : new long[]{0,400000})
      db.update("INSERT INTO focus_interval VALUES(?,?,?,?)",
          UUID.randomUUID().toString(),id,start+offset,start+offset+72500);
    String url="/me/passport/"+id+"/memo";
    var page=owner.call("GET","/me/passport",null,200);
    assertEquals(145,page.path("focusedSeconds").asInt());
    assertEquals("2026-01-02",page.path("date").asText());
    assertFalse(page.hasNonNull("outfit"));
    other.call("GET","/me/passport?id="+id,null,404);
    other.call("PUT",url,b("memo","다른 사용자"),404);
    owner.call("PUT",url,b("memo","공부\n기록"),422);
    owner.call("PUT",url,b("memo","가".repeat(101)),422);
    var text = "한글".repeat(49)+"🧭✈";
    owner.call("PUT",url,b("memo",text),200);
    assertEquals(text,owner.call("GET","/me/passport",null,200).path("memo").asText());
    owner.call("PUT",url,b("memo",""),200);
    assertFalse(owner.call("GET","/me/passport",null,200).hasNonNull("memo"));
    assertEquals(145,owner.call("GET","/me/focus-records",null,200).get(0).path("focusedSeconds").asInt());
  }

  @Test void arrivalLeavesTimerRunningAndReplayDoesNotDuplicate() throws Exception {
    var p = new Person();
    var route=p.call("GET","/routes",null,200).get(0);
    var draft=p.call("POST","/trip-drafts",
        b("routeId",route.path("id"),"routeVersion",route.path("routeVersion")),200);
    String d="/trip-drafts/"+draft.path("id").asText();
    var seat=p.call("PUT",d+"/seat",b("expectedVersion",draft.path("version"),
        "confirmedSeatId","12F","layoutVersion","1.0.0"),200);
    var ticket=p.call("POST",d+"/ticket",b("expectedVersion",seat.path("version")),200);
    var trip=p.call("POST",d+"/board-and-start",b("expectedVersion",ticket.path("version"),
        "ticketId",ticket.path("ticketId"),"timezone","Asia/Seoul","targetMinutes",25),200);
    var id=trip.path("focusId").asText();
    // Advance only this fixture's arrival deadline. Let the actual API handle arrival and focus.
    db.update("UPDATE journey SET end_ms=start_ms+1 WHERE id=? AND user_id=?",trip.path("id").asText(),p.user);
    var arrived=p.call("GET","/journeys/"+trip.path("id").asText(),null,200);
    assertEquals("ARRIVED",arrived.path("state").asText());
    assertEquals(0,p.call("GET","/me/passport",null,200).path("total").asInt());
    p.call("PUT","/me/passport/"+id+"/memo",b("memo","아직"),404);
    String key=UUID.randomUUID().toString(), end="/focus-sessions/"+id+"/end";
    var payload=b("expectedVersion",1);
    var saved=p.keyed("POST",end,payload,200,key);
    assertEquals(saved,p.keyed("POST",end,payload,200,key));
    var page=p.call("GET","/me/passport",null,200);
    assertEquals(1,page.path("total").asInt());
    assertEquals(id,page.path("id").asText());
    assertEquals(route.path("arrivalAirport"),page.path("airport"));
    assertEquals("12F", page.path("seat").asText());
    assertEquals(saved.path("focusedSeconds").asLong(),page.path("focusedSeconds").asLong());
    assertEquals(Instant.parse(saved.path("startedAt").asText()).atZone(ZoneId.of("Asia/Seoul"))
        .toLocalDate().toString(),page.path("date").asText());
  }
}
