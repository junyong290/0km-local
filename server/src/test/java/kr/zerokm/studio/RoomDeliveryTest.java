package kr.zerokm.studio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import java.util.LinkedHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

class RoomDeliveryTest {
  @Test void sprintJumpAndSeatAreValidatedIndependently() {
    var layout=new ObjectMapper().createObjectNode();
    layout.putArray("spawn").add(0).add(0).add(0);
    layout.putObject("walkBounds").put("minX",-2).put("maxX",2).put("minZ",-2).put("maxZ",2);
    var actor=new Rooms.Actor(row("m","room","tab",1),layout);
    actor.connected=true;
    actor.movement(1,1,0,true,true);
    long start=actor.jumpAt;
    actor.tick(actor.lastInput+100);
    assertEquals(.408,actor.position.get(0),1e-9);
    assertEquals(.3,actor.jump(start+300),1e-8);
    assertEquals(-1.,actor.jump(start+660));
    actor.movement(1,0,1,false,true);
    assertTrue(actor.run);
    assertEquals(start,actor.jumpAt);
    assertThrows(Fault.class,()->actor.movement(2,1,1,true,true));
    actor.movement(2,1,0,false,false);
    actor.tick(actor.lastInput+100);
    assertEquals(.648,actor.position.get(0),1e-9);
    actor.seat="01A";
    actor.movement(3,0,1,true,true);
    assertEquals(2,actor.seq);
  }

  @Test void compactMovementPreservesNullableSeatAndVersions() {
    var position = List.of(1.25, 0.0, -3.45);
    for (String seat : new String[]{null, "06A"}) {
      Object[] tuple = {"u", "m", position, 7L, 8L, 9L, seat};
      assertEquals(Store.obj("userId","u","membershipId","m","position",position,
          "seq",7L,"movementVersion",8L,"seatVersion",9L,"seatId",seat,"yaw",null),
          RoomSocket.expandMovement(tuple));
      var directed = java.util.Arrays.copyOf(tuple, 8);
      directed[7] = -1.25;
      assertEquals(-1.25, RoomSocket.expandMovement(directed).get("yaw"));
    }
  }

  private static Map<String, Object> row(String membership, String room, String tab, long control) {
    return Store.obj("id", membership, "userId", "user", "roomId", room, "slug", room,
        "tabId", tab, "controllerVersion", control, "version", 1L, "seatId", null);
  }

  /** Use Spring's real transaction synchronizations, without starting a database. */
  private static class TestTransactions extends AbstractPlatformTransactionManager {
    int rollbacks;
    boolean failCommit;
    TestTransactions() { setRollbackOnCommitFailure(true); }
    @Override protected Object doGetTransaction() { return new Object(); }
    @Override protected void doBegin(Object tx, TransactionDefinition definition) {}
    @Override protected void doCommit(DefaultTransactionStatus status) {
      if (failCommit) throw new TransactionSystemException("Fixture commit failed");
    }
    @Override protected void doRollback(DefaultTransactionStatus status) { rollbacks++; }
  }

  private static class MembershipJdbc extends JdbcTemplate {
    Map<String, Object> membership;
    Runnable atMemberLock = () -> {};
    int expiryAttempts;
    int expiryWrites;
    boolean failNextExpiry;

    @Override public List<Map<String, Object>> queryForList(String sql, Object... args) {
      if (sql.contains("FROM member WHERE") && sql.contains("FOR UPDATE")) {
        atMemberLock.run();
        return List.of(Store.obj("id", "user"));
      }
      if (sql.contains("expires_at<=")) return List.of();
      if (sql.contains("FROM membership")) return List.of(new LinkedHashMap<>(membership));
      throw new AssertionError("Unexpected fixture query: " + sql);
    }

    @Override public int update(String sql, Object... args) {
      if (sql.contains("TIMESTAMPADD")) {
        expiryAttempts++;
        if (failNextExpiry) {
          failNextExpiry = false;
          throw new TransientDataAccessResourceException("Temporary expiry update failure");
        }
        expiryWrites++;
      }
      return 1;
    }
  }

  private static class ConnectionFixture {
    final MembershipJdbc db = new MembershipJdbc();
    final TestTransactions manager = new TestTransactions();
    final TransactionTemplate tx = new TransactionTemplate(manager);
    final Store store = new Store(db, new ObjectMapper(), tx);
    final Catalog catalog = new Catalog(store, ".", ".");
    final Rooms rooms = new Rooms(store, catalog, tx, null, null);
    final RoomGuard guard = new RoomGuard(rooms, store);
    final JsonNode layout;

    ConnectionFixture() {
      var manifest = store.json.createObjectNode();
      manifest.put("assetVersion", "fixture");
      manifest.putArray("spawn").add(0).add(0).add(0);
      layout = manifest;
      catalog.layouts.put("old-room", layout);
      catalog.layouts.put("new-room", layout);
    }

    Rooms.Actor install(Map<String, Object> data, String ws) {
      var actor = new Rooms.Actor(data, layout);
      actor.session = ws;
      actor.connected = true;
      rooms.actors.put(actor.user, actor);
      guard.sessions.put(ws, actor);
      db.membership = data;
      return actor;
    }

    Message<byte[]> connect(String ws, String tab, String control) {
      var headers = StompHeaderAccessor.create(StompCommand.CONNECT);
      headers.setSessionId(ws);
      headers.setUser(() -> "user");
      headers.setNativeHeader("tabId", tab);
      headers.setNativeHeader("controllerVersion", control);
      headers.setLeaveMutable(true);
      return MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
    }

    void disconnect(String ws) {
      guard.disconnected(new SessionDisconnectEvent(this, frame(ws, RoomDelivery.RELIABLE), ws, CloseStatus.NORMAL));
    }
  }

  @Test
  void aStaleSnapshotCannotReplaceTheControllerOfANewerMembership() {
    var f = new ConnectionFixture();
    var oldRow = row("membership-1", "old-room", "first", 1);
    var current = f.install(row("membership-2", "new-room", "next", 1), "current-wire");
    current.position = List.of(2., 0., 4.);
    var result = f.rooms.details(oldRow, false);
    assertEquals(List.of(0., 0., 0.), result.get("position"));
    assertSame(current, f.rooms.actors.get("user"));
    assertSame(current, f.guard.sessions.get("current-wire"));
    assertEquals("current-wire", current.session);
    assertTrue(current.connected);
    assertFalse(result.containsKey("tabId"));
  }

  @Test
  void anOldDisconnectWaitingForTheMemberRowCannotBlockOrExpireTheReplacement() throws Exception {
    var f = new ConnectionFixture();
    var current = f.install(row("membership-1", "old-room", "first", 1), "previous-wire");
    var waiting = new CountDownLatch(1);
    var continueDisconnect = new CountDownLatch(1);
    f.db.atMemberLock = () -> {
      waiting.countDown();
      try {
        if (!continueDisconnect.await(10, TimeUnit.SECONDS)) throw new AssertionError("Row lock not released");
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw new AssertionError(e);
      }
    };
    var event = new SessionDisconnectEvent(f, frame("previous-wire", RoomDelivery.RELIABLE),
        "previous-wire", CloseStatus.NORMAL);
    try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
      var disconnect = workers.submit(() -> f.guard.disconnected(event));
      try {
        assertTrue(waiting.await(5, TimeUnit.SECONDS), "Disconnect must first acquire the user-row lock");
        var replacement = workers.submit(() -> {
          synchronized (current) {
            current.session = "new-wire";
            current.connected = true;
            f.guard.sessions.put("new-wire", current);
          }
        });
        replacement.get(3, TimeUnit.SECONDS);
      } finally {
        continueDisconnect.countDown();
      }
      disconnect.get(5, TimeUnit.SECONDS);
    }
    assertEquals(0, f.db.expiryWrites);
    assertEquals("new-wire", current.session);
    assertTrue(current.connected);
    assertSame(current, f.guard.sessions.get("new-wire"));
  }

  @Test
  void aRolledBackConnectNeverReplacesTheWorkingController() {
    var f = new ConnectionFixture();
    var working = f.install(row("membership-1", "old-room", "tab-1", 1), "old-wire");
    f.manager.failCommit = true;
    assertThrows(TransactionSystemException.class,
        () -> f.guard.preSend(f.connect("failed-wire", "tab-1", "1"), null));
    assertEquals(1, f.manager.rollbacks);
    assertSame(working, f.rooms.actors.get("user"));
    assertSame(working, f.guard.sessions.get("old-wire"));
    assertEquals("old-wire", working.session);
    assertTrue(working.connected);
    assertNull(f.guard.sessions.get("failed-wire"));
    f.manager.failCommit = false;
    f.guard.preSend(f.connect("new-wire", "tab-1", "1"), null);
    assertEquals("new-wire", f.rooms.actors.get("user").session);
    assertSame(f.rooms.actors.get("user"), f.guard.sessions.get("new-wire"));
  }

  @Test
  void aTransientDisconnectFailureEventuallyStartsGraceOnlyForTheDisconnectedWire() {
    var f = new ConnectionFixture();
    var actor = f.install(row("membership", "old-room", "tab", 1), "lost-wire");
    f.db.failNextExpiry = true;
    f.disconnect("lost-wire");
    assertEquals(1, f.db.expiryAttempts);
    assertEquals(0, f.db.expiryWrites);
    f.guard.retryDisconnects();
    assertEquals(2, f.db.expiryAttempts);
    assertEquals(1, f.db.expiryWrites);
    assertFalse(actor.connected);
    assertNull(actor.session);
    f.guard.retryDisconnects();
    assertEquals(2, f.db.expiryAttempts, "A successful retry must leave the queue");

    var reconnected = new ConnectionFixture();
    reconnected.install(row("membership", "old-room", "tab", 1), "replaced-wire");
    reconnected.db.failNextExpiry = true;
    reconnected.disconnect("replaced-wire");
    reconnected.guard.preSend(reconnected.connect("replacement", "tab", "1"), null);
    reconnected.guard.retryDisconnects();
    assertEquals(1, reconnected.db.expiryAttempts, "A stale wire must not start the new wire's grace");
    assertEquals(0, reconnected.db.expiryWrites);
    var current = reconnected.rooms.actors.get("user");
    assertTrue(current.connected);
    assertEquals("replacement", current.session);
    assertSame(current, reconnected.guard.sessions.get("replacement"));
  }

  @Test
  void aPositionRevisionAdvancesOnEachActualTickButNotWhenBlockedOrStationary() {
    var f = new ConnectionFixture();
    var layout = f.store.json.createObjectNode();
    layout.putArray("spawn").add(0).add(0).add(0);
    layout.putObject("walkBounds").put("minX", -2).put("maxX", 2).put("minZ", -2).put("maxZ", 2);
    layout.putArray("colliders").addObject()
        .put("minX", .67).put("maxX", .90).put("minZ", -.5).put("maxZ", .5);
    var actor = new Rooms.Actor(row("membership", "old-room", "tab", 1), layout);
    actor.connected = true;
    actor.input(1, 1, 0);
    long time = actor.lastInput;
    long initial = actor.movementVersion;
    actor.tick(time + 50);
    assertEquals(.24, actor.position.get(0), 1e-9);
    long first = actor.movementVersion;
    assertTrue(first > initial);
    actor.tick(time + 100);
    // The wall begins at .67. A .26 m capsule stops within one .04 m substep.
    double stopped = actor.position.get(0);
    assertTrue(stopped <= .67 - .26 && stopped > .67 - .26 - .04);
    long second = actor.movementVersion;
    assertTrue(second > first, "One input can produce multiple distinct authoritative positions");

    actor.tick(time + 150);
    assertEquals(stopped, actor.position.get(0), 1e-9);
    assertEquals(second, actor.movementVersion, "The collider stopped this tick");
    actor.input(2, 0, 0);
    long paused = actor.movementVersion;
    actor.tick(actor.lastInput + 50);
    assertEquals(stopped, actor.position.get(0), 1e-9);
    assertEquals(paused, actor.movementVersion, "A stationary tick has no new position");
  }

  @Test
  void aColdRoomVersionReadNeverBlocksANewerCommit() throws Exception {
    var acquiringConnection = new CountDownLatch(1);
    var connectionAvailable = new CountDownLatch(1);
    var jdbc = new JdbcTemplate() {
      @Override
      public <T> T queryForObject(String sql, Class<T> type, Object... args) {
        acquiringConnection.countDown();
        try {
          if (!connectionAvailable.await(10, TimeUnit.SECONDS)) throw new AssertionError("Read never resumed");
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
          throw new AssertionError(interrupted);
        }
        return type.cast(4L);
      }
    };
    var rooms = new Rooms(new Store(jdbc, null, null), null, null, null, null);
    try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
      var cold = threads.submit(() -> rooms.eventVersion("room"));
      try {
        assertTrue(acquiringConnection.await(5, TimeUnit.SECONDS));
        var newer = threads.submit(() -> rooms.versions.merge("room", 5L, Math::max));
        assertEquals(5L, newer.get(3, TimeUnit.SECONDS));
      } finally {
        connectionAvailable.countDown();
      }
      assertEquals(5L, cold.get(5, TimeUnit.SECONDS));
      assertEquals(5L, rooms.eventVersion("room"));
    }
  }

  private static Message<byte[]> frame(String session, String kind) {
    var h = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
    h.setSessionId(session);
    h.setHeader(RoomDelivery.KIND, kind);
    return MessageBuilder.createMessage(new byte[0], h.getMessageHeaders());
  }

  @Test
  void onlyRedundantPositionTicksCanBeSkipped() {
    var delivery = new RoomDelivery();
    var movement = frame("first", RoomDelivery.SNAPSHOT);
    var other = frame("second", RoomDelivery.SNAPSHOT);
    var seat = frame("first", RoomDelivery.RELIABLE);
    assertSame(movement, delivery.preSend(movement, null));
    assertNull(delivery.preSend(movement, null));
    assertSame(other, delivery.preSend(other, null));
    assertSame(seat, delivery.preSend(seat, null));
    delivery.afterMessageHandled(movement, null, null, null);
    assertNull(delivery.preSend(movement, null));
    delivery.afterMessageHandled(seat, null, null, null);
    assertSame(movement, delivery.preSend(movement, null));
    delivery.afterSendCompletion(movement, null, false, new IllegalStateException());
    assertSame(movement, delivery.preSend(movement, null));
  }
}
