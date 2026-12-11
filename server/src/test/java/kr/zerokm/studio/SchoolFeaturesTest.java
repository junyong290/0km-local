package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.b;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

@EnabledIfEnvironmentVariable(named = "ZKM_V5_LIVE_TEST", matches = "true")
class SchoolFeaturesTest {
  final JdbcTemplate db =
      new JdbcTemplate(
          new DriverManagerDataSource(
              IsolatedDatabase.url(), "zkm_v5_app", IsolatedDatabase.password()));

  void evidence(String file, Object... fields) throws Exception {
    Files.writeString(
        LiveFlowTest.evidencePath(file + ".json"),
        LiveFlowTest.json.writerWithDefaultPrettyPrinter().writeValueAsString(b(fields)));
  }

  LiveFlowTest.Person admin() throws Exception {
    String path = System.getenv("ZKM_V5_TEST_ADMIN_FILE");
    String temporary = System.getenv("ZKM_CHECK_OPERATOR");
    Assumptions.assumeTrue(path != null || temporary != null, "Requires configured QA admin");
    if (temporary != null) {
      assertEquals("13388", System.getenv("ZKM_V5_DB_PORT"));
      assertEquals("18389", System.getenv("ZKM_V5_SERVER_PORT"));
    }
    var creds = temporary == null
        ? LiveFlowTest.json.readTree(Path.of(path).toFile())
        : LiveFlowTest.json.readTree(temporary);
    var p = new LiveFlowTest.Person();
    var me =
        p.call(
            "POST",
            "/auth/login",
            b("email", creds.path("email"), "password", creds.path("password")),
            200);
    p.token();
    assertTrue(me.path("canAdmin").asBoolean());
    return p;
  }

  @Test
  void profilePrivacyAndMembership() throws Exception {
    var a = new LiveFlowTest.Person();
    var follower = new LiveFlowTest.Person();
    var stranger = new LiveFlowTest.Person();
    var sp = a.call("GET", "/spaces/gwangalli-ocean", null, 200);
    String room = sp.path("roomId").asText(), path = "/rooms/" + room;
    a.call("PATCH", "/me/profile", b("nickname", " ", "avatar", "not-a-preset"), 422);
    a.call("PATCH", "/me/profile", b("bio", "b".repeat(201)), 422);
    var saved =
        a.call(
            "PATCH",
            "/me/profile",
            b(
                "nickname",
                "한강" + a.tag,
                "bio",
                "집중하고 있습니다",
                "avatar",
                "sage",
                "shareState",
                false,
                "shareFollows",
                false),
            200);
    a.call("POST", "/auth/logout", b(), 200);
    a.token();
    a.call("POST", "/auth/login", b("email", a.email, "password", a.pass), 200);
    a.token();
    assertEquals("sage", a.call("GET", "/me", null, 200).path("avatar").asText());
    follower.call("PUT", "/members/" + a.user + "/follow", b(), 200);
    var membership = a.join(room);
    var visitor = follower.join(room);
    var focus =
        a.call("POST", "/focus-sessions", b("timezone", "Asia/Seoul", "targetMinutes", 25), 200);
    try {
      for (var other : List.of(follower, stranger)) {
        var profile = other.call("GET", "/members/" + a.user, null, 200);
        assertEquals(saved.path("nickname"), profile.path("nickname"));
        assertFalse(profile.has("email"));
        assertFalse(profile.has("roomId"));
        assertTrue(profile.path("studyState").isNull());
        assertFalse(profile.has("followerCount"));
        other.call("GET", "/members/" + a.user + "/followers", null, 403);
      }
      var snapshot = follower.call("GET", path + "/snapshot", null, 200);
      JsonNode aInRoom = null;
      for (var row : snapshot.path("members"))
        if (a.user.equals(row.path("userId").asText())) aInRoom = row;
      assertNotNull(aInRoom);
      assertEquals("sage", aInRoom.path("avatar").asText());
      assertTrue(aInRoom.path("studyState").isNull());
      assertFalse(aInRoom.has("tabId"));
      stranger.call("GET", path + "/snapshot", null, 403);
      a.call("PATCH", "/me/profile", b("shareState", true, "shareFollows", true), 200);
      var visible = stranger.call("GET", "/members/" + a.user, null, 200);
      assertEquals("FOCUS", visible.path("studyState").asText());
      assertFalse(visible.has("roomId"));
      assertFalse(visible.has("targetMinutes"));
      assertEquals(1, follower.call("GET", "/members/" + a.user + "/followers", null, 200).size());
      evidence(
          "profile-visibility",
          "privateProfileFields",
          List.of("nickname", "avatar", "bio", "shareState", "shareFollows"),
          "followerSameRoomPrivateStudyState",
          aInRoom.path("studyState"),
          "nonmemberSnapshot",
          403,
          "hiddenFollowList",
          403,
          "permittedStudyState",
          visible.path("studyState"),
          "globalPrecisePositionShared",
          false,
          "avatarAfterLogin",
          "sage",
          "privateGoalShared",
          false);
    } finally {
      a.call("POST", path + "/leave", a.ctrl(membership), 200);
      follower.call("POST", path + "/leave", follower.ctrl(visitor), 200);
      a.call(
          "POST",
          "/focus-sessions/" + focus.path("id").asText() + "/end",
          b("expectedVersion", 1),
          200);
    }
  }

  @Test
  void favoriteReviewAndContentVisibility() throws Exception {
    var a = new LiveFlowTest.Person();
    var other = new LiveFlowTest.Person();
    var operator = admin();
    var sp = a.call("GET", "/spaces/gwangalli-ocean", null, 200);
    String sid = sp.path("id").asText(),
        room = sp.path("roomId").asText(),
        reviews = "/spaces/" + sid + "/reviews";
    int base = sp.path("reviewCount").asInt();
    String dest = a.call("GET", "/destinations", null, 200).get(0).path("id").asText();
    a.call("POST", reviews, b("body", "이 공간의 전망이 마음에 들어요.", "rating", 4), 403);
    var m = a.join(room);
    a.call("POST", "/rooms/" + room + "/leave", a.ctrl(m), 200);
    a.call("POST", reviews, b("body", "짧은 평", "rating", 4), 422);
    a.call("POST", reviews, b("body", "이 공간의 전망이 마음에 들어요.", "rating", 2.5), 422);
    var review = a.call("POST", reviews, b("body", "이 공간의 전망이 마음에 들어요.", "rating", 4), 200);
    String rid = review.path("id").asText();
    try {
      a.call("POST", reviews, b("body", "두 번째로 올리는 테스트 리뷰입니다.", "rating", 4), 409);
      other.call("PATCH", "/reviews/" + rid, b("body", "소유권 검증 테스트 문장입니다."), 403);
      a.call("PATCH", "/reviews/" + rid, b("rating", 5, "body", "오래 공부하기 좋은 창작 공간이에요."), 200);
      assertEquals(
          base + 1, a.call("GET", "/spaces/" + sid, null, 200).path("reviewCount").asInt());
      String mod = "/admin/reviews/" + rid;
      String reason = "공개 리뷰 집계 검수";
      other.call("PATCH", mod, b("visible", false, "reason", reason), 403);
      operator.call("PATCH", mod, b("visible", false), 422);
      try {
        operator.call("PATCH", mod, b("visible", false, "reason", reason), 200);
        operator.call("PATCH", mod, b("visible", false, "reason", reason), 200);
        var masked = a.call("GET", "/spaces/" + sid, null, 200);
        assertEquals(base, masked.path("reviewCount").asInt());
        assertEquals(sp.path("averageRating"), masked.path("averageRating"));
        for (var row : other.call("GET", reviews, null, 200))
          assertNotEquals(rid, row.path("id").asText());
      } finally {
        operator.call("PATCH", mod, b("visible", true, "reason", "검수 완료"), 200);
      }
      assertEquals(2, operator.call("GET", mod + "/moderation", null, 200).size());
      assertEquals(
          base + 1, a.call("GET", "/spaces/" + sid, null, 200).path("reviewCount").asInt());
      for (var pair : List.of(new String[] {"SPACE", sid}, new String[] {"DESTINATION", dest})) {
        var body = b("targetType", pair[0], "targetId", pair[1]);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
          var x = pool.submit(() -> a.call("POST", "/me/favorites", body, 200));
          var y = pool.submit(() -> a.call("POST", "/me/favorites", body, 200));
          x.get();
          y.get();
        }
      }
      assertEquals(2, a.call("GET", "/me/favorites", null, 200).size());
      a.call("POST", "/me/favorites", b("targetType", "LANDMARK", "targetId", sid), 422);
      assertEquals(0, other.call("GET", "/me/favorites", null, 200).size());
      var live = a.join(room);
      try {
        other.call("PATCH", "/admin/spaces/" + sid, b("visible", false), 403);
        operator.call("PATCH", "/admin/spaces/" + sid, b("visible", false), 200);
        other.call("GET", "/spaces/" + sid, null, 404);
        other.call("GET", reviews, null, 404);
        other.call("POST", "/rooms/" + room + "/join", b("tabId", other.tab), 404);
        assertEquals(2, a.call("GET", "/me/favorites", null, 200).size());
        assertEquals(
            live.path("id"),
            a.call("GET", "/rooms/" + room + "/snapshot", null, 200).path("self").path("id"));
      } finally {
        operator.call("PATCH", "/admin/spaces/" + sid, b("visible", true), 200);
        a.call("POST", "/rooms/" + room + "/leave", a.ctrl(live), 200);
      }
      assertEquals(
          base + 1, a.call("GET", "/spaces/" + sid, null, 200).path("reviewCount").asInt());
      evidence(
          "review-favorites",
          "spaceId",
          sid,
          "destinationId",
          dest,
          "unvisitedReview",
          403,
          "shortReview",
          422,
          "fractionalRating",
          422,
          "duplicateReview",
          409,
          "otherReviewEdit",
          403,
          "ownRatingAfterEdit",
          5,
          "hiddenSingleReviewExcludedFromListCountAndAverage",
          true,
          "moderationRestoredSameReview",
          true,
          "moderationAuditCount",
          2,
          "parallelWritesUniqueFavorites",
          2,
          "otherAccountFavorites",
          0,
          "hiddenReviewOrSpace",
          404,
          "hiddenNewEntry",
          404,
          "existingMembershipRetained",
          true,
          "favoriteRowsRetained",
          2,
          "operatorRestoredSpace",
          true);
    } finally {
      a.call("DELETE", "/reviews/" + rid, null, 200);
      a.call("DELETE", "/me/favorites/SPACE/" + sid, null, 200);
      a.call("DELETE", "/me/favorites/DESTINATION/" + dest, null, 200);
    }
    assertEquals(base, a.call("GET", "/spaces/" + sid, null, 200).path("reviewCount").asInt());
  }

  @Test
  void datedPlanAndPersistentLedger() throws Exception {
    var a = new LiveFlowTest.Person();
    var outsider = new LiveFlowTest.Person();
    var plan =
        a.call(
            "POST",
            "/me/plans",
            b(
                "title",
                "다음 주 독서",
                "goalMinutes",
                25,
                "planDate",
                "2026-12-03",
                "description",
                "1장 읽기"),
            200);
    String pid = plan.path("id").asText(), path = "/me/plans/" + pid;
    assertEquals("2026-12-03", plan.path("planDate").asText());
    var item = a.call("POST", path + "/items", b("title", "1장"), 200);
    var item2 = a.call("POST", path + "/items", b("title", "메모"), 200);
    assertTrue(item.path("sortOrder").asInt() < item2.path("sortOrder").asInt());
    a.call("PATCH", "/me/plan-items/" + item.path("id").asText(), b("done", true), 200);
    outsider.call("GET", path, null, 404);
    outsider.call("PATCH", path, b("title", "foreign"), 404);
    outsider.call(
        "POST", "/focus-sessions", b("timezone", "UTC", "targetMinutes", 25, "planId", pid), 404);
    var f =
        a.call(
            "POST",
            "/focus-sessions",
            b("timezone", "Asia/Seoul", "targetMinutes", 25, "planId", pid),
            200);
    Thread.sleep(1100);
    var done =
        a.call(
            "POST",
            "/focus-sessions/" + f.path("id").asText() + "/end",
            b("expectedVersion", 1),
            200);
    long actual = done.path("focusedSeconds").asLong();
    assertTrue(actual >= 1);
    var patched = a.call("PATCH", path, b("goalMinutes", 50, "planDate", "2026-12-04"), 200);
    assertEquals(actual, patched.path("focusedSeconds").asLong());
    assertEquals(50, patched.path("goalMinutes").asInt());
    assertTrue(patched.path("items").get(0).path("done").asBoolean());
    a.call("DELETE", "/me/plan-items/" + item2.path("id").asText(), null, 200);
    a.call("DELETE", path, null, 200);
    var saved = a.call("GET", "/focus-sessions/" + f.path("id").asText(), null, 200);
    assertTrue(saved.path("planId").isNull());
    assertEquals(actual, saved.path("focusedSeconds").asLong());
    assertEquals(
        false, a.call("GET", "/features", null, 200).path("aiServiceEnabled").asBoolean(true));
    evidence(
        "dated-plan",
        "planId",
        pid,
        "scheduledDate",
        "2026-12-04",
        "actualSeconds",
        actual,
        "editedGoalMinutes",
        50,
        "privateOwnerEnforced",
        true,
        "ledgerKeptAfterDelete",
        true,
        "orderedItems",
        true,
        "aiServiceEnabled",
        false);
  }
}
