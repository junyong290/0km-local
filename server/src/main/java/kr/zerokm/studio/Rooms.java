package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.security.Principal;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.*;
import org.springframework.web.bind.annotation.*;

@Service
class Rooms {
  final Store s;
  final Catalog catalog;
  final TransactionTemplate transactions;
  final TransactionTemplate snapshotReads = new TransactionTemplate();
  final Journeys journeys;
  final org.springframework.context.ApplicationEventPublisher events;
  final ConcurrentMap<String, Actor> actors = new ConcurrentHashMap<>();
  final ConcurrentMap<String, Long> versions = new ConcurrentHashMap<>();
  final ReentrantLock[] controllerGates = new ReentrantLock[128];
  static final AtomicLong movementClock = new AtomicLong(System.currentTimeMillis());

  Rooms(Store s, Catalog catalog, TransactionTemplate tx, Journeys journeys,
      org.springframework.context.ApplicationEventPublisher events) {
    this.s = s;
    this.catalog = catalog;
    this.transactions = tx;
    if (tx != null) snapshotReads.setTransactionManager(tx.getTransactionManager());
    snapshotReads.setReadOnly(true);
    snapshotReads.setIsolationLevel(org.springframework.transaction.TransactionDefinition.ISOLATION_REPEATABLE_READ);
    this.journeys = journeys;
    this.events = events;
    Arrays.setAll(controllerGates, index -> new ReentrantLock());
  }

  // Membership transactions first lock the SQL user row. Retain this short in-memory
  // handoff until their commit callbacks have published the controller change.
  void orderControllerChanges(String user) {
    var gate = controllerGates[Math.floorMod(user.hashCode(), controllerGates.length)];
    gate.lock();
    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
      @Override public void afterCompletion(int status) { gate.unlock(); }
    });
  }

  record SeatChanged(String room, long version, long committedMs, Map<String,Object> member) {}

  static final String MEM =
      "SELECT ao.outfit,m.id,m.user_id AS userId,m.room_id AS roomId,m.version,m.tab_id AS"
          + " tabId,m.controller_version AS controllerVersion,m.seat_id AS"
          + " seatId,sp.slug,u.nickname,u.avatar,CASE WHEN u.share_state THEN (SELECT state FROM"
          + " focus_session WHERE active_user=u.id AND"
          + " started_ms>UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000-86400000) ELSE NULL END AS"
          + " studyState FROM membership m JOIN room r ON r.id=m.room_id JOIN study_space sp ON"
          + " sp.id=r.space_id JOIN member u ON u.id=m.user_id LEFT JOIN atlas_outfit ao ON ao.user_id=u.id ";

  static List<Double> point(JsonNode node) {
    return List.of(node.get(0).asDouble(), node.get(1).asDouble(), node.get(2).asDouble());
  }

  static JsonNode seat(JsonNode l, String id) {
    if (l == null) throw new Fault(409, "ASSET_NOT_READY");
    for (var node : l.path("seats")) if (id.equals(node.path("seatId").asText())) return node;
    throw new Fault(422, "INVALID_SEAT");
  }

  static class Actor {
    final String user, room, member, tab;
    final long control;
    final JsonNode layout;
    String seat;
    volatile String session;
    List<Double> position;
    long seq = -1, lastInput = 0, lastChatMs = 0, seatVersion = 0;
    long signalSeq = -1, signalAt;
    boolean indicating;
    long movementVersion;
    double dx, dz;
    boolean run;
    long jumpAt;

    double jump(long now) {
      return jumpAt>0 && now>=jumpAt && now-jumpAt<660 ? (now-jumpAt)*.001 : -1;
    }

    synchronized void movement(long next, double dx, double dz, boolean sprint, boolean jump) {
      if(next<=seq || seat!=null)return;
      input(next,dx,dz);
      run=sprint && (dx!=0 || dz!=0);
      if(jump && jump(lastInput)<0)jumpAt=lastInput;
    }
    Double yaw;
    boolean connected;
    boolean compactMovement;

    Actor(Map<String, Object> m, JsonNode l) {
      user = (String) m.get("userId");
      room = (String) m.get("roomId");
      member = (String) m.get("id");
      tab = (String) m.get("tabId");
      control = ((Number) m.get("controllerVersion")).longValue();
      layout = l;
      seat = (String) m.get("seatId");
      position = point(seat == null ? l.path("spawn") : Rooms.seat(l, seat).path("sit"));
    }

    synchronized void input(long next, double dx, double dz) {
      if (next <= seq || seat != null) return;
      if (!Double.isFinite(dx) || !Double.isFinite(dz) || Math.hypot(dx, dz) > 1.02)
        throw new Fault(422, "INVALID_PATH");
      seq = next;
      movementVersion = movementClock.incrementAndGet();
      this.dx = dx;
      this.dz = dz;
      lastInput = System.currentTimeMillis();
    }

    synchronized void tick(long now) {
      if (!connected || seat != null || now - lastInput > 250) return;
      double step = run ? .408 : .24;
      double x = position.get(0), z = position.get(2), nx = x + dx * step, nz = z + dz * step;
      int steps=Math.max(1,(int)Math.ceil(Math.hypot(nx-x,nz-z)/.045));
      for(int i=0;i<steps;i++){
        double sx=x+dx*step/steps, sz=z+dz*step/steps;
        if(free(sx,z)) x=sx;
        if(free(x,sz)) z=sz;
      }
      if (x == position.get(0) && z == position.get(2)) return;
      position = List.of(x, position.get(1), z);
      movementVersion = movementClock.incrementAndGet();
    }

    boolean free(double x, double z) {
      JsonNode b = layout.path("walkBounds");
      if (x < b.path("minX").asDouble()
          || x > b.path("maxX").asDouble()
          || z < b.path("minZ").asDouble()
          || z > b.path("maxZ").asDouble()) return false;
      for (var col : layout.path("colliders")) {
        double u=Math.max(0,Math.max(col.path("minX").asDouble()-x,x-col.path("maxX").asDouble()));
        double v=Math.max(0,Math.max(col.path("minZ").asDouble()-z,z-col.path("maxZ").asDouble()));
        if(u*u+v*v<.26*.26)return false;
      }
      return true;
    }
  }

  Map<String, Object> membership(String user) {
    return s.first(MEM + "WHERE m.user_id=?", user);
  }

  JsonNode layoutFor(Map<String, Object> m) {
    JsonNode layout = catalog.layout((String) m.get("slug"));
    if (layout == null) throw new Fault(409, "ASSET_NOT_READY");
    return layout;
  }

  Actor actor(Map<String, Object> m) {
    String user = (String) m.get("userId");
    JsonNode layout = layoutFor(m);
    return actors.compute(
        user,
        (k, a) -> {
          long requested = ((Number) m.get("controllerVersion")).longValue();
          if (a != null && a.member.equals(m.get("id")) && a.control >= requested) return a;
          Actor next = new Actor(m, layout);
          next.movementVersion = movementClock.incrementAndGet();
          if (a != null && a.member.equals(next.member) && next.seat == null)
            synchronized (a) {
              next.position = a.position;
            }
          return next;
        });
  }

  Map<String, Object> details(Map<String, Object> m, boolean self) {
    JsonNode layout = layoutFor(m);
    String storedSeat = (String) m.get("seatId");
    var position = storedSeat == null ? point(layout.path("spawn")) : point(seat(layout, storedSeat).path("sit"));
    var a = actors.get((String) m.get("userId"));
    if (a != null && a.member.equals(m.get("id"))
        && a.control == ((Number) m.get("controllerVersion")).longValue()) {
      synchronized (a) {
        if (Objects.equals(a.seat, storedSeat)) {
          position = a.position;
          m.put("movementVersion", a.movementVersion);
          m.put("yaw",a.yaw);
        }
      }
    }
    m.put("position", position);
    m.put("assetVersion", layout.path("assetVersion").asText());
    if (!self) m.remove("tabId");
    return m;
  }

  void control(Map<String, Object> m, Map<String, Object> b) {
    if (!Objects.equals(m.get("tabId"), b.get("tabId"))
        || number(b, "controllerVersion") != ((Number) m.get("controllerVersion")).longValue())
      throw new Fault(409, "CONTROL_REVOKED");
  }

  void version(Map<String, Object> m, Map<String, Object> b) {
    if (number(b, "expectedVersion") != ((Number) m.get("version")).longValue())
      throw new Fault(409, "VERSION_CONFLICT");
  }

  Map<String, Object> member(String user, String room) {
    var m = membership(user);
    if (m == null || !room.equals(m.get("roomId"))) throw new Fault(403, "NOT_A_MEMBER");
    return m;
  }

  long changed(String room) {
    s.db.update("UPDATE room SET version=version+1 WHERE id=?", room);
    long value = s.db.queryForObject("SELECT version FROM room WHERE id=?", Long.class, room);
    after(() -> versions.merge(room, value, Math::max));
    return value;
  }

  long eventVersion(String room) {
    Long cached = versions.get(room);
    if (cached != null) return cached;
    // A committing request publishes its version while it still holds its connection.
    // Read outside the map lock so that request can finish and return the connection.
    long stored = s.db.queryForObject("SELECT version FROM room WHERE id=?", Long.class, room);
    return versions.merge(room, stored, Math::max);
  }

  void after(Runnable f) {
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      f.run();
      return;
    }
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          public void afterCommit() {
            f.run();
          }
        });
  }

  Map<String, Object> join(String user, String room, Map<String, Object> b) {
    orderControllerChanges(user);
    String tab = str(b, "tabId", 80);
    var old = membership(user);
    String oldRoom = old == null ? null : (String) old.get("roomId");
    var locks = new TreeSet<String>();
    locks.add(room);
    if (oldRoom != null) locks.add(oldRoom);
    for (var id : locks) s.require("SELECT id FROM room WHERE id=? FOR UPDATE", id);
    if (room.equals(oldRoom)) {
      if (!tab.equals(old.get("tabId"))) throw new Fault(409, "CONTROL_REVOKED");
      return details(old, true);
    }
    if (old != null) {
      if (!"SWITCH_ROOM".equals(b.get("transitionIntent"))
          || !old.get("id").equals(b.get("membershipId")))
        throw new Fault(409, "TRANSITION_REQUIRED");
      control(old, b);
      version(old, b);
    }
    var sp = catalog.enrich(s.require(Catalog.SPACE + "WHERE r.id=?", room));
    if (sp.get("primaryLandmarkId") == null) throw new Fault(409, "LANDMARK_UNVERIFIED");
    if (!Boolean.TRUE.equals(sp.get("ready"))) throw new Fault(409, "ASSET_NOT_READY");
    if (((Number) sp.get("occupancy")).intValue() >= 30) throw new Fault(409, "ROOM_FULL");
    if(b.containsKey("offer")&&!TravelOffers.check(s,user,room,"SPACE",b.get("offer"),true))throw new Fault(403,"FORBIDDEN");
    var trip = journeys.active(user);
    if (trip != null) {
      if (trip.get("partyId")!=null) throw new Fault(409,"USE_PERSONAL_EXIT");
      if (!"CANCEL_JOURNEY_AND_ENTER".equals(b.get("transitionIntent"))
          || !trip.get("id").equals(b.get("journeyId"))
          || number(b, "expectedVersion") != ((Number) trip.get("version")).longValue())
        throw new Fault(409, "TRANSITION_REQUIRED");
      s.db.update(
          "UPDATE journey SET state='CANCELLED',version=version+1 WHERE id=?", trip.get("id"));
    }
    if (old != null) {
      s.db.update("DELETE FROM membership WHERE user_id=?", user);
      SystemLines.leave(s,oldRoom,user);
      changed(oldRoom);
    }
    s.db.update(
        "INSERT INTO membership(id,user_id,room_id,tab_id,expires_at)"
            + " VALUES(?,?,?,?,TIMESTAMPADD(SECOND,60,CURRENT_TIMESTAMP(3)))",
        s.id(),
        user,
        room,
        tab);
    s.db.update("INSERT IGNORE INTO visit VALUES(?,?)", user, sp.get("id"));
    SystemLines.add(s,room,user,false,"님이 공간에 들어왔어요.");
    TravelOffers.joined(s,user,room,"SPACE",b.get("offer"),(String)sp.get("name"));
    changed(room);
    var joined = membership(user);
    after(() -> actor(joined));
    return details(joined, true);
  }

  Map<String, Object> seatChange(String user, String room, Map<String, Object> b, boolean release) {
    orderControllerChanges(user);
    var m = member(user, room);
    control(m, b);
    version(m, b);
    s.require("SELECT id FROM room WHERE id=? FOR UPDATE", room);
    var current = actors.get(user);
    var a = current != null && current.member.equals(m.get("id"))
        && current.control == ((Number) m.get("controllerVersion")).longValue()
        ? current : new Actor(m, layoutFor(m));
    String old = (String) m.get("seatId");
    if (!a.layout.path("assetVersion").asText().equals(b.get("assetVersion")))
      throw new Fault(409, "LAYOUT_CHANGED");
    String id = release ? null : str(b, "seatId", 12);
    if (Objects.equals(old, id)) return details(m, true);
    var target = seat(a.layout, release ? old : id);
    List<Double> loc = point(target.path(release ? "exit" : "sit"));
    synchronized (a) {
      if (!release) {
        var stand = point(target.path("interact"));
        if (Math.hypot(a.position.get(0) - stand.get(0), a.position.get(2) - stand.get(2)) > 1.05)
          throw new Fault(422, "SEAT_TOO_FAR");
      }
    }
    if (!release && s.first("SELECT id FROM membership WHERE room_id=? AND seat_id=?", room, id) != null)
      throw new Fault(409, "SEAT_OCCUPIED");
    s.db.update("UPDATE membership SET seat_id=?,version=version+1 WHERE user_id=?", id, user);
    long seatVersion = changed(room);
    after(
        () -> {
          final Map<String,Object> snapshot;
          long committedMs = System.currentTimeMillis();
          synchronized (a) {
            if (seatVersion <= a.seatVersion) return;
            a.seat = id;
            a.seatVersion = seatVersion;
            a.position = loc;
            a.run = false;
            a.jumpAt = 0;
            a.dx = 0;
            a.dz = 0;
            a.movementVersion = movementClock.incrementAndGet();
            snapshot = obj("userId", a.user, "membershipId", a.member, "position", loc, "seq", a.seq, "movementVersion", a.movementVersion, "seatId", id, "seatVersion", seatVersion);
          }
          events.publishEvent(new SeatChanged(room, seatVersion, committedMs, snapshot));
        });
    var result = details(membership(user), true);
    result.put("position", loc);
    return result;
  }

  Map<String, Object> leave(String user, String room, Map<String, Object> b) {
    orderControllerChanges(user);
    var m = member(user, room);
    control(m, b);
    version(m, b);
    s.require("SELECT id FROM room WHERE id=? FOR UPDATE", room);
    s.db.update("DELETE FROM membership WHERE user_id=?", user);
    SystemLines.leave(s,room,user);
    changed(room);
    after(() -> actors.computeIfPresent(user, (k, a) -> a.member.equals(m.get("id")) ? null : a));
    return Map.of("ok", true);
  }

  Map<String, Object> snapshot(String user, String room) {
    return snapshotReads.execute(status -> {
      var self = details(member(user, room), true);
      var members =
          s.rows(MEM + "WHERE m.room_id=? ORDER BY m.id", room).stream()
              .map(m -> details(m, false))
              .toList();
      return obj(
          "self",
          self,
          "members",
          members,
          "roomVersion",
          s.require("SELECT version FROM room WHERE id=?", room).get("version"));
    });
  }

  @Scheduled(fixedRate = 100)
  void tick() {
    long now = System.currentTimeMillis();
    actors.values().forEach(a -> a.tick(now));
  }

  @Scheduled(fixedDelay = 2000)
  void expire() {
    for (var m :
        s.rows(
            "SELECT id,user_id AS userId,room_id AS roomId FROM membership WHERE"
                + " expires_at<=CURRENT_TIMESTAMP(3)")) {
      transactions.executeWithoutResult(
          t -> {
            String user = (String) m.get("userId");
            s.require("SELECT id FROM member WHERE id=? FOR UPDATE", user);
            orderControllerChanges(user);
            s.require("SELECT id FROM room WHERE id=? FOR UPDATE", m.get("roomId"));
            if (s.db.update(
                    "DELETE FROM membership WHERE id=? AND expires_at<=CURRENT_TIMESTAMP(3)",
                    m.get("id"))
                > 0) {
              SystemLines.leave(s,(String)m.get("roomId"),user);
              changed((String) m.get("roomId"));
              after(
                  () ->
                      actors.computeIfPresent(
                          user, (k, a) -> a.member.equals(m.get("id")) ? null : a));
            }
          });
    }
  }

  public void recovery() {
    s.db.update(
        "UPDATE membership SET expires_at=TIMESTAMPADD(SECOND,60,CURRENT_TIMESTAMP(3)) WHERE"
            + " expires_at IS NULL");
  }
}

@RestController
@RequestMapping("/api/v1")
class RoomApi {
  final Rooms rooms;
  final Store s;

  RoomApi(Rooms r, Store s) {
    rooms = r;
    this.s = s;
  }

  @PostMapping("/rooms/{id}/join")
  Object join(
      @PathVariable String id,
      Principal p,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(p.getName(), "join/" + id, key, b, () -> rooms.join(p.getName(), id, b));
  }

  @PostMapping("/rooms/{id}/leave")
  Object leave(
      @PathVariable String id,
      Principal p,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(p.getName(), "leave/" + id, key, b, () -> rooms.leave(p.getName(), id, b));
  }

  @PutMapping("/rooms/{id}/seat")
  Object sit(
      @PathVariable String id,
      Principal p,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(
        p.getName(), "sit/" + id, key, b, () -> rooms.seatChange(p.getName(), id, b, false));
  }

  @DeleteMapping("/rooms/{id}/seat")
  Object stand(
      @PathVariable String id,
      Principal p,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(
        p.getName(), "stand/" + id, key, b, () -> rooms.seatChange(p.getName(), id, b, true));
  }

  @GetMapping("/rooms/{id}/snapshot")
  Object snapshot(@PathVariable String id, Principal p) {
    return rooms.snapshot(p.getName(), id);
  }

  @GetMapping("/rooms/{id}/messages")
  Object messages(
      @PathVariable String id,
      Principal p,
      @RequestParam(defaultValue = "9223372036854775807") long before) {
    rooms.member(p.getName(), id);
    return s.rows(
            "SELECT c.id,c.body AS text,c.user_id AS userId,m.nickname,c.created_at AS createdAt"
                + ", c.room_id<>? AS `system`, k.client_id AS clientMessageId FROM room_chat c JOIN member m ON m.id=c.user_id"
                + " LEFT JOIN chat_command k ON k.chat_id=c.id AND k.room_id=c.room_id AND k.user_id=?"
                + " WHERE c.room_id IN (?,?) AND c.id<? ORDER BY c.id DESC LIMIT 50",
            id,p.getName(), id,SystemLines.key(id,false),
            before)
        .reversed();
  }

  @PostMapping("/session-control/takeover")
  Object takeover(
      Principal p,
      @RequestHeader("Idempotency-Key") String key,
      @RequestBody Map<String, Object> b) {
    return s.command(
        p.getName(),
        "takeover",
        key,
        b,
        () -> {
          var m = rooms.member(p.getName(), str(b, "roomId", 36));
          rooms.orderControllerChanges(p.getName());
          rooms.version(m, b);
          s.db.update(
              "UPDATE membership SET"
                  + " tab_id=?,controller_version=controller_version+1,version=version+1,expires_at=TIMESTAMPADD(SECOND,60,CURRENT_TIMESTAMP(3))"
                  + " WHERE id=?",
              str(b, "tabId", 80),
              m.get("id"));
          var updated = rooms.membership(p.getName());
          rooms.after(() -> rooms.actor(updated));
          return rooms.details(updated, true);
        });
  }

  @org.springframework.context.event.EventListener(
      org.springframework.boot.context.event.ApplicationReadyEvent.class)
  public void restore() {
    rooms.recovery();
  }
}
