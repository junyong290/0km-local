// Landmarks and preview are in the same already mirrored, centre-cropped space.
export const W = 1440, H = 960
export type Point = {x:number; y:number; z?:number}
export type Frame = Point & {w:number; h:number; angle:number}
const dot = (p:Point, q:Point) => p.x*q.x + p.y*q.y
const diff = (p:Point, q:Point) => ({x:p.x-q.x, y:p.y-q.y})
const length = (p:Point) => Math.hypot(p.x,p.y)
// A palm-aligned opening. The pads, not the last joint alone, define each
// edge. All lengths, including the safety inset, scale with the user's hands.
type Palms = NonNullable<ReturnType<typeof pair>>
const mix = (a:number,b:number,t:number) => a+(b-a)*t
function opening([left,right]:Palms):Frame|undefined {
  const scale=(left.size+right.size)/2
  function edges(hand:Point[]){
    const pad=(tip:number)=>({
      x:mix(hand[tip].x,hand[tip-1].x,.18)*W,
      y:mix(hand[tip].y,hand[tip-1].y,.18)*H
    })
    const finger=(tip:number,base:number)=>{
      const end=pad(tip)
      const root={x:hand[base].x*W,y:hand[base].y*H}
      return {end,root,dir:diff(end,root)}
    }
    return [finger(8,5),finger(4,2)]
  }
  const a=edges(left.points), b=edges(right.points)
  // For two parallel Ls, follow the line joining the two openings. When the
  // hands point in opposite directions those midpoints can coincide: use
  // the average direction of their two vertical sides instead.
  const axis=diff({x:b[0].end.x+b[1].end.x,y:b[0].end.y+b[1].end.y},
                  {x:a[0].end.x+a[1].end.x,y:a[0].end.y+a[1].end.y})
  const opposed=(a[0].end.y-a[1].end.y)*(b[0].end.y-b[1].end.y)<0
  const upright=(v:Point)=>Math.atan2(-v.x*Math.sign(v.y),Math.abs(v.y))
  // Try the index as the side first, then the thumb for rotated grips.
  for (const i of [0,1]){
    const p=a[i],q=b[i],l=a[1-i],r=b[1-i]
    const angle=opposed ? (upright(p.dir)+upright(q.dir))/2 : Math.atan2(axis.y,axis.x)
    if(Math.abs(angle)>1.05)continue
    const u={x:Math.cos(angle),y:Math.sin(angle)},v={x:-u.y,y:u.x}
    if(Math.abs(dot(p.dir,v))<left.size*.23 || Math.abs(dot(q.dir,v))<right.size*.23)continue
    const spanL=dot(l.dir,u)/left.size,spanR=-dot(r.dir,u)/right.size
    if(Math.min(spanL,spanR)<-.15 || spanL+spanR<.22)continue
    const dyL=dot(diff(p.end,l.end),v),dyR=dot(diff(q.end,r.end),v)
    if(Math.min(Math.abs(dyL)/left.size,Math.abs(dyR)/right.size)<.38)continue
    if(dyL*dyR>0 && dot(diff(l.end,r.end),u)>.25*scale)continue
    // A curved fingertip or a slightly lower thumb should move the edge
    // gradually, rather than clipping the whole window to its shortest side.
    const inset=scale*.085
    const x0=dot(p.end,u)-.24*Math.min(dot(p.dir,u),0)+inset
    const x1=dot(q.end,u)-.24*Math.max(dot(q.dir,u),0)-inset
    const w=x1-x0
    const h=mix(Math.min(Math.abs(dyL),Math.abs(dyR)),Math.max(Math.abs(dyL),Math.abs(dyR)),.32)-2*inset
    if(w<scale*.68 || h<scale*.38 || w/h<.35 || w/h>13)continue
    const cx=(x0+x1)/2
    const cy=(dot(p.end,v)+dot(q.end,v)+dot(l.end,v)+dot(r.end,v))/4
    const x=u.x*cx+v.x*cy, y=u.y*cx+v.y*cy
    if(Math.abs(x-W/2)*2+Math.abs(u.x)*w+Math.abs(v.x)*h>W ||
       Math.abs(y-H/2)*2+Math.abs(u.y)*w+Math.abs(v.y)*h>H)continue
    return {x,y,w,h,angle}
  }
}

export function handFrame(landmarks:Point[][]):Frame|undefined {
  const hands=pair(landmarks)
  if(hands && hands.every(p=>p.gap>=OPEN))return opening(hands)
}

// All distances are measured within one hand. Scale by palm bones, which
// change much less than the fingertips while making the shutter gesture.
const CLOSED=.27, OPEN=.53
const CONFIRM_MS=20, STABLE_MS=85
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
    size,gap,points:hand
  }
}
function pair(landmarks:Point[][]){
  if(landmarks.length!==2 || landmarks.some(h=>h.length!==21 || h.some(p=>!Number.isFinite(p.x+p.y))))return
  const a=palm(landmarks[0]), b=palm(landmarks[1])
  if(!a || !b || Math.abs(a.x-b.x)<.48*Math.max(a.size,b.size))return
  // MediaPipe can reorder its results. Match the palms, never the fingertips.
  return a.x<b.x?[a,b]:[b,a]
}

// One-pole low-pass filter with adaptive cutoff. At rest suppress small
// joint noise. During motion follow the hand within one sample. Express
// speed in palm lengths per second, independent of camera distance or FPS.
function fraction(speed:number,dt:number,gain:number){
  return 1-Math.exp(-dt*(.006+Math.min(.09,gain*speed*speed)))
}
function smooth(hands:Palms,previous:Point[][],dt:number):Point[][] {
  return hands.map(({points,size},i)=>points.map((p,j)=>{
    const last=previous[i]?.[j]
    if(!last || dt>180)return {...p}
    const speed=Math.hypot((p.x-last.x)*W,(p.y-last.y)*H)/size*1000/dt
    const alpha=Math.max(fraction(speed,dt,.002),Math.min(.96,speed*dt*.0035))
    return {...p,x:mix(last.x,p.x,alpha),y:mix(last.y,p.y,alpha)}
  }))
}

export class FrameTracker {
  frame?:Frame
  landmarks:Point[][]=[]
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
    this.landmarks=[]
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
    if(time-this.seen>this.tolerance){
      this.frame=undefined
      this.landmarks=[]
    }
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
      this.landmarks=[]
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
    const next=hands.every(p=>p.gap>=OPEN)?opening(hands):undefined
    if(!next){
      if(!this.ready)this.anchor=undefined
      return false
    }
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
    // Filter only accepted observations. The preview and the hand mask use
    // exactly the same sample. Never smooth the raw pinch signal itself.
    const points=smooth(hands,this.landmarks,time-this.seen)
    const filtered=handFrame(points)
    const measured=filtered??{...next}
    if(this.frame){
      // Hands need a fast mask. The larger opening tolerates more damping.
      // Normalize angle in radians and size by the number of moving edges.
      const elapsed=Math.min(120,time-this.seen)
      const delta=length(diff(measured,this.frame))/scale
      const change={
        x:delta, y:delta, angle:Math.abs(measured.angle-this.frame.angle),
        w:Math.abs(measured.w-this.frame.w)/(2.5*scale),
        h:Math.abs(measured.h-this.frame.h)/scale
      }
      for(const k of ['x','y','angle','w','h'] as const){
        const alpha=k==='x'||k==='y'
          ? Math.max(fraction(change[k]*1000/elapsed,elapsed,.00024),Math.min(.94,change[k]*3))
          : fraction(change[k]*1000/elapsed,elapsed,.00016)
        // A small disagreement between the two hands can rotate the whole
        // window. Dampen it more than a deliberate change of heading.
        const gain=k==='angle'?Math.min(1,alpha*.6+Math.abs(measured.angle-this.frame.angle)*.4):alpha
        measured[k]=mix(this.frame[k],measured[k],gain)
      }
    }
    this.frame=measured
    this.landmarks=filtered?points:hands.map(p=>p.points)
    this.seen=time
    this.valid=true
    if(!this.ready){
      const ref=this.anchor
      if(!ref || length(diff(next,ref))>Math.max(.28*scale,Math.min(ref.w,ref.h)*.3)
          || Math.abs(next.angle-ref.angle)>.24
          || Math.abs(next.w/ref.w-1)>.30 || Math.abs(next.h/ref.h-1)>.30){
        this.anchor=next
        this.since=time
      }else if(time-this.since>=STABLE_MS)this.ready=true
    }
    return false
  }
}
