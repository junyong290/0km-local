package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.b;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "ZKM_V5_LIVE_TEST", matches = "true")
class AuthorityTest {
  @Test
  void oneControllerGraceAndLedger() throws Exception {
    var p = new LiveFlowTest.Person();
    String room = p.call("GET", "/spaces/hangang-sunset", null, 200).path("roomId").asText();
    String url = "/rooms/" + room;
    var m = p.join(room);
    var original = new LiveFlowTest.Stomp(p, m);
    var focus =
        p.call("POST", "/focus-sessions", b("timezone", "Asia/Seoul", "targetMinutes", 25), 200);
    var target =
        LiveFlowTest.json
            .readTree(Path.of("../client/public/models/hangang-sunset.json").toFile())
            .path("seats")
            .get(5);
    LiveFlowTest.moveTo(p, original, m, url, target.path("approachPath"));
    var sit = p.ctrl(m);
    sit.put("seatId", target.path("seatId").asText());
    m = p.call("PUT", url + "/seat", sit, 200);
    String newTab = UUID.randomUUID().toString();
    var moved =
        p.call(
            "POST",
            "/session-control/takeover",
            b("roomId", room, "tabId", newTab, "expectedVersion", m.path("version")),
            200);
    p.call("POST", url + "/leave", p.ctrl(m), 409);
    var replacement = new LiveFlowTest.Stomp(p, moved, newTab);
    original.close();
    var old = p.call("GET", url + "/snapshot", null, 200).path("self");
    assertEquals(newTab, old.path("tabId").asText());
    assertEquals(target.path("seatId"), old.path("seatId"));
    replacement.close();
    long start = System.nanoTime();
    while (System.nanoTime() - start < 62_000_000_000L) {
      Thread.sleep(4000);
      p.call("GET", "/me/active-state", null, 200);
    }
    var state = p.call("GET", "/me/active-state", null, 200);
    assertTrue(state.path("membership").isNull());
    assertEquals("FOCUS", state.path("focus").path("state").asText());
    assertTrue(state.path("focus").path("focusedSeconds").asLong() >= 60);
    p.call(
        "POST",
        "/focus-sessions/" + focus.path("id").asText() + "/end",
        b("expectedVersion", 1),
        200);
    Files.writeString(
        LiveFlowTest.evidencePath("controller-expiry.json"),
        LiveFlowTest.json
            .writerWithDefaultPrettyPrinter()
            .writeValueAsString(
                b(
                    "room",
                    room,
                    "firstController",
                    m.path("controllerVersion"),
                    "newController",
                    moved.path("controllerVersion"),
                    "staleLeaveStatus",
                    409,
                    "lateDisconnectPreservedNewControl",
                    true,
                    "activeStatePollsDidNotExtendGrace",
                    true,
                    "elapsedSeconds",
                    (System.nanoTime() - start) / 1_000_000_000L,
                    "focusSecondsAfterRelease",
                    state.path("focus").path("focusedSeconds"))));
  }

  @Test
  @EnabledIfEnvironmentVariable(named = "ZKM_V5_CAPACITY_TEST", matches = "true")
  void concurrent31AndAtomicSwitch() throws Exception {
    var people = new ArrayList<LiveFlowTest.Person>();
    try (var creators = Executors.newFixedThreadPool(3)) {
      var all = new ArrayList<Future<LiveFlowTest.Person>>();
      for (int i = 0; i < 31; i++) all.add(creators.submit(LiveFlowTest.Person::new));
      for (var f : all) people.add(f.get());
    }
    var sample = people.getFirst();
    var sp = sample.call("GET", "/spaces/eiffel-atelier", null, 200);
    Assumptions.assumeTrue(
        sp.path("occupancy").asInt() == 0, "Capacity fixture requires empty Eiffel room");
    String room = sp.path("roomId").asText(), url = "/rooms/" + room;
    var arrivals = new LinkedHashMap<LiveFlowTest.Person, JsonNode>();
    var latch = new CountDownLatch(1);
    try {
      try (var tasks = Executors.newVirtualThreadPerTaskExecutor()) {
        var futures = new ArrayList<Future<JsonNode>>();
        for (var p : people)
          futures.add(
              tasks.submit(
                  () -> {
                    latch.await();
                    return p.call(
                        "POST",
                        url + "/join",
                        b("tabId", p.tab, "transitionIntent", "ENTER_ONLY"),
                        0);
                  }));
        latch.countDown();
        for (int i = 0; i < people.size(); i++)
          arrivals.put(people.get(i), futures.get(i).get(30, TimeUnit.SECONDS));
      }
      long admitted = arrivals.values().stream().filter(n -> n.has("id")).count();
      assertEquals(30, admitted);
      assertEquals(30, sample.call("GET", url + "/summary", null, 200).path("occupancy").asInt());
      var refused =
          arrivals.entrySet().stream()
              .filter(e -> "ROOM_FULL".equals(e.getValue().path("code").asText()))
              .findFirst()
              .orElseThrow()
              .getKey();
      String other =
          refused.call("GET", "/spaces/gwangalli-ocean", null, 200).path("roomId").asText();
      var prior = refused.join(other);
      var transfer = refused.ctrl(prior);
      transfer
          .put("membershipId", prior.path("id").asText())
          .put("transitionIntent", "SWITCH_ROOM");
      assertEquals(
          "ROOM_FULL", refused.call("POST", url + "/join", transfer, 409).path("code").asText());
      var restored = refused.call("GET", "/me/active-state", null, 200).path("membership");
      assertEquals(prior.path("id"), restored.path("id"));
      refused.call("POST", "/rooms/" + other + "/leave", refused.ctrl(prior), 200);
      Files.writeString(
          LiveFlowTest.evidencePath("capacity-race.json"),
          LiveFlowTest.json
              .writerWithDefaultPrettyPrinter()
              .writeValueAsString(
                  b(
                      "concurrentJoins",
                      31,
                      "admitted",
                      admitted,
                      "fullResponses",
                      1,
                      "roomCapacity",
                      30,
                      "oldRoomPreservedOnFullTransition",
                      true,
                      "roomId",
                      room)));
    } finally {
      for (var e : arrivals.entrySet())
        if (e.getValue().has("id"))
          e.getKey().call("POST", url + "/leave", e.getKey().ctrl(e.getValue()), 200);
    }
  }
}
