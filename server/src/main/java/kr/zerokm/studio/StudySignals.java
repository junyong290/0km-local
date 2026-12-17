package kr.zerokm.studio;

import java.io.IOException;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;

// Send only invalidations, after commit. HTTP still checks membership, returns
// the caller's own view and recovers missed updates after sleep/disconnection.
@Configuration
@EnableWebSocket
class StudySignals extends TextWebSocketHandler implements WebSocketConfigurer {
  private final Store store;
  private final ConcurrentHashMap<WebSocketSession,String> peers=new ConcurrentHashMap<>();
  StudySignals(Store store){this.store=store;}

  @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){
    registry.addHandler(this,"/ws/study/*","/ws/inbox")
        .setAllowedOriginPatterns("http://127.0.0.1:[*]","http://localhost:[*]");
  }
  @Override public void afterConnectionEstablished(WebSocketSession session) throws IOException {
    String path=session.getUri().getPath(),room=path.substring(path.lastIndexOf('/')+1);
    if(path.equals("/ws/inbox") && session.getPrincipal()!=null){
      synchronized(session){
        peers.put(session,"inbox:"+session.getPrincipal().getName());
        session.sendMessage(new TextMessage("joined"));
      }
      return;
    }
    if(session.getPrincipal()==null || store.first(StudyFlights.RIDER,room,session.getPrincipal().getName())==null){
      session.close(CloseStatus.POLICY_VIOLATION);
      return;
    }
    synchronized(session){
      peers.put(session,room);
      session.sendMessage(new TextMessage("joined"));
    }
  }
  @Override public void afterConnectionClosed(WebSocketSession session,CloseStatus status){peers.remove(session);}
  // Deliver invalidations only. Never expose notification content to a stale session.
  @org.springframework.transaction.event.TransactionalEventListener(fallbackExecution=true)
  public void notice(Inbox.Changed event){
    peers.forEach((session,key)->{
      if(!key.equals("inbox:"+event.uid()))return;
      try {
        synchronized(session){if(session.isOpen())session.sendMessage(new TextMessage("refresh"));}
      } catch(IOException|RuntimeException ex){peers.remove(session);}
    });
  }
  void changed(String room){broadcast(room,"refresh");}
  void gameChanged(String room){broadcast(room,"break");}
  private void broadcast(String room,String message){
    peers.forEach((session,id)->{
      if(!room.equals(id))return;
      try{
        synchronized(session){
          if(store.first(StudyFlights.RIDER,id,session.getPrincipal().getName())==null)
            session.close(CloseStatus.POLICY_VIOLATION);
          else if(session.isOpen())session.sendMessage(new TextMessage(message));
        }
      }catch(IOException|IllegalStateException e){peers.remove(session);}
    });
  }
}
