import { FaceLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision'
import loader from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import binary from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import type { Features } from './portraitTrack'

// Keep both models' reads local. Block the SDK's diagnostics within this
// worker only. No frame or expression data leaves the browser.
const read=self.fetch.bind(self)
self.fetch=(input,init)=>{
  const source=input instanceof Request ? input.url : String(input)
  const method=init?.method ?? (input instanceof Request ? input.method : 'GET')
  if(method!=='GET' || new URL(source,self.location.href).origin!==self.location.origin)
    return Promise.resolve(new Response(null,{status:204}))
  return read(input,{...init,credentials:'omit',redirect:'error'})
}

// Each SDK constructor consumes a module factory installed by the loader.
// Use distinct ES module identities but the same cached runtime bytes.
const resources=(id:string)=>({
  wasmLoaderPath:new URL(loader,self.location.href).href+'#'+id,
  wasmBinaryPath:new URL(binary,self.location.href).href
})
async function run(){
  const face=await FaceLandmarker.createFromOptions(resources('face'),{
    baseOptions:{modelAssetPath:'/models/face_landmarker.task',delegate:'CPU'},
    numFaces:1,runningMode:'VIDEO',outputFaceBlendshapes:true,
    minFaceDetectionConfidence:.45,minFacePresenceConfidence:.45
  })
  let pose:PoseLandmarker|undefined
  let shoulders:Features['shoulders'],lastBody=-Infinity
  const bodyInterval=(navigator.hardwareConcurrency||4)<=4?450:280

  function detect(image:ImageBitmap,time:number):Features|undefined {
    const result=face.detectForVideo(image,time)
    const points=result.faceLandmarks[0]
    if(!points){
      shoulders=undefined
      return
    }
    const shapes=result.faceBlendshapes[0]?.categories
    const score=(name:string)=>shapes?.find(c=>c.categoryName===name)?.score||0
    if(pose && time-lastBody>=bodyInterval){
      lastBody=time
      try {
        const body=pose.detectForVideo(image,time)
        const pair=body.landmarks[0]
        shoulders=pair ? [pair[11],pair[12]] : undefined
        body.close()
      } catch {
        // A missing shoulder estimate should not disable facial expressions.
        shoulders=undefined
        pose.close()
        pose=undefined
      }
    }
    return {
      eyes:[points[33],points[133],points[362],points[263]],
      cheeks:[points[234],points[454]],
      nose:points[1],chin:points[152],shoulders,
      blink:(score('eyeBlinkLeft')+score('eyeBlinkRight'))/2,
      smile:(score('mouthSmileLeft')+score('mouthSmileRight'))/2,
      mouth:score('jawOpen')
    }
  }

  self.onmessage=({data}:MessageEvent<{image:ImageBitmap;time:number}>)=>{
    try {
      self.postMessage({time:data.time,face:detect(data.image,data.time)})
    }catch{
      self.postMessage({failed:true})
    }finally{data.image.close()}
  }
  self.postMessage({ready:true})
  // Initialise sequentially so the shared WASM loader never races. Face
  // tracking remains available while the optional body model downloads.
  pose=await PoseLandmarker.createFromOptions(resources('body'),{
    baseOptions:{modelAssetPath:'/models/pose_landmarker_lite.task',delegate:'CPU'},
    runningMode:'VIDEO',numPoses:1,outputSegmentationMasks:false,
    minPoseDetectionConfidence:.4,minPosePresenceConfidence:.4
  }).catch(()=>undefined)
}
void run().catch(()=>self.postMessage({failed:true}))
