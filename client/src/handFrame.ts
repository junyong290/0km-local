// Landmarks and preview are in the same already mirrored, centre-cropped space.
export const W = 1440, H = 960
export type Point = {x:number; y:number; z?:number}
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

// All distances are measured within one hand. Scale by palm bones, which
// change much less than the fingertips while making the shutter gesture.
const CLOSED=.27, OPEN=.53
const CONFIRM_MS=20, STABLE_MS=100
function palm(hand:Point[]){
  const distance=(i:number,j:number)=>{
    const a=hand[i],b=hand[j]
    return Math.hypot((a.x-b.x)*W,(a.y-b.y)*H)
  }
  const size=Math.max(distance(0,5),distance(0,9),distance(0,17),distance(5,17))
  if(size<H*.035)return
  const thumb=hand[4],index=hand[8]
  // A depth difference can rule out fingertips merely crossing in projection.
  const depth=thumb.z!==undefined && index.z!==undefined ? (thumb.z-index.z)*W : 0
  const gap=Math.hypot(distance(4,8),depth*.6)/size
  if(!Number.isFinite(gap))return
  return {
    x:(hand[0].x+hand[5].x+hand[17].x)*W/3,
    y:(hand[0].y+hand[5].y+hand[17].y)*H/3,
    size,gap
  }
}
function pair(landmarks:Point[][]){
  if(landmarks.length!==2 || landmarks.some(h=>h.length!==21 || h.some(p=>!Number.isFinite(p.x+p.y))))return
  const a=palm(landmarks[0]), b=palm(landmarks[1])
  if(!a || !b || Math.abs(a.x-b.x)<.48*Math.max(a.size,b.size))return
  // MediaPipe can reorder its results. Match the palms, never the fingertips.
  return a.x<b.x?[a,b]:[b,a]
}

export class FrameTracker {
  frame?:Frame
  ready=false
  valid=false
  private anchor?:Frame
  private since=0
  private palms?:ReturnType<typeof pair>
  private proportions?:{w:number;h:number}
  private seen=-Infinity
  private last=-Infinity
  private closing=[NaN,NaN]
  tolerance=340
  adjustLatency(ms:number) {
    // Preview smoothing may tolerate slow inference. This never extends the
    // age limit applied to the actual photo by the camera component.
    this.tolerance=Math.min(940,Math.max(340,this.tolerance*.94,ms*2+70))
  }
  private disarm(){
    this.ready=false
    this.anchor=this.proportions=undefined
    this.closing.fill(NaN)
  }
  clear(){
    this.disarm()
    this.frame=this.palms=undefined
    this.seen=this.last=-Infinity
    this.valid=false
  }
  update(landmarks:Point[][],time:number) {
    this.valid=false
    if(!Number.isFinite(time) || time<=this.last)return false
    const dt=time-this.last
    this.last=time
    const hands=pair(landmarks)
    const prior=this.palms
    this.palms=hands
    if(time-this.seen>this.tolerance)this.frame=undefined
    if(!hands){
      // Even one missing result cancels both arms. A short-lived visual
      // hold avoids blinking but cannot be used as a fresh composition.
      this.disarm()
      return false
    }
    if(dt>this.tolerance || !prior || hands.some((p,i)=>
      length(diff(p,prior[i]))>Math.max(p.size,prior[i].size) ||
      Math.min(p.size,prior[i].size)<.55*Math.max(p.size,prior[i].size))){
      this.disarm()
      this.frame=undefined
    }
    if(this.ready){
      // Check pinch BEFORE frame geometry. Closing even one hand can
      // completely destroy the rectangle, which is expected at capture.
      for(const [i,p] of hands.entries()){
        if(p.gap>CLOSED){
          this.closing[i]=NaN
        }else if(!Number.isFinite(this.closing[i]) || dt>160){
          this.closing[i]=time
        }else if(time-this.closing[i]>=CONFIRM_MS){
          this.disarm()
          return true
        }
      }
    }
    const next=hands.every(p=>p.gap>=OPEN)?handFrame(landmarks):undefined
    if(!next){
      if(!this.ready)this.anchor=undefined
      return false
    }
    const current=this.frame
    // A closing hand may still form a technically valid, shrunken rectangle.
    // Compare against the open pose (not just the preceding frame): a slow
    // squeeze or a pause halfway through must not ratchet the baseline down.
    const scale=(hands[0].size+hands[1].size)/2
    const w=next.w/scale, h=next.h/scale
    if(!this.ready || !this.proportions || hands.every(p=>p.gap>=1)){
      this.proportions={w,h}
    }else if(h<this.proportions.h*.78 || w<this.proportions.w*.78){
      return false
    }
    this.seen=time
    this.valid=true
    if(current){
      const fraction=Math.min(.85,.33+length(diff(next,current))/160)
      for(const key of ['x','y','angle','w','h'] as const)
        current[key]+=fraction*(next[key]-current[key])
    }else this.frame={...next}
    if(!this.ready){
      const ref=this.anchor
      if(!ref || length(diff(next,ref))>Math.max(38,Math.min(ref.w,ref.h)*.23)
          || Math.abs(next.angle-ref.angle)>.18
          || Math.abs(next.w/ref.w-1)>.30 || Math.abs(next.h/ref.h-1)>.30){
        this.anchor=next
        this.since=time
      }else if(time-this.since>=STABLE_MS)this.ready=true
    }
    return false
  }
}
