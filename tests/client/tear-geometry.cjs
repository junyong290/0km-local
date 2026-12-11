// Exercise the actual Vite modules and shipped GLB in Chrome. No account or writes.
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', timeout: 120000 })
  try {
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:18390/src/boardingTicket.ts')
    const result = await page.evaluate(async () => {
      const { aircraftModel } = await import('/src/aircraftAssets.ts')
      const { prepareTicket } = await import('/src/boardingTicket.ts')
      const { scene } = await aircraftModel('boarding-pass')
      const pass = prepareTicket(scene, {
        origin:'ICN', arrival:'FUK', city:'후쿠오카', seat:'01A', flight:'0km',
        departure:'10:00', arrivalTime:'11:25', goal:90, preview:true,
      })
      let error = 0, components = 0
      const pieces = ['Ticket_Main','Ticket_Stub'].map(name => {
        const mesh = scene.getObjectByName(name)
        return { mesh, original:mesh.geometry.clone() }
      })
      for (const p of [0,.01,.15,.37,.63,.92,.96,1,0]) {
        pass.update(p)
        for (const { mesh, original } of pieces) {
          const reference = original.clone(), pos = reference.attributes.position
          const morph = reference.morphAttributes.position[mesh.morphTargetDictionary.Curl]
          const point = mesh.position.clone(), delta = point.clone(), world = mesh.matrixWorld
          const inv = world.clone().invert()
          const slide = point.clone().set(.22,-.06,.08).applyMatrix4(inv)
            .sub(point.clone().set(0,0,0).applyMatrix4(inv))
          for (let i=0;i<pos.count;i++) {
            point.fromBufferAttribute(pos,i)
            const top = Math.fround((.625-point.clone().applyMatrix4(world).y)/1.25)
            const t = Math.max(0,Math.min(1,(p-top)/.14))
            const weight = p===1 ? 1 : t*t*(3-2*t)
            delta.fromBufferAttribute(morph,i)
            if (!reference.morphTargetsRelative) delta.sub(point)
            point.addScaledVector(delta,weight)
            if (mesh.name==='Ticket_Stub') point.addScaledVector(slide,weight*p)
            pos.setXYZ(i,point.x,point.y,point.z)
          }
          reference.computeVertexNormals()
          for (const key of ['position','normal']) {
            const a=reference.attributes[key].array, b=mesh.geometry.attributes[key].array
            for (let i=0;i<a.length;i++) error=Math.max(error,Math.abs(a[i]-b[i]))
            components+=a.length
          }
        }
      }
      return {error,components}
    })
    console.log(result)
    assert(result.components>0 && result.error<1e-6)
  } finally {
    await browser.close()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
