import * as T from 'three'

// A short anticipation and settle around a 440 ms ballistic arc. Animation
// moves the pelvis only. Floor position, camera and wall tests stay grounded.
export const jumpDuration=.66
export function jumpFrame(seconds:number,apex:number) {
  const t=(seconds-.08)/.44
  const lift=t>0 && t<1 ? 4*t*(1-t) : 0
  const phase=seconds<.08 ? seconds/.08 : (seconds-.52)/.14
  const bend=phase>0 && phase<1 ? Math.sin(phase*Math.PI)**2 : 0
  return {height:apex*lift,bend,air:lift}
}

// Remove the additive layer before advancing the GLB mixer. Three may skip
// writing an unchanged track, including a frozen keyframe at a standstill.
export function stridePose(model:T.Object3D) {
  const hip=model.getObjectByName('Hip')
  const joints=['Spine','ArmL','ArmR','ForearmL','ForearmR','ThighL','ThighR','ShinL','ShinR','FootL','FootR']
    .map(name=>({bone:model.getObjectByName(name),base:new T.Quaternion()}))
  let applied=false, ground=0
  function pitch(i:number,angle:number){
    const joint=joints[i]
    if(!joint.bone)return
    joint.base.copy(joint.bone.quaternion)
    joint.bone.rotateX(angle)
  }
  return {
    reset(){
      if(!applied || !hip)return
      hip.position.y=ground
      for(const {bone,base} of joints)bone?.quaternion.copy(base)
      applied=false
    },
    apply(run:number,cycle:number,seconds:number,apex:number){
      if(!hip || (!run && seconds<0))return
      const {height,bend,air}=jumpFrame(seconds,apex)
      const swing=Math.cos(cycle*2*Math.PI)*run*(1-air)
      ground=hip.position.y
      hip.position.y+=height-.034*bend+.026*swing*swing
      pitch(0,-.105*run-.105*bend)
      for(let i=0;i<2;i++){
        const lead=i===0?swing:-swing
        const knee=.32*bend+.26*air+.21*Math.max(0,-lead)
        pitch(1+i,-.24*lead-.22*run+.32*air)
        pitch(3+i,.52*run+.17*air)
        pitch(5+i,.17*lead+knee)
        pitch(7+i,-2*knee)
        pitch(9+i,knee)
      }
      applied=true
    },
  }
}
