package kr.zerokm.studio;

import static kr.zerokm.studio.Store.*;
import java.security.Principal;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;

// Ephemeral rounds are scoped to a verified membership or journey, never a
// client-supplied room name. Only completed scores go to the durable journal.
@RestController
@RequestMapping("/api/v1/break")
class BreakGames {
  final Store db;
  final Focus focus;
  final RoomSocket rooms;
  final StudySignals flights;
  final Map<String,Table> tables=new HashMap<>();
  final Map<String,Table> playing=new HashMap<>();
  final Random random=new java.security.SecureRandom();
  static final List<String> WORDS=List.of("비행기","구름","커피","여행 가방","고양이","나무","우산","시계","산","강아지","기차","모자","책","피자","태양","눈사람","바다","자전거","연필","별","풍선","유리컵","물고기","꽃");
  static final int GRACE=750, DURATION=20000, CAPACITY=8, ONLINE_MS=7000;

  BreakGames(Store db,Focus focus,RoomSocket rooms,StudySignals flights){
    this.db=db;this.focus=focus;this.rooms=rooms;this.flights=flights;
  }
  record Place(String uid,String scope,String key,String tab,String name,String avatar,String outfit){}
  Place place(String uid,String key,String tab){
    String room=null;
    if(!tab.isEmpty()){
      var row=db.first("SELECT room_id AS room FROM membership WHERE id=? AND user_id=? AND tab_id=? AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP(3))",key,uid,tab);
      if(row!=null)room="room:"+row.get("room");
    }else{
      var row=db.first("""
        SELECT p.flight_id AS party FROM journey j LEFT JOIN study_passenger p
        ON p.journey_id=j.id AND p.user_id=j.user_id
        WHERE j.id=? AND j.user_id=? AND j.state='ACTIVE' AND j.end_ms>?
        """,key,uid,System.currentTimeMillis());
      if(row!=null)room=row.get("party")==null?"solo:"+key:"party:"+row.get("party");
    }
    if(room==null)throw new Fault(403,"BREAK_ACCESS");
    var member=db.require("""
      SELECT m.nickname, CAST(o.outfit AS CHAR) AS outfit, JSON_UNQUOTE(JSON_EXTRACT(o.outfit,'$.kind')) AS kind
      FROM member m LEFT JOIN atlas_outfit o ON o.user_id=m.id WHERE m.id=?
      """,uid);
    return new Place(uid,room,key,tab,(String)member.get("nickname"),(String)member.get("kind"),(String)member.get("outfit"));
  }

  static final class Player {
    Place place;
    Map<String,Object> outfit;
    final String id=UUID.randomUUID().toString().substring(0,12);
    long seen,seq,lastMessage;
    boolean ready,record;
    int last=-1000, total,solves;
    BreakBoard board;
    String paused;
    final List<Map<String,Object>> results=new ArrayList<>();
    Player(Place p,long now){place=p;seen=now;}
    void reset(){total=solves=0;ready=record=false;results.clear();board=null;}
  }
  static final class Table {
    final String id=UUID.randomUUID().toString(),scope,mode,code;
    final boolean group;
    final LinkedHashMap<String,Player> seats=new LinkedHashMap<>();
    final List<String> order=new ArrayList<>(),turns=new ArrayList<>();
    String host,run="",phase="lobby",word="";
    int round,correct,inkVersion,finishedTurns;
    long start,end,finish,drawTime,played,created;
    List<String> options=List.of();
    final Map<String,Long> solved=new HashMap<>();
    final List<Map<String,Object>> ink=new ArrayList<>();
    final Deque<Map<String,Object>> messages=new ArrayDeque<>();
    Table(String game,boolean group,Place p,long now,String code){
      this.code=code;scope=p.scope;mode=game;this.group=group;host=p.uid;created=now;
    }
    boolean drawing(){return mode.equals("draw");}
    boolean challenge(){return mode.equals("trio");}
    boolean endless(){return !group&&(mode.equals("tower")||mode.equals("blocks"));}
    String game(){return order.isEmpty()?mode:order.get(round);}
    String artist(){return drawing()&&!turns.isEmpty()?turns.get(round):"";}
    boolean running(){return phase.equals("play")||phase.equals("between");}
  }

  void notifyScope(String scope){
    if(scope.startsWith("room:"))rooms.send(scope.substring(5),"BREAK",Map.of(),0);
    if(scope.startsWith("party:"))flights.gameChanged(scope.substring(6));
  }
  Table byCode(String scope,String code){
    for(var t:tables.values())if(t.group&&t.scope.equals(scope)&&t.code.equals(code))return t;
    return null;
  }
  String newCode(String scope){
    String code;
    do{code=Integer.toString(random.nextInt(100000,1000000));}while(byCode(scope,code)!=null);
    return code;
  }
  // The code only selects an existing table inside a verified room or flight.
  Table target(Place place,Map<String,Object> body){
    Table t=body.containsKey("code")?byCode(place.scope,str(body,"code",6)):tables.get(str(body,"match",36));
    if(t==null||!t.group||!t.scope.equals(place.scope))throw new Fault(404,"BREAK_GONE");
    return t;
  }
  void line(Table t,Player p,String text,long now,String clientId){
    t.messages.addLast(obj("id",UUID.randomUUID().toString(),"author",p.id,"name",p.place.name,"text",text,
      "at",now,"system",clientId==null,"clientId",clientId));
    if(t.messages.size()>48)t.messages.removeFirst();
  }
  void chat(Table t,Player p,Map<String,Object> body,long now){
    if(!t.group||!t.phase.equals("lobby"))throw new Fault(409,"BREAK_STARTED");
    String clientId=str(body,"clientId",64);
    if(t.messages.stream().anyMatch(m->p.id.equals(m.get("author"))&&clientId.equals(m.get("clientId"))))return;
    if(now-p.lastMessage<450)throw new Fault(429,"BREAK_CHAT_RATE");
    String text=str(body,"text",300).replaceAll("[\\p{Cntrl}&&[^\\n]]","").strip();
    if(text.isBlank())throw new Fault(422,"VALIDATION_FAILED");
    p.lastMessage=now;
    line(t,p,text,now,clientId);
  }
  void bind(Player p,Place place){
    p.place=place;
    p.outfit=place.outfit==null?null:db.decode(place.outfit);
  }
  void add(Table table,Place place,long now){
    var p=new Player(place,now);
    bind(p,place);
    if(table.group)line(table,p,place.name+"님이 입장했어요.",now,null);
    p.ready=place.uid.equals(table.host);
    table.seats.put(place.uid,p);playing.put(place.uid,table);
  }
  void leave(Table table,String uid,long now){
    Player p=table.seats.remove(uid);
    if(p==null)return;
    playing.remove(uid,table);
    if(table.seats.isEmpty()){tables.remove(table.id);return;}
    if(table.group)line(table,p,p.place.name+"님이 나갔어요.",now,null);
    if(table.host.equals(uid)){
      table.host=table.seats.firstEntry().getKey();
      var next=table.seats.get(table.host);
      next.ready=true;
      line(table,next,next.place.name+"님이 방장이 되었어요.",now,null);
    }
    if(table.drawing()&&table.running()&&table.seats.size()<2){
      table.phase="done";table.finish=now;
    }
  }
  // Lock in one order, as with existing focus commands. Merely browsing a menu
  // or waiting in an unstarted lobby does not touch focus intervals.
  void start(Table table,long now){
    if(!table.phase.equals("lobby"))throw new Fault(409,"BREAK_STARTED");
    var ready=table.seats.values().stream().sorted(Comparator.comparing(p->p.place.uid)).toList();
    if(table.group&&(ready.size()<2||ready.stream().anyMatch(p->!p.ready||now-p.seen>=ONLINE_MS)))
      throw new Fault(409,"BREAK_READY");
    var paused=new HashMap<String,String>();
    db.tx.executeWithoutResult(status->{
      for(var p:ready){
        var v=p.place;
        db.require("SELECT id FROM member WHERE id=? FOR UPDATE",v.uid);
        if(!place(v.uid,v.key,v.tab).scope.equals(table.scope))throw new Fault(403,"BREAK_ACCESS");
        var f=focus.active(v.uid);
        if(f!=null&&"FOCUS".equals(f.get("state"))){
          String id=(String)f.get("id");
          focus.change(v.uid,id,"pause",obj("expectedVersion",f.get("version")));
          paused.put(v.uid,id);
        }
      }
    });
    for(var p:ready)if(paused.containsKey(p.place.uid))p.paused=paused.get(p.place.uid);
    table.run=db.id();table.round=0;table.order.clear();table.turns.clear();
    table.correct=table.finishedTurns=0;table.played=0;
    if(table.challenge()){
      var all=new ArrayList<>(BreakBoard.GAMES);Collections.shuffle(all,random);
      table.order.addAll(all.subList(0,3));
    }else if(table.drawing()){
      table.turns.addAll(table.seats.keySet());
      table.order.addAll(Collections.nCopies(table.turns.size(),"draw"));
    }else table.order.add(table.mode);
    begin(table,System.currentTimeMillis()+3000);
  }
  void begin(Table t,long start){
    t.start=start;t.phase="play";
    t.end=t.endless()?0:start+DURATION;
    long seed=random.nextLong();
    for(var p:t.seats.values()){
      p.last=-1000;p.seq=0;
      p.board=t.drawing()?null:new BreakBoard(t.game(),seed,!t.endless());
    }
    if(t.drawing()){
      var words=new ArrayList<>(WORDS);Collections.shuffle(words,random);
      t.options=List.copyOf(words.subList(0,3));t.word="";t.ink.clear();t.inkVersion++;
      t.solved.clear();t.drawTime=start+5000;t.end=t.drawTime+45000;
    }
  }
  void choose(Table t,int i,long now){
    t.word=t.options.get(i);t.drawTime=now;t.end=now+45000;
  }

  void ink(Table t,Map<String,Object> e){
    int action=(int)Math.clamp(number(e,"key"),-1,9);
    if(action==8){t.ink.clear();t.inkVersion++;return;}
    if(action==7){
      if(!t.ink.isEmpty()){
        Object last=t.ink.getLast().get("stroke");
        while(!t.ink.isEmpty()&&last.equals(t.ink.getLast().get("stroke")))t.ink.removeLast();
        t.inkVersion++;
      }
      return;
    }
    if(action<0||action>6||t.ink.size()>=800)return;
    t.ink.add(obj("points",BreakBoard.points(e.get("points"),64),"color",action,
      "size",Math.clamp(number(e,"size"),3,48),"stroke",number(e,"stroke")));
  }
  void draw(Table t,Player p,Map<String,Object> e,long now){
    String uid=p.place.uid;
    if(uid.equals(t.artist())){
      if(t.word.isEmpty()){
        long choice=number(e,"key");
        if(choice>=0&&choice<3)choose(t,(int)choice,now);
      }else if(!t.group&&number(e,"key")==9)t.end=now;
      else ink(t,e);
    }else if(!t.word.isEmpty()&&!t.solved.containsKey(uid)){
      String guess=str(e,"guess",40).replaceAll("\\s+","");
      if(!guess.equals(t.word.replace(" ","")))return;
      long elapsed=Math.max(0,now-t.drawTime);
      t.solved.put(uid,elapsed);
      p.total+=100+(int)Math.max(0,45-elapsed/1000);p.solves++;
      var artist=t.seats.get(t.artist());
      if(artist!=null)artist.total+=60;
      if(t.solved.size()==1)t.correct++;
      if(t.solved.size()>=t.seats.size()-1)t.end=now;
    }
  }
  // Inputs are elapsed milliseconds, never points. Bound backdating and use
  // monotonically increasing per-round IDs so a lost response can be retried.
  void inputs(Table t,Player p,Map<String,Object> b,long now){
    if(!t.phase.equals("play")||now<t.start||!t.run.equals(b.get("run"))||
       number(b,"round")!=t.round||!(b.get("events") instanceof List<?> events))return;
    if(events.size()>20)throw new Fault(422,"BREAK_RATE");
    for(Object item:events){
      if(!(item instanceof Map<?,?>))throw new Fault(422,"BAD_EVENT");
      @SuppressWarnings("unchecked") var e=(Map<String,Object>)item;
      long seq=number(e,"n"),ms=number(e,"at");
      if(seq!=p.seq+1)continue;
      p.seq=seq;
      int gap=t.drawing()?(t.artist().equals(p.place.uid)?14:240):t.game().equals("blocks")?34:75;
      if(ms<0||ms>Integer.MAX_VALUE||ms-p.last<gap||t.start+ms>now+80||now-(t.start+ms)>GRACE||
          t.end>0&&t.start+ms>=t.end)continue;
      if(t.game().equals("tower")&&e.containsKey("frameAt")){
        long frame=number(e,"frameAt");
        if(frame<0||frame>ms||now-t.start-frame>GRACE)continue;
      }
      p.last=(int)ms;
      if(t.drawing())draw(t,p,e,Math.min(now,t.end));
      else p.board.input(e,(int)ms);
    }
  }

  void finish(Table t,long now){
    for(var p:t.seats.values()){
      if(!t.drawing()){
        var board=p.board;
        if(t.game().equals("blocks"))board.gravity(t.endless()?(int)(now-t.start):DURATION);
        int points=t.challenge()?board.score():board.raw;
        p.total+=points;
        p.results.add(obj("game",t.game(),"points",points,"raw",board.raw,"hits",board.hits,
          "misses",board.misses,"combo",board.bestCombo,"traps",board.traps,"perfect",board.perfect,"holds",board.holds));
      }
    }
    if(t.drawing()){
      t.played+=Math.max(0,t.end-t.drawTime);t.finishedTurns++;
      for(var p:t.seats.values()){
        p.results.add(obj("game","draw","points",p.total,"word",t.word,
          "hits",t.solved.size(),"seconds",Math.max(0,t.end-t.drawTime)/1000.0));
      }
    }
    if(t.round+1<t.order.size()){
      t.phase="between";t.finish=now+1700;return;
    }
    t.finish=now;t.phase="done";
    save(t,now);
  }
  static String recordKey(String mode){
    return switch(mode){
      case "mole","blocks","tower","trio" -> mode+":v2";
      default -> mode;
    };
  }
  void save(Table t,long now){
    db.tx.executeWithoutResult(tx->{
      for(var p:t.seats.values()){
        int pts=t.drawing()&&t.turns.size()==2?t.correct:p.total;
        String version=recordKey(t.mode);
        Integer previous=t.group||t.drawing()?null:db.db.queryForObject(
          "SELECT MAX(points) FROM break_result WHERE user_id=? AND game=? AND shared=FALSE",
          Integer.class,p.place.uid,version);
        int inserted=db.db.update("INSERT IGNORE INTO break_result(run_id,user_id,game,shared,points,finished_ms) VALUES(?,?,?,?,?,?)",
          t.run,p.place.uid,version,t.group,pts,now);
        p.record=inserted==1&&previous!=null&&pts>previous;
      }
    });
  }
  void advance(Table t,long now){
    if(t.phase.equals("between")&&now>=t.finish){
      t.round++;begin(t,t.finish+3000);
    }
    if(!t.phase.equals("play")||now<t.start)return;
    if(t.drawing()){
      Player artist=t.seats.get(t.artist());
      if(artist==null||now-artist.seen>12000){
        t.end=now;finish(t,now);return;
      }
      if(t.word.isEmpty()&&now>=t.drawTime)choose(t,0,t.drawTime);
      if(!t.word.isEmpty()&&t.group&&t.solved.keySet().containsAll(
          t.seats.keySet().stream().filter(u->!u.equals(t.artist())).toList()))t.end=Math.min(now,t.end);
    }
    if(t.endless()){
      var board=t.seats.firstEntry().getValue().board;
      if(t.game().equals("blocks"))board.gravity((int)(now-t.start));
      if(board.over)finish(t,now);
    }else if(now>=t.end+(t.drawing()?0:GRACE))finish(t,now);
  }

  @Scheduled(fixedDelay=350)
  synchronized void tick(){
    long now=System.currentTimeMillis();
    for(var t:List.copyOf(tables.values())){
      for(var p:List.copyOf(t.seats.values())){
        if(t.phase.equals("lobby")&&now-p.seen>=ONLINE_MS&&!t.host.equals(p.place.uid))p.ready=false;
        if(now-p.seen>(t.phase.equals("lobby")?30000:90000))leave(t,p.place.uid,now);
      }
      if(!t.seats.isEmpty())advance(t,now);
    }
  }
  Map<String,Object> view(Table t,Player self,long now,Map<String,Object> req){
    boolean lounge=t.group&&(t.phase.equals("lobby")||(t.phase.equals("play")&&t.round==0&&now<t.start));
    List<Map<String,Object>> roster=new ArrayList<>();
    for(var p:t.seats.values()){
      int live=p.board!=null&&t.phase.equals("play")?(t.challenge()?p.board.score():p.board.raw):0;
      roster.add(obj("id",p.id,"speaker",t.scope.startsWith("party:")?CabinChat.speaker(t.scope.substring(6),p.place.uid):p.place.uid,"me",p==self,"name",p.place.name,"avatar",p.place.avatar,
        "outfit",lounge?p.outfit:null,"ready",p.ready,"host",p.place.uid.equals(t.host),"online",now-p.seen<ONLINE_MS,
        "points",p.total+live,"hits",p.board==null?p.solves:p.board.hits,
        "solved",t.solved.containsKey(p.place.uid),"artist",p.place.uid.equals(t.artist()),
        "record",p.record,"results",List.copyOf(p.results)));
    }
    var out=obj("id",t.id,"run",t.run,"mode",t.mode,"group",t.group,"phase",t.phase,
      "order",List.copyOf(t.order),"game",t.game(),"round",t.round,"start",t.start,"end",t.end,
      "roster",roster,"ack",self.seq,"paused",self.paused,"forever",t.endless());
    if(lounge)out.putAll(obj("code",t.code,"messages",List.copyOf(t.messages),"capacity",CAPACITY));
    if(self.board!=null){
      int elapsed=(int)Math.max(0,now-t.start);
      out.put("board",self.board.snapshot(t.endless()?elapsed:Math.min(elapsed,DURATION)));
    }
    if(t.drawing()&&!t.phase.equals("lobby")){
      boolean artist=t.artist().equals(self.place.uid);
      // Never serialize the word pool, seed, or other guesses into public snapshots.
      if(artist&&t.word.isEmpty()&&now>=t.start)out.put("choices",t.options);
      if(artist||t.solved.containsKey(self.place.uid)||!t.phase.equals("play"))out.put("word",t.word);
      int cursor=0;
      if(Objects.equals(req.get("inkVersion"),t.inkVersion)&&t.run.equals(req.get("run")))
        cursor=Math.clamp(number(req,"offset"),0,t.ink.size());
      out.putAll(obj("drawTime",t.drawTime,"chosen",!t.word.isEmpty(),"correct",t.correct,
        "played",t.played,"inkVersion",t.inkVersion,"offset",cursor,
        "ink",List.copyOf(t.ink.subList(cursor,t.ink.size()))));
    }
    return out;
  }

  synchronized void departed(String uid,String key){
    Table active=playing.get(uid);
    if(active!=null&&active.seats.get(uid).place.key.equals(key))leave(active,uid,System.currentTimeMillis());
  }

  @PostMapping
  Object command(Principal principal,@RequestBody Map<String,Object> req,
                 @RequestHeader(value="X-Study-Room",required=false) String guestRoom){
    if(principal==null)throw new Fault(401,"LOGIN_REQUIRED");
    String uid=principal.getName(),op=str(req,"op",16);
    StudyControl.guard(db,uid);
    Place place=place(uid,str(req,"key",36),req.containsKey("tab")?str(req,"tab",80):"");
    if(guestRoom!=null&&!place.scope.equals("party:"+guestRoom))throw new Fault(403,"BREAK_ACCESS");
    Map<String,Object> response;
    synchronized(this){response=run(place,op,req,System.currentTimeMillis());}
    if(Set.of("create","again","join","leave","start","ready").contains(op)&&!Boolean.FALSE.equals(req.get("group")))
      notifyScope(place.scope);
    if(Boolean.TRUE.equals(req.get("history"))){
      response.put("recent",db.rows("SELECT SUBSTRING_INDEX(game,':',1) AS game, game IN ('mole','blocks','tower','trio') AS legacy,points,shared,finished_ms AS finished FROM break_result WHERE user_id=? ORDER BY finished_ms DESC LIMIT 5",uid));
      response.put("best",db.rows("SELECT SUBSTRING_INDEX(game,':',1) AS game,MAX(points) AS points FROM break_result WHERE user_id=? AND shared=FALSE AND game NOT IN ('mole','blocks','tower','trio') GROUP BY break_result.game",uid));
    }
    response.put("now",System.currentTimeMillis());
    return response;
  }
  Map<String,Object> run(Place v,String op,Map<String,Object> b,long now){
    String uid=v.uid;
    Table active=playing.get(uid);
    Table t=op.equals("list")?null:active;
    if(t!=null&&!t.scope.equals(v.scope)){
      if(b.get("match")!=null&&!op.equals("join"))throw new Fault(404,"BREAK_GONE");
      leave(t,uid,now);t=null;
    }
    if(t!=null){
      Player self=t.seats.get(uid);
      // Membership tokens and controlling tabs may rotate on reconnect. The authenticated
      // user and the server-derived place still identify the same seat and board.
      if(!self.place.key.equals(v.key)||!self.place.tab.equals(v.tab))bind(self,v);
      advance(t,now);self.seen=now;
    }
    if(op.equals("create")&&t==null){
      String mode=str(b,"game",12);
      if(!BreakBoard.GAMES.contains(mode)&&!Set.of("draw","trio").contains(mode))throw new Fault(422,"BAD_GAME");
      boolean group=Boolean.TRUE.equals(b.get("group"));
      if(group&&v.scope.startsWith("solo:"))throw new Fault(403,"BREAK_SOLO");
      t=new Table(mode,group,v,now,group?newCode(v.scope):"");tables.put(t.id,t);add(t,v,now);
      if(group)SystemLines.add(db,v.scope.substring(v.scope.indexOf(':')+1),v.uid,v.scope.startsWith("party:"),"님이 함께할 미니게임을 열었어요.");
      if(!group){
        try{start(t,now);}catch(RuntimeException ex){leave(t,uid,now);throw ex;}
      }
    }else if(op.equals("join")){
      Table requested=target(v,b);
      if(t!=null&&t!=requested)throw new Fault(409,"BREAK_BUSY");
      if(t==null){
        t=requested;
        if(!t.phase.equals("lobby"))throw new Fault(409,"BREAK_STARTED");
        if(t.seats.size()>=CAPACITY)throw new Fault(409,"BREAK_FULL");
        add(t,v,now);
      }
    }else if(t!=null&&t.id.equals(b.get("match"))&&
        // A leave targets the table, even when start or replay just rotated the run.
        (op.equals("leave")||t.run.equals(b.get("run")))){
      Player self=t.seats.get(uid);
      boolean host=uid.equals(t.host);
      switch(op){
        case "chat" -> chat(t,self,b,now);
        case "ready" -> {
          if(!t.phase.equals("lobby"))throw new Fault(409,"BREAK_STARTED");
          if(host)throw new Fault(409,"BREAK_HOST");
          self.ready=Boolean.TRUE.equals(b.get("ready"));
        }
        case "leave" -> {leave(t,uid,now);t=null;}
        case "input" -> {inputs(t,self,b,now);advance(t,now);}
        case "start" -> {
          if(!host)throw new Fault(403,"BREAK_HOST");
          start(t,now);
        }
        case "again" -> {
          if(!host||!t.phase.equals("done"))throw new Fault(409,"BREAK_HOST");
          for(var p:t.seats.values())p.reset();
          self.ready=true;t.phase="lobby";t.run=db.id();t.order.clear();t.turns.clear();t.messages.clear();
          if(!t.group)start(t,now);
        }
        default -> {}
      }
    }else if(Set.of("chat","ready","start","again").contains(op)){
      throw new Fault(409,"BREAK_GONE");
    }
    var out=obj("match",t==null?null:view(t,t.seats.get(uid),now,b),"canGroup",!v.scope.startsWith("solo:"));
    if(op.equals("list")&&active!=null&&active.scope.equals(v.scope))out.put("resumeId",active.id);
    if(t==null){
      var open=new ArrayList<Map<String,Object>>();
      for(var other:tables.values())if(other.group&&other.scope.equals(v.scope)&&!other.phase.equals("done")){
        open.add(obj("id",other.id,"game",other.mode,"host",other.seats.get(other.host).place.name,
          "count",other.seats.size(),"capacity",CAPACITY,"running",other.running()));
      }
      out.put("rooms",open);
    }
    return out;
  }
}
