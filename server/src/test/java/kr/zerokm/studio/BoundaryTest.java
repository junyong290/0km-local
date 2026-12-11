package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.b;
import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * Only this test modifies timestamps, scoped to the new QA account and session IDs it just created.
 */
@EnabledIfEnvironmentVariable(named = "ZKM_V5_LIVE_TEST", matches = "true")
class BoundaryTest {
  final JdbcTemplate db =
      new JdbcTemplate(
          new DriverManagerDataSource(
              IsolatedDatabase.url(), "zkm_v5_app", IsolatedDatabase.password()));

  @Test
  void midnightPauseAnd24HourCeiling() throws Exception {
    var person = new LiveFlowTest.Person();
    var focus =
        person.call(
            "POST", "/focus-sessions", b("timezone", "Asia/Seoul", "targetMinutes", 1), 200);
    String id = focus.path("id").asText();
    long midnight =
        LocalDate.now(ZoneId.of("Asia/Seoul"))
            .atStartOfDay(ZoneId.of("Asia/Seoul"))
            .toInstant()
            .toEpochMilli();
    long first = midnight - 120000;
    assertEquals(
        1,
        db.update(
            "UPDATE focus_session SET started_ms=? WHERE id=? AND user_id=?",
            first,
            id,
            person.user));
    assertEquals(
        1,
        db.update(
            "UPDATE focus_interval SET start_ms=?,end_ms=? WHERE session_id=?",
            first,
            midnight + 60000,
            id));
    assertEquals(
        1,
        db.update(
            "UPDATE focus_session SET state='PAUSED' WHERE id=? AND user_id=?", id, person.user));
    var record = person.call("GET", "/me/focus-records", null, 200);
    assertEquals(2, record.size());
    assertEquals(120, record.get(0).path("focusedSeconds").asInt());
    assertEquals(60, record.get(1).path("focusedSeconds").asInt());
    var paused = person.call("GET", "/focus-sessions/" + id, null, 200);
    assertEquals("PAUSED", paused.path("state").asText());
    assertEquals(180, paused.path("focusedSeconds").asLong());
    person.call(
        "POST",
        "/focus-sessions/" + id + "/resume",
        b("expectedVersion", paused.path("version")),
        200);
    var inherited = person.call("GET", "/me/active-state", null, 200);
    assertEquals("FOCUS", inherited.path("focus").path("state").asText());
    assertTrue(inherited.path("focus").path("focusedSeconds").asLong() >= 180);
    long capStart = System.currentTimeMillis() - 86_400_000L - 10000;
    assertEquals(
        1,
        db.update(
            "UPDATE focus_session SET started_ms=? WHERE id=? AND user_id=?",
            capStart,
            id,
            person.user));
    assertEquals(
        1,
        db.update(
            "UPDATE focus_interval SET start_ms=?,end_ms=? WHERE session_id=? AND end_ms IS NOT"
                + " NULL",
            capStart,
            capStart + 180000,
            id));
    assertEquals(
        1,
        db.update(
            "UPDATE focus_interval SET start_ms=? WHERE session_id=? AND end_ms IS NULL",
            capStart + 86_310_000L,
            id));
    var ended = person.call("GET", "/focus-sessions/" + id, null, 200);
    assertEquals("ENDED", ended.path("state").asText());
    assertEquals("MAX_SESSION_AGE", ended.path("endReason").asText());
    assertEquals(capStart + 86_400_000L, ended.path("endedMs").asLong());
    assertEquals(270, ended.path("focusedSeconds").asLong());
    assertTrue(person.call("GET", "/me/active-state", null, 200).path("focus").isNull());
    var result =
        b(
            "sessionId",
            id,
            "localZone",
            "Asia/Seoul",
            "fixture",
            "Only QA DB interval timestamps changed",
            "splitRecords",
            record,
            "goalSeconds",
            60,
            "focusedSecondsAfterGoal",
            paused.path("focusedSeconds"),
            "elapsedStartToCapMs",
            ended.path("endedMs").asLong() - capStart,
            "focusedSecondsAtCap",
            ended.path("focusedSeconds"),
            "endReason",
            ended.path("endReason"),
            "terminalState",
            ended.path("state"));
    Files.writeString(
        LiveFlowTest.evidencePath("focus-boundaries.json"),
        LiveFlowTest.json.writerWithDefaultPrettyPrinter().writeValueAsString(result));
  }

  @Test
  void goalAndPausedLedger() throws Exception {
    var p = new LiveFlowTest.Person();
    var plan = p.call("POST", "/me/plans", b("title", "actual ledger", "goalMinutes", 25), 200);
    var session =
        p.call(
            "POST",
            "/focus-sessions",
            b("timezone", "Asia/Seoul", "targetMinutes", 25, "planId", plan.path("id")),
            200);
    String id = session.path("id").asText(), url = "/focus-sessions/" + id;
    long reachedStart = System.currentTimeMillis() - 43 * 60000L;
    db.update(
        "UPDATE focus_session SET started_ms=? WHERE id=? AND user_id=?", reachedStart, id, p.user);
    db.update("UPDATE focus_interval SET start_ms=? WHERE session_id=?", reachedStart, id);
    var exceeded = p.call("GET", url, null, 200);
    assertEquals("FOCUS", exceeded.path("state").asText());
    assertEquals(43, exceeded.path("focusedSeconds").asLong() / 60);
    assertEquals(
        Instant.ofEpochMilli(reachedStart + 25 * 60000L).toString(),
        exceeded.path("goalReachedAt").asText());
    assertEquals(
        exceeded.path("goalReachedAt"),
        p.call("GET", "/me/active-state", null, 200).path("focus").path("goalReachedAt"));
    assertEquals(
        43,
        p.call("GET", "/me/plans/" + plan.path("id").asText(), null, 200)
                .path("focusedSeconds")
                .asLong()
            / 60);
    p.call("POST", url + "/end", b("expectedVersion", 1), 200);
    var second =
        p.call("POST", "/focus-sessions", b("timezone", "Asia/Seoul", "targetMinutes", 80), 200);
    String next = second.path("id").asText(), base = "/focus-sessions/" + next;
    long now = System.currentTimeMillis();
    db.update(
        "UPDATE focus_session SET started_ms=? WHERE id=? AND user_id=?",
        now - 45 * 60000L,
        next,
        p.user);
    db.update("UPDATE focus_interval SET start_ms=? WHERE session_id=?", now - 20 * 60000L, next);
    String key = UUID.randomUUID().toString();
    var pause = p.keyed("POST", base + "/pause", b("expectedVersion", 1), 200, key);
    assertEquals(pause, p.keyed("POST", base + "/pause", b("expectedVersion", 1), 200, key));
    db.update(
        "UPDATE focus_interval SET start_ms=?,end_ms=? WHERE session_id=?",
        now - 45 * 60000L,
        now - 25 * 60000L,
        next);
    key = UUID.randomUUID().toString();
    var resume = p.keyed("POST", base + "/resume", b("expectedVersion", 2), 200, key);
    assertEquals(resume, p.keyed("POST", base + "/resume", b("expectedVersion", 2), 200, key));
    db.update(
        "UPDATE focus_interval SET start_ms=? WHERE session_id=? AND end_ms IS NULL",
        System.currentTimeMillis() - 15 * 60000L,
        next);
    key = UUID.randomUUID().toString();
    var end = p.keyed("POST", base + "/end", b("expectedVersion", 3), 200, key);
    assertEquals(end, p.keyed("POST", base + "/end", b("expectedVersion", 3), 200, key));
    assertEquals(35, end.path("focusedSeconds").asLong() / 60);
    assertEquals("USER_ENDED", end.path("endReason").asText());
    assertEquals(
        2,
        db.queryForObject(
            "SELECT COUNT(*) FROM focus_interval WHERE session_id=? AND end_ms IS NOT NULL",
            Integer.class,
            next));
    Files.writeString(
        LiveFlowTest.evidencePath("focus-goal-pause.json"),
        LiveFlowTest.json
            .writerWithDefaultPrettyPrinter()
            .writeValueAsString(
                b(
                    "targetMinutes",
                    25,
                    "goalReachedAt",
                    exceeded.path("goalReachedAt"),
                    "repeatedGoalTimestampStable",
                    true,
                    "stateAfter43Minutes",
                    exceeded.path("state"),
                    "plannedFocusSeconds",
                    exceeded.path("focusedSeconds"),
                    "secondLedger",
                    List.of("20m FOCUS", "10m PAUSED", "15m FOCUS"),
                    "aggregateSeconds",
                    end.path("focusedSeconds"),
                    "duplicateCommandsReplayed",
                    true,
                    "closedIntervals",
                    2)));
  }

  @Test
  void daylightSavingBoundary() throws Exception {
    var p = new LiveFlowTest.Person();
    var f =
        p.call(
            "POST",
            "/focus-sessions",
            b("timezone", "America/New_York", "targetMinutes", 120),
            200);
    String id = f.path("id").asText();
    long before = Instant.parse("2026-11-01T03:30:00Z").toEpochMilli(),
        after = Instant.parse("2026-11-01T07:30:00Z").toEpochMilli();
    db.update(
        "UPDATE focus_session SET started_ms=?,ended_ms=?,state='ENDED' WHERE id=? AND user_id=?",
        before,
        after,
        id,
        p.user);
    db.update(
        "UPDATE focus_interval SET start_ms=?,end_ms=? WHERE session_id=?", before, after, id);
    var records = p.call("GET", "/me/focus-records", null, 200);
    assertEquals(records, p.call("GET", "/me/focus-records?timezone=Europe/Paris", null, 200));
    assertEquals("2026-10-31", records.get(0).path("date").asText());
    assertEquals(1800, records.get(0).path("focusedSeconds").asInt());
    assertEquals("2026-11-01", records.get(1).path("date").asText());
    assertEquals(12600, records.get(1).path("focusedSeconds").asInt());
    Files.writeString(
        LiveFlowTest.evidencePath("focus-dst.json"),
        LiveFlowTest.json
            .writerWithDefaultPrettyPrinter()
            .writeValueAsString(
                b(
                    "zone",
                    "America/New_York",
                    "startUtc",
                    Instant.ofEpochMilli(before).toString(),
                    "endUtc",
                    Instant.ofEpochMilli(after).toString(),
                    "records",
                    records,
                    "clientZoneOverrideIgnored",
                    true)));
  }

  @Test
  void scopeFiltersAndProvenance() throws Exception {
    var p = new LiveFlowTest.Person();
    var paris = p.call("GET", "/landmarks?citySlug=paris", null, 200);
    assertEquals(2, paris.size());
    String anchor = paris.get(0).path("id").asText();
    var both = p.call("GET", "/spaces?citySlug=paris&landmarkId=" + anchor, null, 200);
    assertEquals(1, both.size());
    assertEquals(anchor, both.get(0).path("primaryLandmarkId").asText());
    assertEquals(0, p.call("GET", "/spaces?citySlug=seoul&landmarkId=" + anchor, null, 200).size());
    assertEquals(
        "UNKNOWN_CITY",
        p.call("GET", "/spaces?citySlug=unregistered", null, 422).path("code").asText());
    var source = p.call("GET", "/landmarks/" + anchor + "/provenance", null, 200);
    assertFalse(source.has("rawObjectUri"));
    assertFalse(source.has("rowNumber"));
    assertTrue(source.has("sourceRecordId"));
    var ids = p.call("GET", "/landmarks", null, 200);
    assertEquals(6, ids.size());
    Files.writeString(
        LiveFlowTest.evidencePath("catalog-queries.json"),
        LiveFlowTest.json
            .writerWithDefaultPrettyPrinter()
            .writeValueAsString(
                b(
                    "landmarkCount",
                    ids.size(),
                    "parisLandmarks",
                    paris,
                    "intersection",
                    both,
                    "otherCityCount",
                    0,
                    "unknownCityStatus",
                    422,
                    "provenance",
                    source)));
  }
}
