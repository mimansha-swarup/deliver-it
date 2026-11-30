/**
 * Makes the planned city shipped with the game (src/world/planBake.ts): the first steps of planning,
 * done once by the game itself in a browser, written to public/data/hsr-plan.json. Run it after any
 * change to the map's files or to how buildings are set back, shops put in or plots built on: until
 * it's run, the game plans those steps itself on every load (correct, two seconds slower), and says
 * so in the console. Steps for scripts/drive.mjs:
 *
 *     npm run build && npx vite preview --port 4173 &
 *     node --experimental-websocket scripts/drive.mjs scripts/bake_plan.mjs
 *     npm run build   # again, so the build ships the new file
 *
 * BASE is the address of the build. It must be the build of the code that will ship: the file
 * carries that build's fingerprint (`__PLAN_HASH__`), and a build of other code won't use it.
 */
import { writeFileSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:4173'
const OUT = process.env.OUT ?? 'public/data/hsr-plan.json'

export async function run(page) {
  // The city is planned on the title screen as soon as the map is in: nothing needs pressing.
  await page.goto(`${BASE}/?bakeplan`, 500)
  const length = await page.evaluate(`for (let i = 0; i < 1200 && !window.__deliverItPlanBake; i++) await new Promise((r) => setTimeout(r, 100)); return (window.__deliverItPlanBake ?? '').length`)
  if (!length) throw new Error('The game never finished planning the city (no __deliverItPlanBake)')
  // Read back in pieces: one string of tens of megabytes through the debugging protocol stalls.
  const PIECE = 500_000
  let text = ''
  for (let from = 0; from < length; from += PIECE) {
    text += await page.evaluate(`return window.__deliverItPlanBake.slice(${from}, ${from + PIECE})`)
    if (process.env.VERBOSE) console.log(`read ${text.length} of ${length}`)
  }
  const bake = JSON.parse(text)
  writeFileSync(OUT, text)
  console.log(`Wrote ${OUT}: ${(text.length / 1e6).toFixed(1)} MB, fingerprint ${bake.hash}, ${bake.buildings.length} buildings before infill, ${bake.infill.buildings.length} added by it`)
}
