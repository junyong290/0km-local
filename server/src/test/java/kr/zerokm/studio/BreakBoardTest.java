package kr.zerokm.studio;

import static kr.zerokm.studio.Store.obj;
import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class BreakBoardTest {
  @Test void lastMomentInputCountsOnceAndLateInputIsIgnored(){
    var service=new BreakGames(null,null,null,null);
    var loc=new BreakGames.Place("a","room:test","k","t","A","boy");
    var table=new BreakGames.Table("gate",true,loc,0);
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
    var loc=new BreakGames.Place("a","room:test","k","t","A","boy");
    var table=new BreakGames.Table("draw",true,loc,0);
    for(String id:List.of("a","b","c")){
      var p=new BreakGames.Place(id,"room:test",id,"tab",id,"boy");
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
    assertEquals(1,mole.hits);assertEquals(1,mole.misses);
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
