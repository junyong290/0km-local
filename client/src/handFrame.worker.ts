import { HandLandmarker } from '@mediapipe/tasks-vision'
import loader from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import binary from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'

// This guard is confined to this short-lived worker, never the app. Only local
// model/runtime reads are needed. Do not forward the SDK's diagnostics requests.
const localFetch = self.fetch.bind(self)
self.fetch = (input, init) => {
  const source = input instanceof Request ? input.url : String(input)
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
  if (method !== 'GET' || new URL(source, self.location.href).origin !== self.location.origin)
    return Promise.resolve(new Response(null, {status: 204}))
  return localFetch(input, {...init, credentials: 'omit', redirect: 'error'})
}

function detector(canvas?:OffscreenCanvas) {
  return HandLandmarker.createFromOptions({
    wasmLoaderPath: new URL(loader, self.location.href).href,
    wasmBinaryPath: new URL(binary, self.location.href).href
  }, {
    canvas,
    baseOptions: {modelAssetPath: '/models/hand_landmarker.task', delegate: canvas ? 'GPU' : 'CPU'},
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.42,
    minHandPresenceConfidence: 0.45,
    minTrackingConfidence: 0.45
  })
}

// Keep the CPU path for software WebGL and for devices unable to create
// a dedicated GPU context. Do not use the avatar renderer's canvas.
async function createDetector() {
  try {
    const canvas=new OffscreenCanvas(480,320)
    const gl=canvas.getContext('webgl2',{failIfMajorPerformanceCaveat:true})
    if(gl)return await detector(canvas)
  } catch { /* retry with the local CPU delegate */ }
  return detector()
}

async function run() {
  const hand = await createDetector()
  self.onmessage = ({data}:MessageEvent<{image:ImageBitmap;time:number}>) => {
    try {
      const {landmarks} = hand.detectForVideo(data.image, data.time)
      self.postMessage({landmarks, time:data.time})
    } catch {
      hand.close()
      self.postMessage({failed:true})
    } finally {
      data.image.close()
    }
  }
  self.postMessage({ready:true})
}
void run().catch(()=>self.postMessage({failed:true}))
