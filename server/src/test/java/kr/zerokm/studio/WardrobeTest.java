package kr.zerokm.studio;

import static kr.zerokm.studio.LiveFlowTest.b;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

@EnabledIfEnvironmentVariable(named = "ZKM_V5_LIVE_TEST", matches = "true")
class WardrobeTest {
  @Test
  void ownershipAndPresetsAreIsolatedAndRetriesDoNotChargeTwice() throws Exception {
    var db =
        new JdbcTemplate(
            new DriverManagerDataSource(
                IsolatedDatabase.url(), "zkm_v5_app", IsolatedDatabase.password()));
    var user = new LiveFlowTest.Person();
    var other = new LiveFlowTest.Person();
    String path = "/me/wardrobe";
    ObjectNode initial = (ObjectNode) user.call("GET", path, null, 200).path("outfit");
    user.call("PUT", path, b("buy", "scarf"), 409);
    user.call("PUT", path, b("outfit", initial.deepCopy().put("audio", "headset")), 403);
    user.call("PUT", path, b("outfit", initial.deepCopy().put("kind", "unknown")), 422);

    // Rejected combinations must not alter a saved appearance.
    user.call("PUT", path, b("outfit", initial.deepCopy().put("bottom", "puff")), 422);
    user.call("PUT", path, b("outfit", initial.deepCopy().put("kind", "siam").put("hat", "bucket")), 422);
    user.call("PUT", path, b("outfit", initial.deepCopy().put("kind", "giraffe").put("hat", "roll")), 403);
    user.call("PUT", path, b("outfit", initial.deepCopy().put("kind", "giraffe").put("hat", "bucket")), 422);
    assertEquals(initial, user.call("GET", path, null, 200).path("outfit"));

    String session = UUID.randomUUID().toString();
    long end = System.currentTimeMillis(), start = end - 36000000L;
    db.update(
        "INSERT INTO focus_session(id,user_id,state,zone,started_ms,ended_ms,target_minutes)"
            + " VALUES(?,?,'ENDED','Asia/Seoul',?,?,60)",
        session,
        user.user,
        start,
        end);
    db.update(
        "INSERT INTO focus_interval VALUES(?,?,?,?)",
        UUID.randomUUID().toString(),
        session,
        start,
        end);
    for (int i = 0; i < 2; i++) {
      var state = user.call("PUT", path, b("buy", "scarf"), 200);
      assertEquals(40, state.path("points").asInt());
      assertTrue(state.path("owned").toString().contains("headset"));
    }
    assertEquals(
        2,
        db.queryForObject(
            "SELECT COUNT(*) FROM atlas_owned WHERE user_id=?", Integer.class, user.user));
    var outfit = initial.deepCopy().put("neck", "scarf").put("audio", "headset");
    user.call("PUT", path, b("outfit", outfit, "preset", "2"), 200);
    var saved = user.call("GET", path, null, 200);
    assertEquals(outfit, saved.path("outfit"));
    assertEquals(outfit, saved.path("presets").path("2"));
    other.call("PUT", path, b("outfit", outfit), 403);
    assertEquals(initial, other.call("GET", path, null, 200).path("outfit"));
  }
}
