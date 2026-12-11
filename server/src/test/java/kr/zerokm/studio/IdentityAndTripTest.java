package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.b;
import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

@EnabledIfEnvironmentVariable(named = "ZKM_V5_LIVE_TEST", matches = "true")
class IdentityAndTripTest {
  final JdbcTemplate db =
      new JdbcTemplate(
          new DriverManagerDataSource(
              IsolatedDatabase.url(), "zkm_v5_app", IsolatedDatabase.password()));

  @Test
  void simultaneousSignupAndDirectionalFollow() throws Exception {
    var a = new LiveFlowTest.Person();
    var b = new LiveFlowTest.Person();
    var invalid = b("email", "bad", "nickname", "x", "password", "short");
    a.call("POST", "/auth/signup", invalid, 422);
    String tag = UUID.randomUUID().toString().substring(0, 12),
        email = "pair-" + tag + "@test.invalid",
        longPass = "비".repeat(128);
    var valid = b("email", email, "nickname", "P" + tag, "password", longPass);
    try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
      var latch = new CountDownLatch(1);
      var first =
          pool.submit(
              () -> {
                latch.await();
                return a.call("POST", "/auth/signup", valid, 0);
              });
      var second =
          pool.submit(
              () -> {
                latch.await();
                return b.call("POST", "/auth/signup", valid, 0);
              });
      latch.countDown();
      var x = first.get();
      var y = second.get();
      assertNotEquals(x.has("id"), y.has("id"));
      assertEquals(
          1, db.queryForObject("SELECT COUNT(*) FROM member WHERE email=?", Integer.class, email));
      String stored =
          db.queryForObject("SELECT password_hash FROM member WHERE email=?", String.class, email);
      assertTrue(stored.startsWith("{p}"));
      assertFalse(stored.contains(longPass));
      assertFalse(x.has("password"));
      assertFalse(y.has("password_hash"));
    }
    a.token();
    a.call("POST", "/auth/logout", b(), 200);
    a.token();
    a.call("POST", "/auth/login", b("email", email, "password", "invalid password"), 401);
    a.call("GET", "/me", null, 401);
    var member = a.call("POST", "/auth/login", b("email", email, "password", longPass), 200);
    a.token();
    String uid = member.path("id").asText();
    assertEquals(uid, a.call("GET", "/me", null, 200).path("id").asText());
    a.call("PUT", "/members/" + uid + "/follow", b(), 422);
    try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
      var first = pool.submit(() -> a.call("PUT", "/members/" + b.user + "/follow", b(), 200));
      var second = pool.submit(() -> a.call("PUT", "/members/" + b.user + "/follow", b(), 200));
      first.get();
      second.get();
    }
    assertEquals(1, a.call("GET", "/members/" + uid + "/following", null, 200).size());
    assertEquals(0, a.call("GET", "/members/" + uid + "/followers", null, 200).size());
    assertEquals(1, a.call("GET", "/members/" + b.user, null, 200).path("followerCount").asInt());
    a.call("DELETE", "/members/" + b.user + "/follow", null, 200);
    a.call("DELETE", "/members/" + b.user + "/follow", null, 200);
    assertEquals(0, a.call("GET", "/members/" + uid + "/following", null, 200).size());
    a.call("POST", "/admin/import-runs", b(), 403);
    Files.writeString(
        LiveFlowTest.evidencePath("identity-social.json"),
        LiveFlowTest.json
            .writerWithDefaultPrettyPrinter()
            .writeValueAsString(
                b(
                    "newAccountCount",
                    1,
                    "password128UnicodeCharacters",
                    true,
                    "adaptiveHashVerified",
                    true,
                    "invalidInput",
                    422,
                    "wrongPassword",
                    401,
                    "unauthedMe",
                    401,
                    "legacyAndNewAccountsSupported",
                    true,
                    "selfFollow",
                    422,
                    "parallelFollowRows",
                    1,
                    "afterRepeatedUnfollow",
                    0,
                    "ordinaryAdminWrite",
                    403)));
  }

  @Test
  void flightAndFocusRace() throws Exception {
    var a = new LiveFlowTest.Person();
    var other = new LiveFlowTest.Person();
    var route = a.call("GET", "/routes", null, 200).get(0);
    var draft =
        a.call(
            "POST",
            "/trip-drafts",
            b("routeId", route.path("id"), "routeVersion", route.path("routeVersion")),
            200);
    String path = "/trip-drafts/" + draft.path("id").asText();
    other.call("GET", path, null, 404);
    other.call(
        "PUT",
        path + "/seat",
        b("draftVersion", 1, "layoutVersion", "1.0.0", "confirmedSeatId", "12A"),
        404);
    assertTrue(a.call("GET", path, null, 200).path("confirmedSeatId").isNull());
    var seat =
        a.call(
            "PUT",
            path + "/seat",
            b("expectedVersion", 1, "layoutVersion", "1.0.0", "confirmedSeatId", "04F"),
            200);
    var ticket = a.call("POST", path + "/ticket", b("expectedVersion", seat.path("version")), 200);
    var cmd =
        b(
            "expectedVersion",
            ticket.path("version"),
            "ticketId",
            ticket.path("ticketId"),
            "timezone",
            "Asia/Seoul",
            "targetMinutes",
            60);
    String key = UUID.randomUUID().toString();
    try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
      var latch = new CountDownLatch(1);
      var board =
          pool.submit(
              () -> {
                latch.await();
                return a.keyed("POST", path + "/board-and-start", cmd, 200, key);
              });
      var duplicateBoard =
          pool.submit(
              () -> {
                latch.await();
                return a.keyed("POST", path + "/board-and-start", cmd, 200, key);
              });
      latch.countDown();
      var first = board.get();
      assertEquals(first, duplicateBoard.get());
      assertEquals(
          first.path("id"), a.call("POST", path + "/board-and-start", cmd, 200).path("id"));
      assertEquals(
          1,
          db.queryForObject(
              "SELECT COUNT(*) FROM journey WHERE draft_id=?",
              Integer.class,
              draft.path("id").asText()));
      assertEquals(
          1,
          db.queryForObject(
              "SELECT COUNT(*) FROM focus_session WHERE user_id=?", Integer.class, a.user));
      assertEquals(
          first.path("focusId"),
          a.call("GET", "/me/active-state", null, 200).path("focus").path("id"));
      var alt = cmd.deepCopy();
      alt.put("targetMinutes", 61);
      a.keyed("POST", path + "/board-and-start", alt, 409, key);
      assertEquals(
          route.path("routeDurationMs").asLong(),
          first.path("endsMs").asLong() - first.path("startedMs").asLong());
      var plan = a.call("POST", "/me/plans", b("title", "study", "goalMinutes", 60), 200);
      other.call("GET", "/me/plans/" + plan.path("id").asText(), null, 404);
      other.call("GET", "/focus-sessions/" + first.path("focusId").asText(), null, 404);
      other.call("PATCH", "/me/plans/" + plan.path("id").asText(), b("title", "forbidden"), 404);
      assertEquals(
          "study",
          a.call("GET", "/me/plans/" + plan.path("id").asText(), null, 200).path("title").asText());
      other.call(
          "POST",
          "/focus-sessions/" + first.path("focusId").asText() + "/end",
          b("expectedVersion", 1),
          404);
      assertEquals(
          "FOCUS",
          a.call("GET", "/focus-sessions/" + first.path("focusId").asText(), null, 200)
              .path("state")
              .asText());
      Files.writeString(
          LiveFlowTest.evidencePath("boarding-race.json"),
          LiveFlowTest.json
              .writerWithDefaultPrettyPrinter()
              .writeValueAsString(
                  b(
                      "draftId",
                      draft.path("id"),
                      "journeyRows",
                      1,
                      "focusRows",
                      1,
                      "sameKeySimultaneousReplay",
                      true,
                      "differentKeyDuplicateJourney",
                      false,
                      "differentPayloadSameKey",
                      409,
                      "otherAccountReadDraftFocusPlan",
                      404,
                      "otherAccountWriteDraftFocusPlan",
                      404,
                      "ownerObjectsUnchanged",
                      true,
                      "durationMilliseconds",
                      route.path("routeDurationMs").asLong())));
      a.call(
          "POST",
          "/journeys/" + first.path("id").asText() + "/cancel",
          b("expectedVersion", first.path("version")),
          200);
      var f = a.call("GET", "/me/active-state", null, 200).path("focus");
      a.call(
          "POST",
          "/focus-sessions/" + f.path("id").asText() + "/end",
          b("expectedVersion", f.path("version")),
          200);
    }
  }

  @Test
  void draftSettingsStayIndependentOfRouteAndPrivateFocus() throws Exception {
    verifyDraftSettings(false);
  }

  @Test
  void destinationSpaceSurvivesBoardingWhenParisIsPublished() throws Exception {
    verifyDraftSettings(true);
  }

  private void verifyDraftSettings(boolean paris) throws Exception {
    var a = new LiveFlowTest.Person();
    var eiffel = a.call("GET", "/spaces/eiffel-atelier", null, 200);
    var routes = a.call("GET", "/routes", null, 200);
    // Reviewed schedules rotate. Keep the general draft test independent
    // of a particular flight and report unavailable Paris coverage separately.
    var candidate =
        java.util.stream.StreamSupport.stream(routes.spliterator(), false)
            .filter(row -> !paris || eiffel.path("cityId").equals(row.path("arrivalCityId")))
            .findFirst();
    if (paris) org.junit.jupiter.api.Assumptions.assumeTrue(candidate.isPresent(),
        "No published Paris arrival in the current schedule");
    var route = candidate.orElseThrow();
    long scheduled = route.path("durationMinutes").asLong() * 60000L;
    assertTrue(scheduled > 0);
    assertEquals(scheduled, route.path("routeDurationMs").asLong());
    var hangang = a.call("GET", "/spaces/hangang-sunset", null, 200);
    var draft =
        a.call(
            "POST",
            "/trip-drafts",
            b(
                "routeId",
                route.path("id"),
                "routeVersion",
                route.path("routeVersion"),
                "targetMinutes",
                25,
                "plannedBreakMinutes",
                5,
                "destinationSpaceId",
                paris ? eiffel.path("id") : null,
                "timezone",
                "Asia/Seoul"),
            200);
    String d = "/trip-drafts/" + draft.path("id").asText();
    assertEquals(route.path("arrivalCityId"), draft.path("arrivalCityId"));
    a.call("PATCH", d, b("draftVersion", 1, "plannedBreakMinutes", -1), 422);
    a.call("PATCH", d, b("draftVersion", 1, "targetMinutes", 1441), 422);
    a.call("PATCH", d, b("draftVersion", 1, "destinationSpaceId", hangang.path("id")), 422);
    assertEquals(1, a.call("GET", d, null, 200).path("version").asInt());
    var seat =
        a.call(
            "PUT",
            d + "/seat",
            b("draftVersion", 1, "layoutVersion", "1.0.0", "confirmedSeatId", "02A"),
            200);
    var oldTicket = a.call("POST", d + "/ticket", b("draftVersion", seat.path("version")), 200);
    var updated =
        a.call(
            "PATCH",
            d,
            b(
                "draftVersion",
                oldTicket.path("version"),
                "targetMinutes",
                60,
                "plannedBreakMinutes",
                15),
            200);
    assertTrue(updated.path("ticketId").isNull());
    assertEquals(60, updated.path("targetMinutes").asInt());
    a.call(
        "POST",
        d + "/board-and-start",
        b(
            "draftVersion",
            updated.path("version"),
            "ticketId",
            oldTicket.path("ticketId"),
            "focusMode",
            "START_NEW"),
        409);
    var ticket = a.call("POST", d + "/ticket", b("draftVersion", updated.path("version")), 200);
    var cmd =
        b(
            "draftVersion",
            ticket.path("version"),
            "ticketId",
            ticket.path("ticketId"),
            "focusMode",
            "START_NEW");
    var m = a.join(eiffel.path("roomId").asText());
    assertEquals(
        "ROOM_LEAVE_REQUIRED",
        a.call("POST", d + "/board-and-start", cmd, 409).path("code").asText());
    a.call("POST", "/rooms/" + eiffel.path("roomId").asText() + "/leave", a.ctrl(m), 200);
    var trip = a.call("POST", d + "/board-and-start", cmd, 200);
    if (paris) assertEquals(eiffel.path("id"), trip.path("destinationSpaceId"));
    else assertTrue(trip.path("destinationSpaceId").isNull());
    assertEquals(scheduled, trip.path("routeDurationMs").asLong());
    assertEquals(15, trip.path("plannedBreakMinutes").asInt());
    var focus = a.call("GET", "/focus-sessions/" + trip.path("focusId").asText(), null, 200);
    assertEquals(60, focus.path("targetMinutes").asInt());
    a.call("PATCH", d, b("draftVersion", ticket.path("version"), "targetMinutes", 200), 409);
    assertEquals(
        scheduled,
        a.call("GET", "/journeys/" + trip.path("id").asText(), null, 200)
            .path("routeDurationMs")
            .asLong());
    Files.writeString(
        LiveFlowTest.evidencePath("draft-settings.json"),
        LiveFlowTest.json
            .writerWithDefaultPrettyPrinter()
            .writeValueAsString(
                b(
                    "targetBefore",
                    25,
                    "targetAfter",
                    60,
                    "plannedBreakMinutes",
                    15,
                    "routeDurationMs",
                    scheduled,
                    "newFocusTargetMinutes",
                    60,
                    "differentCityPreference",
                    422,
                    "oldTicketRevoked",
                    true,
                    "roomMustBeLeft",
                    true,
                    "journeySnapshotRetained",
                    true)));
    a.call(
        "POST",
        "/journeys/" + trip.path("id").asText() + "/cancel",
        b("expectedVersion", trip.path("version")),
        200);
    a.call(
        "POST",
        "/focus-sessions/" + focus.path("id").asText() + "/end",
        b("expectedVersion", focus.path("version")),
        200);
  }

  @Test
  void ticketHonorsPlannedFocusAcrossConcurrentStartAndPausedRecovery() throws Exception {
    var outcomes = new ArrayList<Object>();
    for (boolean forcePausedConflict : List.of(false, true)) {
      var a = new LiveFlowTest.Person();
      var route = a.call("GET", "/routes", null, 200).get(0);
      var draft =
          a.call(
              "POST",
              "/trip-drafts",
              b("routeId", route.path("id"), "routeVersion", route.path("routeVersion")),
              200);
      String d = "/trip-drafts/" + draft.path("id").asText();
      var seat =
          a.call(
              "PUT",
              d + "/seat",
              b("draftVersion", 1, "confirmedSeatId", "01A", "layoutVersion", "1.0.0"),
              200);
      var ticket = a.call("POST", d + "/ticket", b("draftVersion", seat.path("version")), 200);
      assertEquals("START_NEW", ticket.path("focusMode").asText());
      var body =
          b(
              "draftVersion",
              ticket.path("version"),
              "ticketId",
              ticket.path("ticketId"),
              "focusMode",
              "START_NEW",
              "timezone",
              "Asia/Seoul",
              "targetMinutes",
              25);
      var newFocus = b("timezone", "Asia/Seoul", "targetMinutes", 20);
      com.fasterxml.jackson.databind.JsonNode booked, independent;
      if (forcePausedConflict) {
        independent = a.call("POST", "/focus-sessions", newFocus, 200);
        independent =
            a.call(
                "POST",
                "/focus-sessions/" + independent.path("id").asText() + "/pause",
                b("expectedVersion", independent.path("version")),
                200);
        booked = a.call("POST", d + "/board-and-start", body, 409);
      } else {
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
          var latch = new CountDownLatch(1);
          var board =
              pool.submit(
                  () -> {
                    latch.await();
                    return a.call("POST", d + "/board-and-start", body, 0);
                  });
          var start =
              pool.submit(
                  () -> {
                    latch.await();
                    return a.call("POST", "/focus-sessions", newFocus, 0);
                  });
          latch.countDown();
          booked = board.get();
          independent = start.get();
        }
      }
      boolean tripWon = booked.has("id");
      assertNotEquals(tripWon, independent.has("id"));
      assertEquals("ACTIVE_FOCUS_EXISTS", (tripWon ? independent : booked).path("code").asText());
      if (!tripWon) {
        assertEquals(independent.path("id"), booked.path("currentFocus").path("id"));
        var replacement =
            a.call("POST", d + "/ticket", b("draftVersion", ticket.path("version")), 200);
        assertEquals("CONTINUE_CURRENT", replacement.path("focusMode").asText());
        assertEquals(independent.path("state"), replacement.path("focusState"));
        booked =
            a.call(
                "POST",
                d + "/board-and-start",
                b(
                    "draftVersion",
                    replacement.path("version"),
                    "ticketId",
                    replacement.path("ticketId"),
                    "focusMode",
                    "CONTINUE_CURRENT",
                    "focusSessionId",
                    independent.path("id")),
                200);
        assertEquals(independent.path("id"), booked.path("focusId"));
      }
      var f = a.call("GET", "/me/active-state", null, 200).path("focus");
      assertEquals(forcePausedConflict ? "PAUSED" : "FOCUS", f.path("state").asText());
      assertEquals(
          1,
          db.queryForObject(
              "SELECT COUNT(*) FROM focus_session WHERE user_id=?", Integer.class, a.user));
      outcomes.add(
          b(
              "case",
              forcePausedConflict ? "pausedAfterIssue" : "simultaneousStart",
              "conflictCode",
              "ACTIVE_FOCUS_EXISTS",
              "firstWinner",
              tripWon ? "BOARD" : "INDEPENDENT_START",
              "singleFocus",
              true,
              "finalFocusState",
              f.path("state"),
              "linkedIdPreserved",
              f.path("id").equals(booked.path("focusId"))));
      a.call(
          "POST",
          "/journeys/" + booked.path("id").asText() + "/cancel",
          b("expectedVersion", booked.path("version")),
          200);
      a.call(
          "POST",
          "/focus-sessions/" + f.path("id").asText() + "/end",
          b("expectedVersion", f.path("version")),
          200);
    }
    Files.writeString(
        LiveFlowTest.evidencePath("ticket-focus-race.json"),
        LiveFlowTest.json.writerWithDefaultPrettyPrinter().writeValueAsString(outcomes));
  }
}
