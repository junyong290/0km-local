// Landmarks and preview are in the same already mirrored, centre-cropped space.
export const W = 1440, H = 960
export type Point = {x:number; y:number}
export type Frame = Point & {w:number; h:number; angle:number}
const dot = (p:Point, q:Point) => p.x*q.x + p.y*q.y
const diff = (p:Point, q:Point) => ({x:p.x-q.x, y:p.y-q.y})
const length = (p:Point) => Math.hypot(p.x,p.y)
const side = (hand:Point[], from:number, tip:number) => {
  const v = diff(hand[tip],hand[from])
  const size = length(v)
  if(size < H*.058)return
  const d = Math.sign(v.y)/size
  return {x:v.x*d, y:v.y*d}
}

export function handFrame(landmarks:Point[][]):Frame|undefined {
  if(landmarks.length!==2 || landmarks.some(hand=>hand.length!==21))return
  const hands=landmarks.map(hand=>hand.map(p=>({x:p.x*W,y:p.y*H})))
  if(hands.some(hand=>hand.some(p=>!Number.isFinite(p.x+p.y))))return
  // An upright pair of palms or two opposite Ls. Either thumb or index can
  // make a side. Use the projected inner edges rather than a fingertip box.
  for(const [from,tip,across] of [[5,8,4],[2,4,8]]){
    const a=side(hands[0],from,tip), b=side(hands[1],from,tip)
    if(!a || !b || dot(a,b)<.44 || a.y+b.y<1.31)continue
    // For widely separated palms, fingers often point slightly towards
    // each other. The line joining the two hands is more stable than the
    // direction of either finger and follows the tilt of the opening.
    const [p,q]=hands[0][0].x<hands[1][0].x?hands:[hands[1],hands[0]]
    const axis=diff({x:q[tip].x+q[across].x,y:q[tip].y+q[across].y},
                    {x:p[tip].x+p[across].x,y:p[tip].y+p[across].y})
    // Opposed Ls may overlap horizontally at different heights, so use
    // their vertical fingers for orientation rather than their midpoints.
    const opposed=(p[tip].y-p[across].y)*(q[tip].y-q[across].y)<0
    const angle=opposed?-Math.atan2(a.x+b.x,a.y+b.y):Math.atan2(axis.y,axis.x)
    if(Math.abs(angle)>.76)continue
    const u={x:Math.cos(angle),y:Math.sin(angle)}, v={x:-u.y,y:u.x}
    const [l,r]=[p,q].map(h=>h.map(p=>({x:dot(p,u),y:dot(p,v)})))
    const sameSide=(l[tip].y-l[across].y)*(r[tip].y-r[across].y)>0
    if(l[tip].x>=r[tip].x || (sameSide && l[across].x>r[across].x+H*.052))continue
    const base=across===4?2:5
    const spanL=l[across].x-l[base].x,spanR=r[base].x-r[across].x
    const span=spanL+spanR
    if(Math.min(spanL,spanR)<H*.019 || span<(r[tip].x-l[tip].x)*.064)continue
    const boundary=(hand:Point[])=>{
      const y=hand[tip].y, edge=hand[across].y, joint=hand[across-1].y
      return edge>y ? [y,Math.min(edge,joint)] : [Math.max(edge,joint),y]
    }
    const [topL,botL]=boundary(l),[topR,botR]=boundary(r)
    const inset=Math.max(12,Math.min(32,.09*span))
    const left=Math.max(...l.slice(from,tip+1).map(p=>p.x))+inset
    const right=Math.min(...r.slice(from,tip+1).map(p=>p.x))-inset
    const top=Math.max(topL,topR)+inset
    const bottom=Math.min(botL,botR)-inset
    const w=right-left,h=bottom-top
    if(w<W*.085 || h<H*.085 || w/h<.44 || w/h>8 || w>W*.84 || h>H*.86)continue
    const x=u.x*(left+right)/2 + v.x*(top+bottom)/2
    const y=u.y*(left+right)/2 + v.y*(top+bottom)/2
    if(Math.abs(x-W/2)*2+Math.abs(u.x)*w+Math.abs(v.x)*h>W ||
       Math.abs(y-H/2)*2+Math.abs(u.y)*w+Math.abs(v.y)*h>H)continue
    return {x,y,w,h,angle}
  }
}

// Timing advances on fresh inference results only. Brief losses hold the
// overlay; a pose change or a long gap cancels the countdown immediately.
export class FrameTracker {
  frame?:Frame
  private anchor?:Frame
  private seen=-Infinity
  private since=0
  private lost=0
  countdown=0
  // Allow one slow inference on constrained mobile / software WebGL.
  tolerance=340
  adjustLatency(ms:number) {
    // Grow the deadline immediately, then let it settle gradually. One fast
    // result should not invalidate the preceding, slower detection.
    this.tolerance=Math.min(940,Math.max(340,this.tolerance*.94,ms*2+70))
  }
  clear(){
    this.frame=this.anchor=undefined
    this.seen=-Infinity
    this.countdown=this.lost=0
  }
  update(next:Frame|undefined,time:number) {
    if(time-this.seen>(next?this.tolerance:340))this.clear()
    if(!next){
      if(++this.lost>=2){this.anchor=undefined;this.countdown=0}
      return false
    }
    this.seen=time
    this.lost=0
    const current=this.frame
    if(current){
      const fraction=Math.min(.85,.33+length(diff(next,current))/160)
      for(const key of ['x','y','angle','w','h'] as const)
        current[key]+=fraction*(next[key]-current[key])
    }else this.frame={...next}
    const ref=this.anchor
    if(!ref || length(diff(next,ref))>Math.max(38,Math.min(ref.w,ref.h)*.205)
        || Math.abs(next.angle-ref.angle)>.18
        || Math.abs(next.w/ref.w-1)>.27 || Math.abs(next.h/ref.h-1)>.27){
      this.anchor=next
      this.since=time
      this.countdown=0
      return false
    }
    const elapsed=time-this.since-460
    this.countdown=elapsed<0?0:Math.max(1,3-Math.floor(elapsed/1000))
    return elapsed>=3000
  }
}
