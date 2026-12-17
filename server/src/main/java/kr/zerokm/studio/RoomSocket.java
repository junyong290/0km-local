package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;

import java.security.Principal;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.*;
import org.springframework.messaging.handler.annotation.*;
import org.springframework.messaging.simp.*;
import org.springframework.messaging.simp.config.*;
import org.springframework.messaging.simp.stomp.*;
import org.springframework.messaging.support.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

@Configuration
@EnableWebSocketMessageBroker
class WireConfig implements WebSocketMessageBrokerConfigurer {
  @org.springframework.beans.factory.annotation.Value("${ZKM_STUDY_PUBLIC_ORIGIN:${VITE_STUDY_PUBLIC_ORIGIN:}}")
  String publicOrigin="";
  final RoomGuard guard;
  final RoomDelivery delivery;

  WireConfig(RoomGuard guard, RoomDelivery delivery) {
    this.guard = guard;
    this.delivery = delivery;
  }

  public void configureMessageBroker(MessageBrokerRegistry broker) {
    broker.setApplicationDestinationPrefixes("/app");
    broker.enableSimpleBroker("/queue");
    broker.setUserDestinationPrefix("/user");
  }

  public void registerStompEndpoints(StompEndpointRegistry registry) {
    var origins=new ArrayList<>(List.of("http://127.0.0.1:[*]", "http://localhost:[*]"));
    String approved=StudyInvites.publicOrigin(publicOrigin);
    if(!approved.isEmpty())origins.add(approved);
    registry.addEndpoint("/ws").setAllowedOriginPatterns(origins.toArray(String[]::new));
  }

  public void configureClientInboundChannel(ChannelRegistration r) {
    r.interceptors(guard);
  }

  public void configureClientOutboundChannel(ChannelRegistration registration) {
    registration.interceptors(delivery);
  }
}

@Component
class RoomGuard implements ChannelInterceptor {
  final Rooms rooms;
  final Store s;
  final ConcurrentMap<String, Rooms.Actor> sessions = new ConcurrentHashMap<>();
  final ConcurrentMap<String, Rooms.Actor> pendingDisconnects = new ConcurrentHashMap<>();
  private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(RoomGuard.class);

  RoomGuard(Rooms rooms, Store s) {
    this.rooms = rooms;
    this.s = s;
  }

  public Message<?> preSend(Message<?> msg, MessageChannel ch) {
    var h = MessageHeaderAccessor.getAccessor(msg, StompHeaderAccessor.class);
    if (h == null || h.getCommand() == null) return msg;
    var command = h.getCommand();
    if (command == StompCommand.DISCONNECT || command == StompCommand.UNSUBSCRIBE) return msg;
    Principal p = h.getUser();
    if (p == null) throw new Fault(401, "AUTH_REQUIRED");
    String ws = h.getSessionId();
    if (command == StompCommand.CONNECT) {
      s.tx.executeWithoutResult(
          status -> {
            s.require("SELECT id FROM member WHERE id=? FOR UPDATE", p.getName());
            rooms.orderControllerChanges(p.getName());
            var m = rooms.membership(p.getName());
            if (m == null) throw new Fault(403, "NOT_A_MEMBER");
            if (s.first(
                    "SELECT id FROM membership WHERE id=? AND expires_at<=CURRENT_TIMESTAMP(3)",
                    m.get("id"))
                != null) throw new Fault(403, "MEMBERSHIP_EXPIRED");
            if (!Objects.equals(m.get("tabId"), h.getFirstNativeHeader("tabId"))
                || !String.valueOf(m.get("controllerVersion")).equals(h.getFirstNativeHeader("controllerVersion")))
              throw new Fault(409, "CONTROL_REVOKED");
            s.db.update(
                "UPDATE membership SET expires_at=NULL WHERE id=? AND controller_version=?",
                m.get("id"), m.get("controllerVersion"));
            rooms.after(() -> {
              var a = rooms.actor(m);
              synchronized (a) {
                a.session = ws;
                a.compactMovement = "rows-1".equals(h.getFirstNativeHeader("movement-format"));
                a.connected = true;
                a.seq = -1;
                a.signalSeq = -1;
                a.signalAt = 0;
                a.indicating = false;
                a.movementVersion = Rooms.movementClock.incrementAndGet();
                sessions.put(ws, a);
              }
            });
          });
      return msg;
    }
    var a = sessions.get(ws);
    if (a == null || rooms.actors.get(p.getName()) != a || !ws.equals(a.session))
      throw new Fault(409, "CONTROL_REVOKED");
    if (command == StompCommand.SUBSCRIBE && "/user/queue/room-events".equals(h.getDestination()))
      return msg;
    if (command == StompCommand.SEND
        && Set.of("/app/rooms/move", "/app/rooms/chat", "/app/rooms/activity").contains(h.getDestination())) return msg;
    throw new Fault(403, "FORBIDDEN");
  }

  @EventListener
  public void disconnected(SessionDisconnectEvent e) {
    String ws = e.getSessionId();
    var a = sessions.remove(ws);
    if (a != null) closeOrRetry(ws, a);
  }

  @Scheduled(fixedDelay = 2000)
  public void retryDisconnects() {
    pendingDisconnects.forEach((ws, actor) -> {
      if (pendingDisconnects.remove(ws, actor)) closeOrRetry(ws, actor);
    });
  }

  private void closeOrRetry(String ws, Rooms.Actor a) {
    try {
      persistDisconnect(ws, a);
    } catch (org.springframework.dao.DataAccessException | org.springframework.transaction.TransactionException unavailable) {
      pendingDisconnects.put(ws, a);
      log.warn("Room disconnect lease update deferred ({})", unavailable.getClass().getSimpleName());
    }
  }

  private void persistDisconnect(String ws, Rooms.Actor a) {
    s.tx.executeWithoutResult(status -> {
      // CONNECT, takeover and room commands take this user's row before touching the actor.
      s.require("SELECT id FROM member WHERE id=? FOR UPDATE", a.user);
      rooms.orderControllerChanges(a.user);
      synchronized (a) {
        if (!ws.equals(a.session)) return;
      }
      s.db.update(
          "UPDATE membership SET expires_at=TIMESTAMPADD(SECOND,60,CURRENT_TIMESTAMP(3)) WHERE id=?"
              + " AND controller_version=?",
          a.member,
          a.control);
      rooms.after(() -> {
        synchronized (a) {
          if (!ws.equals(a.session)) return;
          a.connected = false;
          a.session = null;
          a.dx = 0;
          a.dz = 0;
        }
      });
    });
  }
}

@Controller
class RoomSocket {
  final Store s;
  final Rooms rooms;
  final SimpMessagingTemplate bus;

  RoomSocket(Store s, Rooms rooms, SimpMessagingTemplate bus) {
    this.s = s;
    this.rooms = rooms;
    this.bus = bus;
  }

  Rooms.Actor checked(Principal p, Map<String, Object> b, String ws) {
    var a = rooms.actors.get(p.getName());
    if (a == null
        || !ws.equals(a.session)
        || !a.room.equals(b.get("roomId"))
        || !a.tab.equals(b.get("tabId"))
        || a.control != number(b, "controllerVersion")) throw new Fault(409, "CONTROL_REVOKED");
    return a;
  }

  @MessageMapping("/rooms/move")
  public void move(
      Principal p, @Headers Map<String, Object> headers, @Payload Map<String, Object> b) {
    var a = checked(p, b, (String) headers.get("simpSessionId"));
    if (!(b.get("dx") instanceof Number x) || !(b.get("dz") instanceof Number z))
      throw new Fault(422, "INVALID_PATH");
    synchronized (a) {
      if (rooms.actors.get(p.getName()) != a || !Objects.equals(a.session, headers.get("simpSessionId")))
        throw new Fault(409, "CONTROL_REVOKED");
      long seq=number(b,"seq");
      if(seq<=a.seq || a.seat!=null)return;
      Double yaw=b.get("yaw") instanceof Number n?n.doubleValue():null;
      if(yaw!=null && (!Double.isFinite(yaw)||Math.abs(yaw)>Math.PI+.001))throw new Fault(422,"INVALID_PATH");
      a.movement(seq, x.doubleValue(), z.doubleValue(), Boolean.TRUE.equals(b.get("run")), Boolean.TRUE.equals(b.get("jump")));
      if(yaw!=null)a.yaw=yaw;
    }
  }

  // No drafts, nickname, or user-selected destinations on the wire. Each
  // indicator expires locally even if the last "clear" frame is lost.
  @MessageMapping("/rooms/activity")
  public void activity(Principal p, @Headers Map<String, Object> h, @Payload Map<String, Object> b) {
    String ws = (String) h.get("simpSessionId");
    var a = checked(p, b, ws);
    long serial = number(b, "serial"), now = System.currentTimeMillis();
    String state = str(b, "activity", 12);
    if (!Set.of("TYPING", "AWAY", "GAME", "CLEAR").contains(state)) return;
    synchronized (a) {
      if (!ws.equals(a.session) || rooms.actors.get(a.user) != a || serial <= a.signalSeq) return;
      a.signalSeq = serial;
      if ("CLEAR".equals(state)) {
        if (!a.indicating) return;
      } else {
        if (now - a.signalAt < 250) return;
        a.signalAt = now;
      }
      a.indicating = !"CLEAR".equals(state);
    }
    send(a.room, "ACTIVITY", obj("userId", a.user, "senderMembership", a.member,
        "activity", state), version(a.room));
  }

  @MessageMapping("/rooms/chat")
  public void chat(
      Principal p, @Headers Map<String, Object> headers, @Payload Map<String, Object> b) {
    var a = checked(p, b, (String) headers.get("simpSessionId"));
    String text = str(b, "text", 500);
    String clientId = b.containsKey("clientMessageId") ? str(b, "clientMessageId", 80) : s.id();
    long now = System.currentTimeMillis();
    record Posted(long id, String nickname) {}
    Posted posted =
        s.tx.execute(
            status -> {
              s.require("SELECT id FROM member WHERE id=? FOR UPDATE", a.user);
              rooms.orderControllerChanges(a.user);
              var member = rooms.member(a.user, a.room);
              rooms.control(member, b);
              synchronized (a) {
                if (rooms.actors.get(a.user) != a || !Objects.equals(a.session, headers.get("simpSessionId")))
                  throw new Fault(409, "CONTROL_REVOKED");
              }
              var prior =
                  s.first(
                      "SELECT c.body FROM chat_command k JOIN room_chat c ON c.id=k.chat_id WHERE"
                          + " k.user_id=? AND k.room_id=? AND k.client_id=?",
                      a.user,
                      a.room,
                      clientId);
              if (prior != null) {
                if (!text.equals(prior.get("body"))) throw new Fault(409, "IDEMPOTENCY_CONFLICT");
                return null;
              }
              synchronized (a) {
                if (now - a.lastChatMs < 500) throw new Fault(429, "RATE_LIMITED");
              }
              s.db.update(
                  "INSERT INTO room_chat(room_id,user_id,body) VALUES(?,?,?)",
                  a.room,
                  a.user,
                  text);
              long id = s.db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
              s.db.update("INSERT INTO chat_command VALUES(?,?,?,?)", a.user, a.room, clientId, id);
              rooms.after(() -> { synchronized (a) { a.lastChatMs = now; } });
              return new Posted(id, (String) member.get("nickname"));
            });
    if (posted != null)
      send(
          a.room,
          "CHAT",
          obj("userId", a.user, "nickname", posted.nickname(), "senderMembership", a.member,
              "text", text, "messageId", posted.id(), "clientMessageId", clientId),
          version(a.room));
  }

  long version(String room) {
    return rooms.eventVersion(room);
  }

  @org.springframework.context.event.EventListener
  public void notifySeat(Rooms.SeatChanged change) {
    send(change.room(), "SEAT_CHANGED", obj("member", change.member(), "committedMs", change.committedMs()), change.version());
  }

  @org.springframework.transaction.event.TransactionalEventListener
  public void systemLine(SystemLines.Posted line){
    send(line.room(),"CHAT",line.payload(),version(line.room()));
  }

  void send(String room, String type, Object payload, long version) {
    deliver(room, type, version, () -> payload, null);
  }

  // Encode at most once per negotiated format. Both variants carry a complete
  // snapshot with the same event ID, timestamp, precision and ordering metadata.
  void deliver(String room, String type, long version,
      java.util.function.Supplier<Object> standard, Object rows) {
    String id = UUID.randomUUID().toString(), time = Instant.now().toString();
    Map<Boolean, byte[]> encoded = new HashMap<>();
    for (var a : rooms.actors.values()) {
      final String current;
      final boolean compact;
      synchronized (a) {
        current = a.connected && a.room.equals(room) ? a.session : null;
        compact = rows != null && a.compactMovement;
      }
      if (current != null) {
        byte[] shared = encoded.computeIfAbsent(compact, shortForm -> {
          String json = s.encode(obj("type", type, "requestId", id, "roomId", room,
              "roomVersion", version, "serverTime", time, "payload", shortForm ? rows : standard.get()));
          return json.substring(0, json.length() - 1).getBytes(java.nio.charset.StandardCharsets.UTF_8);
        });
        var headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        headers.setSessionId(current);
        headers.setHeader(RoomDelivery.KIND, "MOVEMENT_BATCH".equals(type) ? RoomDelivery.SNAPSHOT : RoomDelivery.RELIABLE);
        headers.setLeaveMutable(true);
        byte[] suffix =
            (",\"membershipId\":\"" + a.member + "\"}")
                .getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        byte[] body = Arrays.copyOf(shared, shared.length + suffix.length);
        System.arraycopy(suffix, 0, body, shared.length, suffix.length);
        headers.setContentType(org.springframework.util.MimeTypeUtils.APPLICATION_JSON);
        headers.setDestination("/user/" + a.user + "/queue/room-events");
        bus.send(MessageBuilder.createMessage(body, headers.getMessageHeaders()));
      }
    }
  }

  @Scheduled(fixedRate = 200)
  public void broadcast() {
    Map<String, List<Object[]>> updates = new HashMap<>();
    for (var a : rooms.actors.values())
      synchronized (a) {
        updates.computeIfAbsent(a.room, k -> new ArrayList<>()).add(new Object[]{
            a.user, a.member, a.position, a.seq, a.movementVersion, a.seatVersion, a.seat, a.yaw, a.run && System.currentTimeMillis()-a.lastInput<250, a.jump(System.currentTimeMillis())});
      }
    updates.forEach((room, members) -> deliver(room, "MOVEMENT_BATCH", version(room),
        () -> obj("members", members.stream().map(RoomSocket::expandMovement).toList()),
        obj("rows1", members)));
  }

  static Map<String, Object> expandMovement(Object[] row) {
    var result = obj("userId", row[0], "membershipId", row[1], "position", row[2], "seq", row[3],
        "movementVersion", row[4], "seatVersion", row[5], "seatId", row[6],"yaw",row.length>7?row[7]:null);
    if(row.length>9){result.put("run",row[8]);result.put("jump",row[9]);}
    return result;
  }
}
