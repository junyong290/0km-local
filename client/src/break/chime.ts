import { sharedAudioOutput } from '../soundMix'

const roots:Record<string,number>={mole:523,circle:659,signal:784,gate:587,shop:698,tower:329,blocks:440,draw:494}
const notes={
  hit:[1,1.25],miss:[.71,.56],combo:[1,1.25,1.5],level:[1,1.25,1.5,2],
  hold:[1.5,1],clear:[1,1.5,2],finish:[.75,1,1.25,1.5]
}
// Short envelopes on the existing mix bus. No extra AudioContext or audio files.
export function chime(game:string,event:keyof typeof notes,volume:number){
  const {audio,output}=sharedAudioOutput()
  if(audio.state!=='running')return
  const landing=game==='tower'&&event==='hit', fail=event==='miss'
  const start=audio.currentTime,interval=event==='finish'?.075:.044
  notes[event].forEach((factor,i)=>{
    const osc=audio.createOscillator(),amp=audio.createGain(),t=start+i*interval
    osc.type=game==='blocks'||landing?'triangle':'sine'
    const hz=roots[game]*factor
    osc.frequency.setValueAtTime(hz,t)
    osc.frequency.exponentialRampToValueAtTime(hz*(landing?.53:fail?.87:game==='mole'?1.15:1),t+.068)
    amp.gain.setValueAtTime(.0001,t)
    amp.gain.linearRampToValueAtTime((fail?.024:.042)*volume,t+.007)
    amp.gain.exponentialRampToValueAtTime(.0001,t+.112)
    osc.connect(amp).connect(output);osc.start(t);osc.stop(t+.12)
  })
}
