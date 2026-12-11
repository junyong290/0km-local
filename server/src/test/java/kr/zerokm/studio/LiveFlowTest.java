package kr.zerokm.studio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "ZKM_V5_LIVE_TEST", matches = "true")
class LiveFlowTest {
  static final String BASE =
      "http://127.0.0.1:"
          + Integer.parseInt(System.getenv().getOrDefault("ZKM_V5_SERVER_PORT", "18385"));
  static final ObjectMapper json = new ObjectMapper();

  static Path evidencePath(String name) throws java.io.IOException {
    Path directory =
        Path.of(System.getenv().getOrDefault("ZKM_V5_TEST_EVIDENCE", "../tests/evidence/server"));
    return Files.createDirectories(directory).resolve(name);
  }

  static ObjectNode b(Object... kv) {
    var o = json.createObjectNode();
    for (int i = 0; i < kv.length; i += 2) o.set((String) kv[i], json.valueToTree(kv[i + 1]));
    return o;
  }

  static class Person {
    final CookieManager jar = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
    final HttpClient http =
        HttpClient.newBuilder().cookieHandler(jar).connectTimeout(Duration.ofSeconds(15)).build();
    final String tag = UUID.randomUUID().toString().substring(0, 12),
        tab = UUID.randomUUID().toString(),
        email = "qa-" + tag + "@test.invalid",
        pass = UUID.randomUUID().toString();
    String csrf, user;

    Person() throws Exception {
      token();
      user =
          call(
                  "POST",
                  "/auth/signup",
                  b("email", email, "password", pass, "nickname", "QA" + tag),
                  200)
              .path("id")
              .asText();
      token();
    }

    void token() throws Exception {
      csrf = call("GET", "/auth/csrf", null, 200).path("token").asText();
    }

    JsonNode call(String method, String path, ObjectNode data, int expected) throws Exception {
      return keyed(method, path, data, expected, UUID.randomUUID().toString());
    }

    JsonNode keyed(String method, String path, ObjectNode data, int expected, String key)
        throws Exception {
      var req =
          HttpRequest.newBuilder(URI.create(BASE + "/api/v1" + path))
              .timeout(Duration.ofSeconds(40))
              .header("Accept", "application/json");
      if (!method.equals("GET")) {
        req.header("Content-Type", "application/json")
            .header("X-CSRF-TOKEN", csrf)
            .header("Idempotency-Key", key);
      }
      var result =
          http.send(
              req.method(
                      method,
                      data == null
                          ? HttpRequest.BodyPublishers.noBody()
                          : HttpRequest.BodyPublishers.ofString(data.toString()))
                  .build(),
              HttpResponse.BodyHandlers.ofString());
      if (expected == 0) {
        assertTrue(Set.of(200, 409).contains(result.statusCode()), result.body());
      } else assertEquals(expected, result.statusCode(), method + " " + path + " " + result.body());
      return json.readTree(result.body());
    }

    JsonNode join(String room) throws Exception {
      return call(
          "POST",
          "/rooms/" + room + "/join",
          b("tabId", tab, "transitionIntent", "ENTER_ONLY"),
          200);
    }

    ObjectNode ctrl(JsonNode m) {
      return b(
          "tabId",
          tab,
          "controllerVersion",
          m.path("controllerVersion"),
          "expectedVersion",
          m.path("version"),
          "assetVersion",
          m.path("assetVersion"));
    }
  }

  @Test
  void identityCommunityAndFocus() throws Exception {
    var a = new Person();
    var b = new Person();
    assertEquals(a.user, a.call("GET", "/me", null, 200).path("id").asText());
    a.call(
        "POST",
        "/auth/signup",
        b("email", a.email, "password", a.pass, "nickname", "dup-" + a.tag),
        409);
    a.call(
        "PATCH",
        "/me/profile",
        b("nickname", "QA-" + a.tag, "bio", "live integration test", "shareState", false),
        200);
    a.call("PUT", "/members/" + b.user + "/follow", b(), 200);
    a.call("PUT", "/members/" + b.user + "/follow", b(), 200);
    assertEquals(1, a.call("GET", "/members/" + a.user + "/following", null, 200).size());
    var post =
        a.call(
            "POST",
            "/posts",
            b("title", "verification " + a.tag, "category", "STUDY", "body", "focus note"),
            200);
    String pid = post.path("id").asText();
    var comment = b.call("POST", "/posts/" + pid + "/comments", b("body", "reply"), 200);
    b.call("PATCH", "/comments/" + comment.path("id").asText(), b("body", "edited"), 200);
    b.call("DELETE", "/posts/" + pid, null, 403);
    a.call("DELETE", "/posts/" + pid, null, 200);
    var plan = a.call("POST", "/me/plans", b("title", "verification", "goalMinutes", 25), 200);
    var item =
        a.call("POST", "/me/plans/" + plan.path("id").asText() + "/items", b("title", "read"), 200);
    assertTrue(
        a.call("PATCH", "/me/plan-items/" + item.path("id").asText(), b("done", true), 200)
            .path("done")
            .asBoolean());
    var key = UUID.randomUUID().toString();
    var cmd = b("timezone", "Asia/Seoul", "targetMinutes", 25);
    var focus = a.keyed("POST", "/focus-sessions", cmd, 200, key);
    assertEquals(focus, a.keyed("POST", "/focus-sessions", cmd, 200, key));
    Thread.sleep(1200);
    String f = "/focus-sessions/" + focus.path("id").asText();
    var paused = a.call("POST", f + "/pause", b("expectedVersion", 1), 200);
    assertEquals("PAUSED", paused.path("state").asText());
    a.call("POST", f + "/resume", b("expectedVersion", 2), 200);
    a.call("POST", f + "/end", b("expectedVersion", 3), 200);
    assertTrue(
        a.call("GET", "/me/focus-records", null, 200).get(0).path("focusedSeconds").asLong() >= 1);
    a.call("POST", "/auth/logout", b(), 200);
    a.call("GET", "/me", null, 401);
    a.token();
    a.call("POST", "/auth/login", b("email", a.email, "password", a.pass), 200);
  }

  @Test
  void realCatalogRouteAndBoarding() throws Exception {
    var a = new Person();
    var landmarks = a.call("GET", "/landmarks", null, 200);
    assertTrue(landmarks.size() >= 3);
    for (var l : landmarks) {
      var source = a.call("GET", "/landmarks/" + l.path("id").asText() + "/provenance", null, 200);
      assertEquals(l.path("sourceId"), source.path("sourceId"));
      assertTrue(source.path("rawSha256").asText().matches("[a-f0-9]{64}"));
    }
    var route = a.call("GET", "/routes", null, 200).get(0);
    assertNotNull(route, "Need currently verified route");
    var focus =
        a.call("POST", "/focus-sessions", b("timezone", "Asia/Seoul", "targetMinutes", 20), 200);
    a.call(
        "POST",
        "/focus-sessions/" + focus.path("id").asText() + "/pause",
        b("expectedVersion", 1),
        200);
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
            b(
                "expectedVersion",
                draft.path("version"),
                "confirmedSeatId",
                "12F",
                "layoutVersion",
                "1.0.0"),
            200);
    var ticket = a.call("POST", d + "/ticket", b("expectedVersion", seat.path("version")), 200);
    var cmd =
        b(
            "expectedVersion",
            ticket.path("version"),
            "ticketId",
            ticket.path("ticketId"),
            "timezone",
            "Asia/Seoul",
            "targetMinutes",
            25);
    String key = UUID.randomUUID().toString();
    var trip = a.keyed("POST", d + "/board-and-start", cmd, 200, key);
    assertEquals(trip, a.keyed("POST", d + "/board-and-start", cmd, 200, key));
    assertEquals(trip.path("id"), a.call("POST", d + "/board-and-start", cmd, 200).path("id"));
    assertEquals(
        route.path("durationMinutes").asLong() * 60000,
        trip.path("endsMs").asLong() - trip.path("startedMs").asLong());
    assertEquals(
        "PAUSED",
        a.call("GET", "/me/active-state", null, 200).path("focus").path("state").asText());
    a.call(
        "POST",
        "/journeys/" + trip.path("id").asText() + "/cancel",
        b("expectedVersion", trip.path("version")),
        200);
  }

  static class Stomp implements WebSocket.Listener {
    final BlockingQueue<String> msgs = new LinkedBlockingQueue<>();
    final StringBuilder text = new StringBuilder();
    WebSocket sock;

    Stomp(Person user, JsonNode m) throws Exception {
      this(user, m, user.tab);
    }

    Stomp(Person user, JsonNode m, String tab) throws Exception {
      sock =
          user.http
              .newWebSocketBuilder()
              .header("Origin", BASE)
              .buildAsync(URI.create(BASE.replace("http://", "ws://") + "/ws"), this)
              .get(20, TimeUnit.SECONDS);
      send(
          "CONNECT\naccept-version:1.2\nhost:localhost\ntabId:"
              + tab
              + "\ncontrollerVersion:"
              + m.path("controllerVersion").asLong()
              + "\n\n");
      String msg = msgs.poll(15, TimeUnit.SECONDS);
      assertNotNull(msg);
      assertTrue(msg.startsWith("CONNECTED"), msg);
      send("SUBSCRIBE\nid:events\ndestination:/user/queue/room-events\n\n");
    }

    public void onOpen(WebSocket ws) {
      ws.request(1);
    }

    public CompletionStage<?> onText(WebSocket ws, CharSequence fragment, boolean last) {
      text.append(fragment);
      if (last) {
        msgs.add(text.toString());
        text.setLength(0);
      }
      ws.request(1);
      return null;
    }

    void send(String frame) {
      sock.sendText(frame + "\u0000", true).join();
    }

    void input(String name, ObjectNode body) {
      send("SEND\ndestination:/app/rooms/" + name + "\ncontent-type:application/json\n\n" + body);
    }

    void close() {
      sock.sendClose(1000, "done").join();
    }
  }

  @Test
  void sharedSpaceSeatAndReconnect() throws Exception {
    var a = new Person();
    var b = new Person();
    var sp = a.call("GET", "/spaces/hangang-sunset", null, 200);
    assertTrue(sp.path("ready").asBoolean());
    String room = sp.path("roomId").asText(),
        space = sp.path("id").asText(),
        url = "/rooms/" + room;
    var m = a.join(room);
    var n = b.join(room);
    try {
      var asset = json.readTree(Path.of("../client/public/models/hangang-sunset.json").toFile());
      JsonNode chosen = asset.path("seats").get(0);
      String seat = chosen.path("seatId").asText();
      var asit = a.ctrl(m);
      asit.put("seatId", seat);
      assertEquals("SEAT_TOO_FAR", a.call("PUT", url + "/seat", asit, 422).path("code").asText());
      var ws = new Stomp(a, m);
      var wb = new Stomp(b, n);
      try {
        ws.input(
            "chat",
            b(
                "roomId",
                room,
                "tabId",
                a.tab,
                "controllerVersion",
                m.path("controllerVersion"),
                "text",
                "study " + a.tag));
        long expires = System.currentTimeMillis() + 15000;
        boolean delivered = false;
        while (System.currentTimeMillis() < expires && !delivered) {
          String frame = wb.msgs.poll(1, TimeUnit.SECONDS);
          delivered = frame != null && frame.contains("study " + a.tag);
        }
        assertTrue(delivered);
        moveTo(a, ws, m, url, chosen.path("approachPath"));
        moveTo(b, wb, n, url, chosen.path("approachPath"));
        var bsit = b.ctrl(n);
        bsit.put("seatId", seat);
        var seated = a.call("PUT", url + "/seat", asit, 200);
        assertEquals(seat, seated.path("seatId").asText());
        assertEquals(
            "SEAT_OCCUPIED", b.call("PUT", url + "/seat", bsit, 409).path("code").asText());
        assertTrue(a.call("GET", "/me/active-state", null, 200).path("focus").isNull());
        ws.close();
        Thread.sleep(400);
        ws = new Stomp(a, seated);
        assertEquals(
            seat, a.call("GET", url + "/snapshot", null, 200).path("self").path("seatId").asText());
        var stood = a.call("DELETE", url + "/seat", a.ctrl(seated), 200);
        var raceA = a.ctrl(stood);
        raceA.put("seatId", seat);
        var latch = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
          var first =
              pool.submit(
                  () -> {
                    latch.await();
                    return a.call("PUT", url + "/seat", raceA, 0);
                  });
          var second =
              pool.submit(
                  () -> {
                    latch.await();
                    return b.call("PUT", url + "/seat", bsit, 0);
                  });
          latch.countDown();
          var x = first.get(12, TimeUnit.SECONDS);
          var y = second.get(12, TimeUnit.SECONDS);
          boolean wonA = x.path("seatId").asText().equals(seat);
          assertEquals(seat, (wonA ? x : y).path("seatId").asText());
          assertEquals("SEAT_OCCUPIED", (wonA ? y : x).path("code").asText());
          var snapshot = a.call("GET", url + "/snapshot", null, 200);
          int assigned = 0;
          for (var member : snapshot.path("members"))
            if (member.path("seatId").asText().equals(seat)) assigned++;
          assertEquals(1, assigned);
          int occupiedRows;
          try (var db = java.sql.DriverManager.getConnection(
                  IsolatedDatabase.url(), "zkm_v5_app", IsolatedDatabase.password());
              var query = db.prepareStatement("SELECT COUNT(*) FROM membership WHERE room_id=? AND seat_id=?")) {
            query.setString(1, room);
            query.setString(2, seat);
            try (var rows = query.executeQuery()) {
              assertTrue(rows.next());
              occupiedRows = rows.getInt(1);
            }
          }
          assertEquals(1, occupiedRows);
          Files.writeString(
              evidencePath("seat-race.json"),
              json.writerWithDefaultPrettyPrinter()
                  .writeValueAsString(
                      b("roomId", room, "seat", seat, "concurrentRequests", 2,
                          "assignedInSnapshot", assigned, "occupiedRows", occupiedRows, "loserCode", "SEAT_OCCUPIED")));
          var winner = wonA ? a : b;
          winner.call("DELETE", url + "/seat", winner.ctrl(wonA ? x : y), 200);
        }
        var review =
            a.call(
                "POST",
                "/spaces/" + space + "/reviews",
                b("rating", 5, "body", "Calm space for study"),
                200);
        a.call("DELETE", "/reviews/" + review.path("id").asText(), null, 200);
        a.call("POST", "/me/favorites", b("type", "SPACE", "targetId", space), 200);
        a.call("DELETE", "/me/favorites/SPACE/" + space, null, 200);
      } finally {
        ws.close();
        wb.close();
      }
    } finally {
      a.call(
          "POST",
          url + "/leave",
          a.ctrl(a.call("GET", url + "/snapshot", null, 200).path("self")),
          200);
      b.call(
          "POST",
          url + "/leave",
          b.ctrl(b.call("GET", url + "/snapshot", null, 200).path("self")),
          200);
    }
  }

  static void moveTo(Person p, Stomp ws, JsonNode m, String url, JsonNode path) throws Exception {
    long seq = 0;
    for (var point : path) {
      boolean arrived = false;
      for (int i = 0; i < 120 && !arrived; i++) {
        var pos = p.call("GET", url + "/snapshot", null, 200).path("self").path("position");
        double dx = point.get(0).asDouble() - pos.get(0).asDouble(),
            dz = point.get(2).asDouble() - pos.get(2).asDouble(),
            len = Math.hypot(dx, dz);
        arrived = len < .22;
        double magnitude = Math.max(len, .24);
        var cmd =
            b(
                "roomId",
                m.path("roomId"),
                "tabId",
                p.tab,
                "controllerVersion",
                m.path("controllerVersion"),
                "seq",
                ++seq,
                "dx",
                arrived ? 0 : dx / magnitude,
                "dz",
                arrived ? 0 : dz / magnitude);
        ws.input("move", cmd);
        if (!arrived) Thread.sleep(95);
      }
      assertTrue(arrived, "Approach failed at " + point);
    }
  }
}
