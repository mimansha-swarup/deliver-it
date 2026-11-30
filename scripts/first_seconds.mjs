/**
 * The load and the first seconds of riding: Explore pressed at once on each spot, the time to the
 * cover lifting, and the frames of the first `AFTER` seconds once it has (frames a second, the
 * longest frame, how many over 50 ms). For scripts/drive.mjs, headless (a window can take the keyboard):
 *
 *     npx vite preview --port 4173 &
 *     SPOTS=27th-main node --experimental-websocket scripts/drive.mjs scripts/first_seconds.mjs
 */
const BASE = process.env.BASE ?? 'http://localhost:4173'
const SPOTS = (process.env.SPOTS ?? '27th-main,hosur-road').split(',')
const AFTER = Number(process.env.AFTER ?? 2)

export async function run(page) {
  for (const spot of SPOTS) {
    await page.goto(`${BASE}/?debug&spawn=${spot}&hour=18&weather=clear`, 500)
    await page.evaluate(`for (let i = 0; i < 400 && ![...document.querySelectorAll('.menu-button')].some((b) => /explore/i.test(b.textContent)); i++) await new Promise((r) => setTimeout(r, 50)); window.__pressed = performance.now(); [...document.querySelectorAll('.menu-button')].find((b) => /explore/i.test(b.textContent)).click()`)
    const out = await page.evaluate(`
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      for (let i = 0; i < 1200 && !(window.__deliverItLoad?.() ?? []).some((m) => m.label.startsWith('cover lifts')); i++) await sleep(20)
      const lifted = performance.now()
      const frames = []
      let last = 0
      await new Promise((done) => { const tick = (t) => { if (last) frames.push(t - last); last = t; if (performance.now() - lifted < ${AFTER * 1000}) requestAnimationFrame(tick); else done() }; requestAnimationFrame(tick) })
      const mark = (window.__deliverItLoad() ?? []).find((m) => m.label.startsWith('cover lifts'))
      return JSON.stringify({ toLift: +((lifted - window.__pressed) / 1000).toFixed(2), fps: +(frames.length / ${AFTER}).toFixed(1), longest: Math.round(Math.max(...frames)), over50: frames.filter((f) => f > 50).length, cover: mark?.label, timeline: (window.__deliverItLoad() ?? []).map((m) => (m.at / 1000).toFixed(2) + " " + m.label).join(" | ") })`)
    console.log(spot, out)
  }
}
