package kr.zerokm.studio;

import static kr.zerokm.studio.Store.obj;
import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class BreakBoardTest {
  @Test void delayedLobbyLeaveSurvivesStartButCannotLeaveAnotherTable(){
    var service=new BreakGames(null,null,null,null);
    var host=new BreakGames.Place("a","room:test","k","t","A","boy",null);
    var guest=new BreakGames.Place("b","room:test","l","u","B","girl",null);
    var table=new BreakGames.Table("gate",true,host,0,"123456");
    service.tables.put(table.id,table);
    service.add(table,host,0);
    service.add(table,guest,0);
    var leave=obj("match",table.id,"run",table.run);
    table.run="new-round";
    service.begin(table,3000);
    assertNull(service.run(guest,"leave",leave,100).get("match"));
    assertFalse(table.seats.containsKey(guest.uid()));
    assertTrue(table.seats.containsKey(host.uid()));
    var next=new BreakGames.Table("tower",true,guest,110,"654321");
    service.tables.put(next.id,next);
    service.add(next,guest,110);
    service.run(guest,"leave",leave,120);
    assertSame(next,service.playing.get(guest.uid()));
  }

  @Test void lastMomentInputCountsOnceAndLateInputIsIgnored(){
    var service=new BreakGames(null,null,null,null);
    var loc=new BreakGames.Place("a","room:test","k","t","A","boy",null);
    var table=new BreakGames.Table("gate",true,loc,0,"123456");
    var player=new BreakGames.Player(loc,0);
    table.seats.put("a",player);
    service.begin(table,10000);
    var e=obj("at",19999,"n",1,"key",player.board.correct);
    var cmd=obj("run","","round",0,"events",List.of(e,e),"score",90000);
    service.inputs(table,player,cmd,30120);
    service.inputs(table,player,cmd,30200);
    assertEquals(1,player.board.hits);assertEquals(10,player.board.raw);
    cmd.put("events",List.of(obj("at",20000,"n",2,"key",player.board.correct)));
    service.inputs(table,player,cmd,30400);
    assertEquals(1,player.board.hits);assertEquals(10,player.board.raw);
  }
  @Test void threePeopleDrawPrivatelyAndRecoverFromArtistDisconnect(){
    var service=new BreakGames(null,null,null,null);
    var loc=new BreakGames.Place("a","room:test","k","t","A","boy",null);
    var table=new BreakGames.Table("draw",true,loc,0,"123456");
    for(String id:List.of("a","b","c")){
      var p=new BreakGames.Place(id,"room:test",id,"tab",id,"boy",null);
      service.add(table,p,0);table.order.add("draw");table.turns.add(id);
    }
    service.begin(table,3000);
    var a=table.seats.get("a");var b=table.seats.get("b");var c=table.seats.get("c");
    assertFalse(service.view(table,b,3000,obj()).containsKey("choices"));
    assertEquals(3,table.options.size());
    service.draw(table,a,obj("key",1),4000);
    service.draw(table,b,obj("guess",table.word),8000);
    assertEquals(141,b.total);assertEquals(60,a.total);
    assertFalse(service.view(table,c,8000,obj()).containsKey("word"));
    assertEquals(table.word,service.view(table,b,8000,obj()).get("word"));
    service.draw(table,c,obj("guess",table.word),9000);service.advance(table,9000);
    assertEquals("between",table.phase);assertEquals(120,a.total);
    service.advance(table,10700);assertEquals("b",table.artist());
    service.advance(table,14000);assertEquals("between",table.phase);
    service.advance(table,15700);assertEquals("c",table.artist());
  }
  @Test void sameSeedsAndScoreCaps(){
    for(String g:BreakBoard.GAMES){
      var a=new BreakBoard(g,23,true);
      var b=new BreakBoard(g,23,true);
      assertEquals(a.ui.get("options"),b.ui.get("options"));
      assertArrayEquals(a.lights,b.lights);
      assertEquals(a.bag,b.bag);
      for(int i=0;i<a.holes.size();i++)assertArrayEquals(a.holes.get(i),b.holes.get(i));
      a.raw=BreakBoard.PAR[BreakBoard.GAMES.indexOf(g)]/2;
      assertEquals(500,a.score());
      a.raw*=4;
      assertEquals(1000,a.score());
    }
  }
  @Test void towerWidthSnapAndRecovery(){
    var board=new BreakBoard("tower",4,true);
    var key=obj("key",0);
    board.input(key,630);board.input(key,655);
    assertEquals(1,board.perfect);assertEquals(2,board.floors.size());
    assertEquals(0,board.floors.getLast(),1e-8);
    board.input(key,board.locked+700);
    assertTrue(board.floors.getLast()>.1);
    assertEquals("GOOD",board.ui.get("label"));
    board.input(key,board.locked+10);
    assertEquals(2,board.hits);assertEquals(1,board.misses);assertFalse(board.over);
    var solo=new BreakBoard("tower",4,false);
    solo.input(key,50);assertTrue(solo.over);
  }
  @Test void cannotFarmEarlyOrRepeatTaps(){
    var board=new BreakBoard("signal",23,true);
    board.signal(10);board.signal(board.lights[0]+90);
    assertEquals(-1,board.attempts[0]);
    board.signal(board.lights[1]+200);assertEquals(75,board.raw);
    var mole=new BreakBoard("mole",23,true);
    var h=mole.holes.getFirst();
    var e=obj("key",h[2]);
    mole.input(e,h[0]+20);mole.input(e,h[0]+22);mole.input(e,h[0]+320);
    assertEquals(1,mole.hits);assertEquals(0,mole.misses);assertEquals(100,mole.raw);
  }
  @Test void luggageAndMolesAreJudgedOnceAgainstTheirOwnWindow(){
    for(int seed=0;seed<100;seed++){
      var m=new BreakBoard("mole",seed,true);
      assertEquals(23,m.holes.size());
      int score=0,previous=-1;
      for(int i=0;i<m.holes.size();i++){
        var h=m.holes.get(i);
        assertNotEquals(previous,h[2]);previous=h[2];
        assertTrue(h[1]-h[0]>=670&&h[1]<20000);
        var e=obj("key",h[2],"appearance",i);
        m.input(e,h[0]+10);m.input(e,h[0]+160);
        score+=h[3]>0?-150:100;
        assertEquals(score,m.raw);
        if(h[3]>0)assertEquals(0,m.combo);
      }
      assertEquals(5,m.traps);assertEquals(18,m.hits);
      var negative=new BreakBoard("mole",seed,true);
      var bag=negative.holes.stream().filter(h->h[3]==1).findFirst().orElseThrow();
      negative.input(obj("key",bag[2]),bag[0]+50);
      assertEquals(-150,negative.raw);assertEquals(0,negative.score());
    }
    assertEquals("trio:v2",BreakGames.recordKey("trio"));
    assertEquals("signal",BreakGames.recordKey("signal"));
  }
  @Test void holdConsumesOnlyAnEmptySlotAndRestoresOrientation(){
    var b=new BreakBoard("blocks",21,true);
    var other=new BreakBoard("blocks",21,true);
    int next=b.bag.get(1);
    b.input(obj("key",2),10);b.input(obj("key",5),90);
    assertEquals(0,b.held);assertEquals(next,b.kind);assertEquals(2,b.piece);
    b.input(obj("key",5),190);assertEquals(1,b.holds);
    b.input(obj("key",4),300);assertFalse(b.holdUsed);
    int current=b.kind,queue=b.bag.get(b.piece);
    b.input(obj("key",5),510);
    assertEquals(current,b.held);assertEquals(0,b.kind);assertEquals(3,b.piece);
    assertEquals(queue,b.bag.get(b.piece));assertEquals(other.bag,b.bag);
    assertArrayEquals(BreakBoard.PIECES[0],b.shape);
    assertEquals(3,b.bx);assertEquals(0,b.by);
    assertEquals(0,b.raw);assertEquals(2,b.holds);
    for(boolean timed:new boolean[]{false,true}){
      var blocked=new BreakBoard("blocks",6,timed);
      blocked.by=6;
      Arrays.fill(blocked.grid[1],2);
      blocked.input(obj("key",5),150);
      assertEquals(!timed,blocked.over);
      if(timed){
        assertEquals(1000,blocked.restartAt);assertEquals(-1,blocked.held);
        assertEquals(blocked.bag.getFirst(),blocked.kind);
      }
    }
  }
  @Test void droppedFrameUsesDisplayedPositionWithoutExtendingTheRound(){
    var service=new BreakGames(null,null,null,null);
    var loc=new BreakGames.Place("a","room:test","k","t","A","boy",null);
    var table=new BreakGames.Table("tower",true,loc,0,"123456");
    var p=new BreakGames.Player(loc,0);
    table.seats.put("a",p);
    service.begin(table,10000);
    var e=obj("at",930,"frameAt",630,"n",1,"key",0);
    var cmd=obj("run","","round",0,"events",List.of(e));
    service.inputs(table,p,cmd,10950);
    assertEquals(1,p.board.perfect);
    assertEquals(1210,p.board.locked); // use input clock for the next spawn
    e.put("n",2);e.put("frameAt",1840);e.put("at",2600);
    service.inputs(table,p,cmd,12620);
    e.put("n",3);e.put("frameAt",19990);e.put("at",20000);
    service.inputs(table,p,cmd,30001);
    assertEquals(1,p.board.feedback);
    assertEquals(30000,table.end);
  }
  @Test void frameSampleWidthLevelAndTimedMisses(){
    var b=new BreakBoard("tower",5,true);
    for(int i=0;i<45;i++){
      assertEquals(1+i/3,b.level());
      if(i<12){
        assertEquals(new double[]{1,1,.92,.85}[i/3],b.width(),1e-8);
        assertEquals(Math.round(1260/(1+.15*(i/3))),b.period());
      }
      int period=b.period(),frame=b.locked+period/2;
      double w=b.width();
      b.input(obj("key",0,"frameAt",frame),frame+45);
      assertEquals(w,b.widths.getLast());
      assertEquals(i+1,b.perfect);
      if(i==5){
        assertEquals(1.0,b.widths.getLast());
        b.input(obj("key",0,"frameAt",b.locked+5),b.locked+10);
        assertEquals(3,b.level());assertEquals(0,b.combo);assertEquals(6,b.hits);
      }
    }
    assertEquals(.60,b.width(),1e-8);assertEquals(646,b.period());
    assertEquals(16,b.floors.size());assertEquals(b.floors.size(),b.widths.size());
    var edge=new BreakBoard("tower",1,true);
    edge.hits=6;
    edge.input(obj("key",0),626); // offset ~.389, enough overlap on wider base
    assertEquals(7,edge.hits);
    edge.input(obj("key",0),edge.locked+626);
    assertEquals(7,edge.hits);assertEquals(1,edge.misses);
  }
  @Test void circleRequiresOneLargeClosedStroke(){
    for(double[] shape:new double[][]{{370,1},{30,1},{280,.65},{320,2},{0,1}}){
      List<Integer> coords=new ArrayList<>();
      for(int j=0;j<=96;j++){
        double angle=shape[1]*Math.PI*2*j/96;
        coords.add(500+(int)(shape[0]*Math.cos(angle)));coords.add(500+(int)(shape[0]*Math.sin(angle)));
      }
      var board=new BreakBoard("circle",54,true);
      board.input(obj("key",0,"points",coords),50);
      if(shape[0]==370)assertTrue(board.raw>=990);
      else assertEquals(0,board.raw);
    }
  }
  @Test void sprintLineWallRotationAndRestart(){
    var b=new BreakBoard("blocks",31,true);
    b.move(4,50);assertEquals(1,b.hits);assertEquals(100,b.raw);
    for(int j=0;j<8;j++)b.move(0,300+50*j);
    b.move(2,740);assertTrue(b.fits(b.shape,b.bx,b.by));
    for(int i=0;i<40&&b.restartAt==0;i++)b.move(4,900+i*180);
    assertTrue(b.restartAt>0);assertEquals(100,b.raw);assertFalse(b.over);
    var solo=new BreakBoard("blocks",22,false);
    solo.gravity(200000);assertTrue(solo.over);
  }
}
