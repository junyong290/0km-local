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
  if(self.name==='hands-cpu')return detector()
  try {
    const canvas=new OffscreenCanvas(480,320)
    const gl=canvas.getContext('webgl2',{failIfMajorPerformanceCaveat:true})
    if(gl){
      // Chromium can report WebGL2 while compiling every shader on the
      // CPU. Check locally and never persist or send the renderer name.
      const info=gl.getExtension('WEBGL_debug_renderer_info')
      if(!info || !/swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))){
        try{return await detector(canvas)}catch{ /* retry on CPU */ }
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  } catch { /* retry with the local CPU delegate */ }
  return detector()
}

async function run() {
  const hand = await createDetector()
  // A palm against the edge may not fit the detector's crop. After
  // consecutive misses, try a smaller view on subsequent frames, never a
  // second inference on the same frame. Stay in the successful coordinate
  // system until the next loss. This buffer never reaches the photograph.
  const padding=.14, scale=1-2*padding
  const wide=new OffscreenCanvas(480,320)
  const ctx=wide.getContext('2d')
  let inset=false, misses=0
  self.onmessage = ({data}:MessageEvent<{image:ImageBitmap;time:number}>) => {
    let reduced:ImageBitmap|undefined
    try {
      if(inset && ctx){
        ctx.fillStyle='#483730'
        ctx.fillRect(0,0,480,320)
        ctx.filter='brightness(136%) saturate(85%)'
        ctx.drawImage(data.image,480*padding,320*padding,480*scale,320*scale)
        ctx.filter='none'
        reduced=wide.transferToImageBitmap()
      }
      const {landmarks} = hand.detectForVideo(reduced??data.image,data.time)
      if(reduced)for(const points of landmarks)for(const p of points){
        p.x=(p.x-padding)/scale
        p.y=(p.y-padding)/scale
        p.z/=scale
      }
      if(landmarks.length===2)misses=0
      else if(++misses>=4){
        misses=0
        inset=!inset
      }
      self.postMessage({landmarks, time:data.time})
    } catch {
      hand.close()
      self.postMessage({failed:true})
    } finally {
      reduced?.close()
      data.image.close()
    }
  }
  self.postMessage({ready:true})
}
void run().catch(()=>self.postMessage({failed:true}))
