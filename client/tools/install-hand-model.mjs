// Run once after npm ci. Runtime requests stay on this app's origin.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const model = new URL('../public/models/hand_landmarker.task', import.meta.url)
const source = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
const digest = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
const notices = new URL('../public/hand-runtime/', import.meta.url)
const sdk = new URL('../node_modules/@mediapipe/tasks-vision/', import.meta.url)
await mkdir(notices, {recursive:true})
for (const name of ['LICENSE', 'NOTICE']) {
  await copyFile(new URL(name, sdk), new URL(name + '.txt', notices))
}

const local = await readFile(model).catch(error => {
  if (error.code !== 'ENOENT') throw error
})
async function download() {
  const response = await fetch(source, {credentials:'omit', redirect:'error', signal:AbortSignal.timeout(60000)})
  if (!response.ok) throw Error('Hand Landmarker download failed (' + response.status + ')')
  return Buffer.from(await response.arrayBuffer())
}
const bytes = local ?? await download()
if (createHash('sha256').update(bytes).digest('hex') !== digest)
  throw Error('Unexpected Hand Landmarker SHA-256. No model changes were made.')
if (!local) {
  await mkdir(new URL('./', model), {recursive:true})
  await writeFile(model, bytes, {flag:'wx'})
}
console.log('Hand Landmarker (float16 v1) verified. Runtime license and notices copied.')
