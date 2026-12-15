// Run once after npm ci. Runtime requests stay on this app's origin.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const models = [
  ['hand_landmarker', 'hand_landmarker', 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'],
  ['face_landmarker', 'face_landmarker', '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'],
  ['pose_landmarker', 'pose_landmarker_lite', '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a']
]
const notices = new URL('../public/hand-runtime/', import.meta.url)
const sdk = new URL('../node_modules/@mediapipe/tasks-vision/', import.meta.url)
await mkdir(notices, {recursive:true})
for (const name of ['LICENSE', 'NOTICE']) {
  await copyFile(new URL(name, sdk), new URL(name + '.txt', notices))
}

for (const [category, name, digest] of models) {
  const model = new URL('../public/models/' + name + '.task', import.meta.url)
  const source = 'https://storage.googleapis.com/mediapipe-models/' + category + '/' + name + '/float16/1/' + name + '.task'
  let bytes = await readFile(model).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  const local = !!bytes
  if (!local) {
    const response = await fetch(source, {credentials:'omit', redirect:'error', signal:AbortSignal.timeout(60000)})
    if (!response.ok) throw Error(name + ' download failed (' + response.status + ')')
    bytes = Buffer.from(await response.arrayBuffer())
  }
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Unexpected ' + name + ' SHA-256. This model was not installed or overwritten.')
  if (!local) {
    await mkdir(new URL('./', model), {recursive:true})
    await writeFile(model, bytes, {flag:'wx'})
  }
  console.log(name + ' (float16 v1) verified.')
}
