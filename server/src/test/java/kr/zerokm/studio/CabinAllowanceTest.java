package kr.zerokm.studio;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class CabinAllowanceTest {
  private static CabinPresence.Sample pose(long at, double x, double z) {
    return new CabinPresence.Sample("ticket", at, x, z, 0, "walk", 0, 0);
  }

  @Test void delayedWalksInBothDirectionsStayInTheAisleWithoutBankingTheDelay() {
    var a=pose(1000,-.8255,-9.0925);
    var b=pose(1000,-.4,3.645);
    var left=pose(20750,-.4,1.39383);
    var right=pose(20792,-.4,-6.86149);
    double remaining=CabinPresence.allowance(a,left,0);
    assertEquals(.38,remaining,1e-8);
    assertEquals(.38,CabinPresence.allowance(b,right,0),1e-8);
    assertTrue(CabinPresence.allowance(left,pose(20850,-.4,2.5),remaining)<0);
  }

  @Test void speedAndSampleLifetimeStillBoundMovement() {
    var a=pose(1000,-.4,-9);
    assertTrue(CabinPresence.allowance(a,pose(1200,-.4,1.5),.38)<0);
    assertTrue(CabinPresence.allowance(a,pose(11000,.4,8.5),0)>=0);
    assertTrue(CabinPresence.allowance(a,pose(61001,-.4,-8),.38)<0);
    assertTrue(CabinPresence.allowance(a,pose(999,-.4,-9),.38)<0);
  }

  @Test void latePacketFollowedImmediatelyByTheCurrentPose() {
    var prior=new CabinPresence.Stamp(1000,22943,0);
    var congested=CabinPresence.stamp(prior,1400,29523);
    var fresh=CabinPresence.stamp(congested,7900,29540);
    var a=pose(29523,-.4,-1.84);
    var b=pose(29540,-.4,5.68);
    assertTrue(CabinPresence.allowance(a,b,.38)<0);
    assertTrue(CabinPresence.allowance(a,b,.38,congested,fresh)>=0);
    assertTrue(CabinPresence.allowance(b,pose(29640,-.4,0),.38,fresh,
      CabinPresence.stamp(fresh,10000000,29640))<0);
    assertTrue(CabinPresence.allowance(a,b,.38,congested,
      CabinPresence.stamp(congested,1430,29540))<0);
  }

  @Test void burstOfAisleSamplesAdvancesOnlyAsFarAsServerTimePermits() {
    var start=pose(30599,-.4,-5.23);
    var end=pose(31624,-.4,-1.03);
    double left=CabinPresence.allowance(start,end,0);
    assertTrue(left<0);
    var accepted=CabinPresence.paced(start,end,left);
    assertEquals(-5.23+1.025*2.25,accepted.z(),1e-8);
    assertEquals("walk",accepted.motion());
    assertEquals(0,CabinPresence.allowance(start,accepted,0),1e-8);
    var instant=CabinPresence.paced(accepted,end,CabinPresence.allowance(accepted,end,0));
    assertEquals(accepted.z(),instant.z(),1e-8);
    var settled=pose(33000,-.4,-1.03);
    assertSame(settled,CabinPresence.paced(instant,settled,CabinPresence.allowance(instant,settled,0)));
  }
}
