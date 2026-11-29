/**
 * How much traffic is around the player, and how long the load took: Explore at 6 pm, started on each
 * spot, the vehicles within 30 m and 75 m of the rider counted every second for the first ten seconds
 * after the cover lifts, and again 30 s in. Steps for scripts/drive.mjs, one Chrome a spot (a fresh
 * profile each, so the load is a first visit's):
 *
 *     npx vite preview --port 4173 &
 *     SPOTS=27th-main node --experimental-websocket scripts/drive.mjs scripts/near_traffic.mjs 1440x810 --windowed
 *
 * BASE the build's address; SPOTS the `?spawn=` places (27th-main, hosur-road, agara-flyover); HOUR (18);
 * QUALITY (high); EXTRA more of the address (`&shadercheck`); RIDE=1 rides forward at a steady speed after the first ten seconds instead of standing.
 * The load is from Explore pressed to the cover lifting, with the timeline's own marks. Counts are best
 * taken headless (leave out --windowed): a window can take the keyboard, and keys typed on the machine ride the scooter.
 */
import { writeFileSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:4173'
const SPOTS = (process.env.SPOTS ?? '27th-main,hosur-road,agara-flyover').split(',')
const HOUR = process.env.HOUR ?? '18'
const QUALITY = process.env.QUALITY ?? 'high'

const KEEP = `window.__awake = setInterval(() => { window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); const sky = window.__deliverItSky; if (sky) { sky.hours = ${HOUR}; sky.weather = 'clear'; sky.weatherLeft = 9999; sky.rain = 0; sky.clouds = 0.2 } }, 400)`

const COUNT = `
const me = window.__deliverItScooter
const at = me.rider && me.rider.phase !== 'on' ? me.rider : me
const t = window.__deliverItTraffic ?? { vehicles: [] }
const out = t.vehicles.filter((v) => v.lane !== -1 && Math.abs(v.x) < 1e5)
const d = (v) => Math.hypot(v.x - at.x, v.z - at.z)
const cam = window.__deliverIt?.camera
let seen = -1
if (cam) {
  const THREE = cam.constructor
  cam.updateMatrixWorld()
  const m = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse.clone())
  seen = out.filter((v) => { const e = m.elements; const x = v.x, y = 1, z = v.z; const w = e[3]*x + e[7]*y + e[11]*z + e[15]; if (w <= 0) return false; const nx = (e[0]*x + e[4]*y + e[8]*z + e[12]) / w; const ny = (e[1]*x + e[5]*y + e[9]*z + e[13]) / w; return Math.abs(nx) < 1 && Math.abs(ny) < 1 && d(v) < 150 }).length
}
return { fading: out.filter((v) => v.fadeFrom !== undefined && (window.__deliverItTraffic.world?.railClock ?? 0) - v.fadeFrom < 0.9).length, x: Math.round(at.x), z: Math.round(at.z), in30: out.filter((v) => d(v) < 30).length, in75: out.filter((v) => d(v) < 75).length, in150: out.filter((v) => d(v) < 150).length, out: out.length, onScreenWithin150: seen }`

export async function run(page) {
  const out = {}
  for (const spot of SPOTS) {
    await page.goto(`${BASE}/?debug&spawn=${spot}&hour=${HOUR}&weather=clear${process.env.EXTRA ?? ''}`, 500 + Number(process.env.TITLE_WAIT ?? 0) * 1000)
    await page.evaluate(`for (let i = 0; i < 400 && ![...document.querySelectorAll('.menu-button')].some((b) => /explore/i.test(b.textContent)); i++) await new Promise((r) => setTimeout(r, 50)); [...document.querySelectorAll('.menu-button')].find((b) => /explore/i.test(b.textContent)).click()`)
    const pressed = Date.now()
    await page.evaluate(`const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 100 && !document.querySelector('.loading-screen'); i++) await sleep(50); for (let i = 0; i < 1200 && (document.querySelector('.loading-screen') || !window.__deliverItScooter); i++) await sleep(50)`)
    const loadSeconds = (Date.now() - pressed) / 1000
    const timeline = await page.evaluate(`return (window.__deliverItLoad?.() ?? []).filter((m) => !m.label.startsWith('  ')).map((m) => m.at + ' ' + m.label)`)
    const plan = await page.evaluate(`return (window.__deliverItLoad?.() ?? []).filter((m) => m.label.startsWith('  plan')).map((m) => m.label.trim().slice(0, 90))`)
    await page.evaluate(`window.__deliverItQuality?.('${QUALITY}'); ${KEEP}`)
    const first = []
    for (let s = 0; s <= 10; s++) {
      first.push(await page.evaluate(COUNT))
      await page.sleep(1000)
    }
    if (process.env.SHOT) await page.shot(`${process.env.SHOT}-${spot}-10s.jpg`)
    // RIDE=1: the throttle held from ten seconds to thirty, straight on.
    if (process.env.RIDE) await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 })
    await page.sleep(20000)
    if (process.env.RIDE) await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 })
    const later = []
    for (let s = 0; s < 5; s++) {
      later.push(await page.evaluate(COUNT))
      await page.sleep(1000)
    }
    if (process.env.SHOT) await page.shot(`${process.env.SHOT}-${spot}-30s.jpg`)
    await page.evaluate(`clearInterval(window.__awake)`)
    const range = (list, key) => `${Math.min(...list.map((c) => c[key]))}-${Math.max(...list.map((c) => c[key]))}`
    out[spot] = {
      loadSeconds,
      first10s: { in30: range(first, 'in30'), in75: range(first, 'in75'), in150: range(first, 'in150'), onScreen: range(first, 'onScreenWithin150'), out: range(first, 'out') },
      at30s: { fading: range(later, 'fading'), in30: range(later, 'in30'), in75: range(later, 'in75'), in150: range(later, 'in150'), onScreen: range(later, 'onScreenWithin150'), out: range(later, 'out') },
      atSpawn: first[0],
      perSecond30: first.map((c) => c.in30).join(" "),
      perSecond75: first.map((c) => c.in75).join(" "),
      rode: Math.round(Math.hypot(later[4].x - first[0].x, later[4].z - first[0].z)),
      timeline,
      plan,
    }
  }
  out.console = page.logs.filter((l) => !/Clock|KTX2|non-indexed/.test(l)).slice(0, 8)
  console.log(JSON.stringify(out, null, 1))
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 1))
}
