package kr.zerokm.studio;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.messaging.*;
import org.springframework.messaging.converter.MappingJackson2MessageConverter;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.annotation.support.SimpAnnotationMethodMessageHandler;
import org.springframework.messaging.simp.stomp.*;
import org.springframework.messaging.support.*;
import org.springframework.scheduling.annotation.Scheduled;

/** Diagnostic for the shipped room components. No server ports, connections or database. */
public class RoomTimingProbe {
  static final int PARTICIPANTS = 30, WARMUP = 8, SAMPLES = 80;
  static final String ROOM = "diagnostic-room", SENDER = "user-00", PEER = "ws-01";
  static final ObjectMapper JSON = new ObjectMapper();
  volatile Sample active;
  Batch currentBatch; // only the broadcast thread accesses this

  static class Sample {
    final int seq;
    final List<Double> initial;
    final CountDownLatch observed = new CountDownLatch(1);
    volatile long ingress, decoded, guardStart, guardEnd, handlerStart, inputStart, accepted;
    volatile long tickStart, tickEnd, firstSequence, published;
    volatile String failure;
    Batch changed;
    Sample(int seq, List<Double> initial) { this.seq = seq; this.initial = initial; }
  }

  static class Batch {
    long start, encodeStart, encodeEnd, firstHandoff, peerHandoff, returned;
    int recipients;
    byte[] peerPayload;
  }

  static double millis(long start, long end) {
    if (start == 0 || end < start) throw new IllegalStateException("Missing or inverted observation");
    return Math.round((end - start) / 1000.0) / 1000.0;
  }

  class EncodingStore extends Store {
    EncodingStore() { super(null, JSON, null); }
    @Override String encode(Object data) {
      Batch b = currentBatch;
      b.encodeStart = System.nanoTime();
      String encoded = super.encode(data);
      b.encodeEnd = System.nanoTime();
      return encoded;
    }
  }

  class MovingActor extends Rooms.Actor {
    MovingActor(Map<String, Object> metadata, JsonNode layout) { super(metadata, layout); }
    @Override synchronized void input(long next, double dx, double dz) {
      Sample s = active;
      if (s == null) {
        super.input(next, dx, dz);
        return;
      }
      s.inputStart = System.nanoTime();
      super.input(next, dx, dz);
      if (seq != s.seq) throw new IllegalStateException("Input was not accepted");
      s.accepted = System.nanoTime();
    }
    @Override synchronized void tick(long now) {
      Sample s = active;
      List<Double> before = position;
      long began = System.nanoTime();
      super.tick(now);
      long ended = System.nanoTime();
      if (s != null && seq == s.seq && s.tickEnd == 0 && !position.equals(before)) {
        s.tickStart = began;
        s.tickEnd = ended;
      }
    }
  }

  Map<String, Object> metadata(int i) {
    String id = String.format(Locale.ROOT, "%02d", i);
    return Map.of("userId", "user-" + id, "roomId", ROOM, "id", "member-" + id,
        "tabId", "tab-" + id, "controllerVersion", 1L);
  }

  void onHandoff(Message<?> message) {
    long handoff = System.nanoTime();
    Batch b = currentBatch;
    if (b.recipients++ == 0) b.firstHandoff = handoff;
    if (PEER.equals(SimpMessageHeaderAccessor.getSessionId(message.getHeaders()))) {
      b.peerHandoff = handoff;
      b.peerPayload = (byte[]) message.getPayload();
    }
  }

  void broadcast(RoomSocket socket) {
    Batch b = new Batch();
    currentBatch = b;
    b.start = System.nanoTime();
    socket.broadcast();
    b.returned = System.nanoTime();
    // Verify the exact delivered bytes after the timed fan-out has already returned.
    Sample s = active;
    if (s == null || s.changed != null) return;
    try {
      if (b.recipients != PARTICIPANTS || b.peerPayload == null)
        throw new IllegalStateException("Missing outbound handoff");
      JsonNode event = JSON.readTree(b.peerPayload);
      if (!"MOVEMENT_BATCH".equals(event.path("type").asText())
          || !"member-01".equals(event.path("membershipId").asText()))
        throw new IllegalStateException("Wrong envelope or recipient");
      for (JsonNode member : event.path("payload").path("members")) {
        if (!SENDER.equals(member.path("userId").asText()) || member.path("seq").asInt() != s.seq) continue;
        if (s.firstSequence == 0) s.firstSequence = b.peerHandoff;
        JsonNode position = member.path("position");
        double distance = Math.hypot(position.get(0).asDouble() - s.initial.get(0),
            position.get(2).asDouble() - s.initial.get(2));
        if (distance <= .002) return;
        s.changed = b;
        s.published = b.peerHandoff;
        s.observed.countDown();
        return;
      }
    } catch (Exception e) {
      s.failure = e.toString();
      s.observed.countDown();
    }
  }

  Map<String, Double> phases(Sample s) {
    Batch b = s.changed;
    Map<String, Double> m = new LinkedHashMap<>();
    m.put("stompFrameDecode", millis(s.ingress, s.decoded));
    m.put("inboundGuard", millis(s.guardStart, s.guardEnd));
    m.put("guardReturnToHandler", millis(s.guardEnd, s.handlerStart));
    m.put("handlerThroughControlAndInputAcceptance", millis(s.handlerStart, s.accepted));
    m.put("actorInput", millis(s.inputStart, s.accepted));
    m.put("frameStartToAccepted", millis(s.ingress, s.accepted));
    m.put("acceptanceToFirstChangedTickEnd", millis(s.accepted, s.tickEnd));
    m.put("firstChangedActorTickExecution", millis(s.tickStart, s.tickEnd));
    m.put("tickEndToChangedBatchEncodingStart", millis(s.tickEnd, b.encodeStart));
    m.put("batchAssemblyToEncodingStart", millis(b.start, b.encodeStart));
    m.put("jacksonCommonBodyEncoding", millis(b.encodeStart, b.encodeEnd));
    m.put("encodingEndToFirstChannelHandoff", millis(b.encodeEnd, b.firstHandoff));
    m.put("encodingEndToPeerChannelHandoff", millis(b.encodeEnd, b.peerHandoff));
    m.put("encodingEndTo30RecipientReturn", millis(b.encodeEnd, b.returned));
    m.put("batchAssemblyStartTo30RecipientReturn", millis(b.start, b.returned));
    m.put("frameStartToPeerSequenceHandoff", millis(s.ingress, s.firstSequence));
    m.put("frameStartToPeerChangedPositionHandoff", millis(s.ingress, s.published));
    return m;
  }

  static Map<String, Object> percentiles(List<Map<String, Double>> rows) {
    Map<String, Object> result = new LinkedHashMap<>();
    for (String key : rows.get(0).keySet()) {
      double[] x = rows.stream().mapToDouble(r -> r.get(key)).sorted().toArray();
      result.put(key, Map.of("p50", x[(int) Math.ceil(x.length * .50) - 1],
          "p95", x[(int) Math.ceil(x.length * .95) - 1], "p99", x[(int) Math.ceil(x.length * .99) - 1],
          "max", x[x.length - 1]));
    }
    return result;
  }

  void run(Path layoutPath, Path report, String jarHash) throws Exception {
    JsonNode layout = JSON.readTree(layoutPath.toFile());
    Store store = new EncodingStore();
    Rooms rooms = new Rooms(store, null, null, null);
    rooms.versions.put(ROOM, 1L); // already-active room: no database lookup in the hot path
    RoomGuard guard = new RoomGuard(rooms, store);
    MovingActor sender = new MovingActor(metadata(0), layout);
    for (int i = 0; i < PARTICIPANTS; i++) {
      Rooms.Actor a = i == 0 ? sender : new Rooms.Actor(metadata(i), layout);
      a.session = String.format(Locale.ROOT, "ws-%02d", i);
      a.connected = true;
      rooms.actors.put(a.user, a);
      guard.sessions.put(a.session, a);
    }
    ExecutorService worker = Executors.newSingleThreadExecutor();
    ScheduledExecutorService clock = Executors.newScheduledThreadPool(2);
    ExecutorSubscribableChannel inbound = new ExecutorSubscribableChannel(worker);
    ExecutorSubscribableChannel broker = new ExecutorSubscribableChannel();
    broker.subscribe(this::onHandoff);
    SimpMessagingTemplate bus = new SimpMessagingTemplate(broker);
    RoomSocket socket = new RoomSocket(store, rooms, bus);
    inbound.addInterceptor(new ExecutorChannelInterceptor() {
      @Override public Message<?> preSend(Message<?> message, MessageChannel channel) {
        Sample s = active;
        s.guardStart = System.nanoTime();
        Message<?> authorized = guard.preSend(message, channel);
        s.guardEnd = System.nanoTime();
        return authorized;
      }
      @Override public Message<?> beforeHandle(Message<?> message, MessageChannel channel, MessageHandler target) {
        active.handlerStart = System.nanoTime();
        return message;
      }
    });
    List<Map<String, Double>> samples = new ArrayList<>();
    List<Map<String, Object>> raw = new ArrayList<>();
    int sequenceBeforeMotion = 0;
    long tickRate = Rooms.class.getDeclaredMethod("tick").getAnnotation(Scheduled.class).fixedRate();
    long emitRate = RoomSocket.class.getDeclaredMethod("broadcast").getAnnotation(Scheduled.class).fixedRate();
    Instant begin = Instant.now();
    try (GenericApplicationContext context = new GenericApplicationContext()) {
      context.getBeanFactory().registerSingleton("roomSocket", socket);
      context.refresh();
      SimpAnnotationMethodMessageHandler handler = new SimpAnnotationMethodMessageHandler(inbound, broker, bus);
      MappingJackson2MessageConverter converter = new MappingJackson2MessageConverter();
      converter.setObjectMapper(JSON);
      handler.setMessageConverter(converter);
      handler.setApplicationContext(context);
      handler.setDestinationPrefixes(List.of("/app"));
      handler.afterPropertiesSet();
      handler.start();
      if (handler.getHandlerMethods().isEmpty()) throw new IllegalStateException("No registered STOMP handlers");
      clock.scheduleAtFixedRate(rooms::tick, 0, tickRate, TimeUnit.MILLISECONDS);
      clock.scheduleAtFixedRate(() -> broadcast(socket), 37, emitRate, TimeUnit.MILLISECONDS);
      StompDecoder decoder = new StompDecoder();
      double initialX = layout.path("spawn").get(0).asDouble();
      for (int i = 1; i <= WARMUP + SAMPLES; i++) {
        // Vary the phase within the 200 ms production broadcast interval.
        Thread.sleep((i * 73L) % (emitRate - 10));
        Sample s;
        synchronized (sender) { s = new Sample(i * 2, List.copyOf(sender.position)); }
        active = s;
        String body = JSON.writeValueAsString(Map.of("roomId", ROOM, "tabId", "tab-00",
            "controllerVersion", 1, "seq", s.seq, "dx", s.initial.get(0) < initialX ? .45 : -.45, "dz", 0));
        byte[] frame = ("SEND\ndestination:/app/rooms/move\ncontent-type:application/json\n\n" + body + "\0")
            .getBytes(StandardCharsets.UTF_8);
        s.ingress = System.nanoTime();
        Message<byte[]> decoded = decoder.decode(ByteBuffer.wrap(frame)).get(0);
        s.decoded = System.nanoTime();
        // Supply the fixture's established session just as StompSubProtocolHandler does.
        StompHeaderAccessor h = StompHeaderAccessor.wrap(decoded);
        h.setSessionId(sender.session); h.setSessionAttributes(new java.util.HashMap<>());
        h.setUser(() -> sender.user); h.setLeaveMutable(true);
        inbound.send(MessageBuilder.createMessage(decoded.getPayload(), h.getMessageHeaders()));
        if (!s.observed.await(6, TimeUnit.SECONDS) || s.failure != null)
          throw new IllegalStateException("No matching changed position for seq " + i + ", error=" + s.failure);
        if (i > WARMUP) {
          Map<String, Double> phases = phases(s);
          samples.add(phases);
          if (s.firstSequence < s.published) sequenceBeforeMotion++;
          raw.add(Map.of("seq", s.seq, "changedBatchRecipients", s.changed.recipients, "milliseconds", phases));
        }
        active = null;
        // Quiesce the previous input before measuring another one. A position
        // change on the next seq must come from the next command's own tick.
        sender.input(s.seq + 1, 0, 0);
      }
      handler.stop();
    } finally {
      clock.shutdownNow(); worker.shutdownNow();
    }
    Map<String, Object> doc = new LinkedHashMap<>();
    doc.put("startedAt", begin.toString()); doc.put("endedAt", Instant.now().toString());
    doc.put("packagedJarSha256", jarHash); doc.put("layout", layout.path("slug").asText());
    doc.put("javaVersion", System.getProperty("java.runtime.version"));
    doc.put("timingClock", "System.nanoTime, one JVM; nearest-rank percentiles in milliseconds");
    doc.put("participants", PARTICIPANTS); doc.put("movingParticipants", 1);
    doc.put("tickPeriodMs", tickRate); doc.put("broadcastPeriodMs", emitRate);
    doc.put("initialBroadcastPhaseMs", 37); doc.put("discardedWarmup", WARMUP); doc.put("samples", SAMPLES);
    doc.put("sequenceHandedOffBeforeChangedPosition", sequenceBeforeMotion);
    doc.put("endBoundary", "SimpMessagingTemplate broker-channel subscriber, serialized peer session envelope");
    doc.put("scope", "In-memory established sessions, real STOMP decoder, guard, async annotation dispatcher, RoomSocket, Actor, scheduler callbacks, Jackson and SimpMessagingTemplate. No network, database, broker routing, outbound executor, browser or authentication handshake.");
    doc.put("milliseconds", percentiles(samples)); doc.put("traces", raw);
    Files.createDirectories(report.toAbsolutePath().getParent());
    Files.writeString(report, JSON.writerWithDefaultPrettyPrinter().writeValueAsString(doc) + "\n");
    System.out.println("Verified " + SAMPLES + " changed-position traces across " + PARTICIPANTS + " envelopes per broadcast.");
  }

  public static void main(String[] args) throws Exception {
    new RoomTimingProbe().run(Path.of(args[0]), Path.of(args[1]), args[2]);
  }
}
