// Visual fixture. Only numeric cues are simulated. Use the real model, scene and shaders.
const { chromium } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const out = path.resolve(__dirname, '../../server/.runtime/check/evidence/premium')
fs.mkdirSync(out, { recursive: true })
async function run() {
  const browser = await chromium.launch({ channel: 'chrome', timeout: 120000 })
  try {
    const p = await browser.newPage({ viewport: { width: 1100, height: 680 } })
    p.setDefaultTimeout(120000)
    await p.goto('http://127.0.0.1:18388/#/')
    await p.locator('.landing-copy').waitFor()
    await p.evaluate(async () => {
      const { makeBoardingScene } = await import('/src/boardingScene.ts')
      const { instrument } = await import('/src/flightCues.ts')
      const host = document.createElement('div')
      host.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fff'
      document.body.append(host)
      const noop = () => {}
      let status = ''
      const scene = makeBoardingScene(host, {
        status: (x) => (status = x),
        mode: noop,
        pick: noop,
        hover: noop,
        tear: noop,
      })
      await scene.setAsset('aircraft-cabin-studio')
      if (status) throw Error(status)
      scene.chooseView({ view: 'seated', seat: '01A' }, false)
      scene.face(true)
      window.fixture = (phase, t) => {
        const g = instrument(phase, t, phase === 'LANDING' ? 125 : 23)
        scene.setPhase(phase)
        scene.configure(
          { tray: false, lamp: false, shade: false, display: true },
          { ...g, route: 'ICN → LAX', focus: 180 },
        )
        return g
      }
    })
    const result = {}
    for (const [name, phase, t] of [
      ['taxi', 'DEPARTURE', 7],
      ['climb', 'DEPARTURE', 16],
      ['clouds', 'CRUISE', 15],
      ['approach', 'LANDING', 4],
      ['ground', 'LANDING', 13.75],
    ]) {
      result[name] = await p.evaluate(([phase, t]) => window.fixture(phase, t), [phase, t])
      await p.waitForTimeout(2600)
      await p.screenshot({ path: path.join(out, 'window-' + name + '.jpg'), quality: 90 })
    }
    assert.equal(result.ground.height, 0)
    assert.equal(result.ground.altitude, 125)
    assert.equal(result.ground.speed, 0)
    fs.writeFileSync(path.join(out, 'window-fixture.json'), JSON.stringify(result, null, 2))
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
