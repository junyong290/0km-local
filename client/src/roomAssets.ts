import type { Layout } from './types'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

// Cache immutable bytes, never a shared live rig, WebGL context or a membership.
// The three slots hold a room, its window shell and one local figure.
const buffers = new Map<string, Promise<ArrayBuffer>>()
export const surround = '/art/atlas/surround.glb'
export const roomFile = (slug:string) => '/models/'+encodeURIComponent(slug)+'.glb'
function bytes(url:string) {
  const hit=buffers.get(url)
  if(hit)return hit
  const request=fetch(url,{signal:AbortSignal.timeout(45000)}).then(async r=>{
    if(!r.ok)throw Error('모델 응답 오류')
    const data=await r.arrayBuffer()
    if(data.byteLength<20 || new DataView(data).getUint32(0,true)!==0x46546c67)throw Error('모델 형식 오류')
    return data
  })
  const forget=()=>{if(buffers.get(url)===request)buffers.delete(url)}
  buffers.set(url,request)
  if(buffers.size>3) buffers.delete(buffers.keys().next().value!)
  request.then(()=>setTimeout(forget,90000),forget)
  return request
}
export async function parseModel(loader:GLTFLoader,url:string) {
  const data=await bytes(url)
  try{return await loader.parseAsync(data,url.slice(0,url.lastIndexOf('/')+1))}
  catch(e){buffers.delete(url);throw e}
}
let plan:{slug:string,ready:Promise<Layout>}|undefined
export function readPlan(slug:string){
  if(plan?.slug===slug)return plan.ready
  const ready=fetch('/models/'+encodeURIComponent(slug)+'.json',{signal:AbortSignal.timeout(12000)})
    .then(async r=>{
      if(!r.ok)throw Error()
      const doc:Layout=await r.json()
      if(doc.slug!==slug||!doc.seats?.length)throw Error()
      return doc
    })
  plan={slug,ready}
  const clear=()=>{if(plan?.ready===ready)plan=undefined}
  ready.then(()=>setTimeout(clear,60000),clear)
  return ready
}
export function warmRoom(slug:string) {
  void readPlan(slug).catch(()=>{})
  void bytes(roomFile(slug)).catch(()=>{})
  if(slug!=='louvre-secret-study')void bytes(surround).catch(()=>{})
}
export function warmFigure(path:string){void bytes(path).catch(()=>{})}
