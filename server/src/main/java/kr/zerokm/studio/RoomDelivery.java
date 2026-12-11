package kr.zerokm.studio;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.LongAdder;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.support.ExecutorChannelInterceptor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** The next full position snapshot supersedes any skipped tick for the same recipient. */
@Component
class RoomDelivery implements ExecutorChannelInterceptor {
  static final String KIND = "studioRoomDelivery";
  static final String SNAPSHOT = "snapshot";
  static final String RELIABLE = "reliable";
  private static final Logger log = LoggerFactory.getLogger(RoomDelivery.class);
  private final ConcurrentMap<String, Integer> outstanding = new ConcurrentHashMap<>();
  private final LongAdder skippedSnapshots = new LongAdder();

  @Override
  public Message<?> preSend(Message<?> message, MessageChannel channel) {
    Object kind = message.getHeaders().get(KIND);
    String session = SimpMessageHeaderAccessor.getSessionId(message.getHeaders());
    if (session == null || kind == null) return message;
    if (SNAPSHOT.equals(kind)) {
      if (outstanding.putIfAbsent(session, 1) != null) {
        skippedSnapshots.increment();
        return null;
      }
    } else {
      outstanding.merge(session, 1, Integer::sum);
    }
    return message;
  }

  @Override
  public void afterMessageHandled(Message<?> message, MessageChannel channel, MessageHandler handler, Exception failure) {
    release(message);
  }

  @Override
  public void afterSendCompletion(Message<?> message, MessageChannel channel, boolean sent, Exception failure) {
    if (!sent && failure != null) release(message);
  }

  private void release(Message<?> message) {
    if (!message.getHeaders().containsKey(KIND)) return;
    String session = SimpMessageHeaderAccessor.getSessionId(message.getHeaders());
    if (session != null) outstanding.computeIfPresent(session, (key, count) -> count == 1 ? null : count - 1);
  }

  @Scheduled(fixedDelay = 60000)
  void reportSkippedSnapshots() {
    long skipped = skippedSnapshots.sumThenReset();
    if (skipped > 0) log.info("Superseded {} position updates for busy recipient connections", skipped);
  }
}
