/**
 * The load and the first seconds of riding: Explore pressed at once on each spot, the time of each
 * stage of the load from the press (the map downloaded and read, the plan, the parts built, the ride
 * starting, the cover lifting), whether the planned city was used, and the frames of the first
 * `AFTER` seconds once the cover has lifted (frames a second, the longest frame, how many over 50 ms).
 * For scripts/drive.mjs, headless (a window can take the keyboard):
 *
 *     npx vite preview --port 4173 &
 *     SPOTS=27th-main node --experimental-websocket scripts/drive.mjs scripts/first_seconds.mjs
 *
 * NET=20 holds the connection to 20 megabits a second (and 20 ms each way), as a home connection
 * might be; CPU=2 makes the processor twice as slow, as a slower laptop's; RAF=30 gives the page 30
 * frames a second at most, as Chrome's Energy Saver does on battery; COLD=1 turns the browser's cache off;
 * BLOCK=hsr-plan stops the planned city's file coming at all.
 */
const BASE = process.env.BASE ?? 'http://localhost:4173'
const SPOTS = (process.env.SPOTS ?? '27th-main,hosur-road').split(',')
const AFTER = Number(process.env.AFTER ?? 2)
const NET = Number(process.env.NET ?? 0)
const CPU = Number(process.env.CPU ?? 1)
const RAF = Number(process.env.RAF ?? 0)

/** The stages, each by the first mark that ends it. */
const STAGES = [
  ['map downloaded', (label) => label === 'map downloaded'],
  ['map read', (label) => label.startsWith('map read')],
  ['plan', (label) => label.includes('plan: spawn and landmarks')],
  ['parts built', (label) => label === 'part: player' || label === 'prewarm start'],
  ['ride starts', (label) => label === 'ride starts'],
  ['cover lifts', (label) => label.startsWith('cover lifts')],
]

export async function run(page) {
  await page.send('Network.enable')
  // COLD=1: the cache off too, as DevTools' "Disable cache" (each run is a fresh profile, so a first visit anyway).
  await page.send('Network.setCacheDisabled', { cacheDisabled: !!process.env.COLD })
  if (NET) await page.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: (NET * 1e6) / 8, uploadThroughput: (NET * 1e6) / 8 })
  if (CPU > 1) await page.throttle(CPU)
  // BLOCK=hsr-plan: those files never come (to see the game plan the city itself).
  if (process.env.BLOCK) await page.send('Network.setBlockedURLs', { urls: [`*${process.env.BLOCK}*`] })
  // Frames no closer together than 1/RAF of a second: the browser's own frames, every other one or so skipped.
  if (RAF) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const raf = window.requestAnimationFrame.bind(window); let last = 0; const queue = []; const pump = (t) => { if (t - last >= ${1000 / RAF} - 2) { last = t; const now = queue.splice(0); for (const f of now) f(t) } raf(pump) }; raf(pump); window.requestAnimationFrame = (f) => { queue.push(f); return queue.length }; window.cancelAnimationFrame = () => {} }` })
  for (const spot of SPOTS) {
    await page.goto(`${BASE}/?debug&spawn=${spot}&hour=18&weather=clear`, 500)
    await page.evaluate(`for (let i = 0; i < 800 && ![...document.querySelectorAll('.menu-button')].some((b) => /explore/i.test(b.textContent)); i++) await new Promise((r) => setTimeout(r, 50)); window.__pressed = performance.now(); [...document.querySelectorAll('.menu-button')].find((b) => /explore/i.test(b.textContent)).click()`)
    const out = JSON.parse(await page.evaluate(`
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      for (let i = 0; i < 3000 && !(window.__deliverItLoad?.() ?? []).some((m) => m.label.startsWith('cover lifts')); i++) await sleep(20)
      const lifted = performance.now()
      const frames = []
      let last = 0
      await new Promise((done) => { const tick = (t) => { if (last) frames.push(t - last); last = t; if (performance.now() - lifted < ${AFTER * 1000}) requestAnimationFrame(tick); else done() }; requestAnimationFrame(tick) })
      const marks = (window.__deliverItLoad() ?? []).map((m) => ({ label: m.label, at: +m.at - window.__pressed / 1000 }))
      return JSON.stringify({ toLift: +((lifted - window.__pressed) / 1000).toFixed(2), fps: +(frames.length / ${AFTER}).toFixed(1), longest: Math.round(Math.max(...frames)), over50: frames.filter((f) => f > 50).length, marks, plan: window.__deliverItPlanUse ?? null })`))
    const stages = STAGES.map(([name, test]) => {
      const mark = out.marks.find(({ label }) => test(label))
      return `${name} ${mark ? Math.max(0, mark.at).toFixed(2) : '?'}`
    })
    console.log(`${spot}: plan ${out.plan ?? '(not said)'} | ${stages.join(' | ')} | first ${AFTER} s: ${out.fps} FPS, longest ${out.longest} ms, ${out.over50} over 50 ms`)
  }
}
