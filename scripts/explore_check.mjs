/**
 * The Explore check: "use any vehicle" (game/borrow.ts), played by a script. Steps for scripts/drive.mjs:
 *
 *     npx vite preview --port 4173 &
 *     node --experimental-websocket scripts/drive.mjs scripts/explore_check.mjs
 *
 * BASE is the address of the build (the live game works too: it only needs `?debug`); SPAWN the
 * `?spawn=` place (shop-street); ONLY a comma-separated list of the parts to run (hail-late, hail-car, hail-auto,
 * hail-bus, hail-bike, parked-car, parked-bike, own, garage); OUT a file for the results as JSON.
 *
 * In Explore, on foot, it waves down a moving car, auto, bus and bike, and takes a parked car and a
 * parked bike. Each one it drives into a wall, into traffic, into a car parked in a kerbside row and
 * into a parked scooter, watching every frame that nothing ends up inside it. Then back to the
 * rider's own scooter, a crash on it (the box comes off, and is back on after), a crash on a borrowed
 * two-wheeler and on another vehicle from the Garage (no box). It prints pass or fail for each, and
 * exits with 1 if anything failed.
 *
 * It reads the game through its debug hooks: `__deliverItTraffic` (the vehicles in play, and the
 * traffic's world), `__deliverItScooter`, `__deliverItBorrow` and `__deliverItTuning` (game/borrow.ts),
 * `__deliverItSolidAt`, `__deliverItStore` and `__deliverIt` (the scene, where the hail marker and the
 * loose delivery box are found by name). It moves the rider by setting their place, and presses F as
 * a player does.
 *
 * Brought over from the explore-borrow-fixes branch (closed: the traffic-near-and-load branch made the
 * same fixes its own way) and read against that code: the rider's physics box is the traffic world's
 * `riderBox` (half sizes), and there is no "Waving down…" line on screen, only the marker.
 */
import { writeFileSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:4173'
const SPAWN = process.env.SPAWN ?? 'shop-street'
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null

/** What the checks hold the game to, in metres and seconds. */
const LIMITS = {
  /** A waved-down vehicle stands no further than this from the rider (its side to them). */
  stopsWithin: 6.5,
  /** "F · Get in" shows from this far. */
  getInFrom: 8,
  /** How deep one thing's outline may be inside another's for a frame or two as they hit. */
  overlap: 0.6,
}

/** Runs in the page: helpers every part uses, kept on `window.__x`. */
const LIB = `
window.__x = (() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const frame = () => new Promise((r) => requestAnimationFrame(r))
  const S = () => window.__deliverItScooter
  const B = () => window.__deliverItBorrow
  const W = () => window.__deliverItTraffic.world
  const V = () => window.__deliverItTraffic.vehicles
  const solid = (x, z, r) => window.__deliverItSolidAt(x, z, r)
  const key = (code, type = 'keydown') => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }))
  const press = async (code) => { key(code); await sleep(70); key(code, 'keyup') }
  const until = async (test, ms, every = 50) => { const end = performance.now() + ms; while (performance.now() < end) { const v = test(); if (v) return v; await sleep(every) } return null }
  const prompts = () => [...document.querySelectorAll('.prompt')].map((p) => p.textContent.replace(/\\s+/g, ' ').trim())
  const marker = () => { const m = window.__deliverIt?.scene.getObjectByName('hail-marker'); return !!m && m.visible }
  const looseBoxShown = () => { const m = window.__deliverIt?.scene.getObjectByName('loose-delivery-box'); return !!m && m.visible }
  const onGround = (v) => v.lane !== -1 && !v.body && !v.fallen && (v.deck ?? 0) < 0.5 && Math.abs(v.x) < 1e5
  const fwd = (h) => [Math.sin(h), Math.cos(h)]
  /** From a point to a vehicle's side, as the game measures it for waving one down. */
  const sideGap = (v, x, z) => {
    const [fx, fz] = fwd(v.heading)
    const spine = Math.max(0, v.halfLength - v.radius)
    const along = Math.max(-spine, Math.min(spine, (x - v.x) * fx + (z - v.z) * fz))
    return Math.hypot(x - (v.x + fx * along), z - (v.z + fz * along)) - v.radius
  }
  /** The vehicle the rider drives now, as an outline: half its width and half its length. */
  const mine = () => {
    const s = S(), b = B().vehicle, t = window.__deliverItTuning
    // A two-wheeler is a circle to the game, whatever its length (vehicle/tuning.ts); a cab is its real width and length.
    const radius = t ? t.radius : b ? b.radius : 0.6
    const halfLength = t ? t.halfLength : b ? b.halfLength : 0.6
    return { x: s.x, z: s.z, heading: s.heading, radius, halfLength }
  }
  /** The middles of the circles along an outline's length. */
  const circles = (o) => {
    const [fx, fz] = fwd(o.heading)
    const reach = Math.max(0, o.halfLength - o.radius)
    const n = Math.max(1, Math.ceil((reach * 2) / Math.max(0.3, o.radius)))
    const out = []
    for (let i = 0; i <= n; i++) { const a = reach === 0 ? 0 : -reach + (2 * reach * i) / n; out.push([o.x + fx * a, o.z + fz * a]) }
    return out
  }
  /** How deep two outlines are inside each other, in metres (0 or less: apart). */
  const overlap = (a, b) => {
    let deepest = -Infinity
    for (const [ax, az] of circles(a)) for (const [bx, bz] of circles(b)) deepest = Math.max(deepest, a.radius + b.radius - Math.hypot(ax - bx, az - bz))
    return deepest
  }
  /** How deep a point (with a radius) is inside the rider's vehicle. */
  const depthOf = (x, z, radius) => overlap(mine(), { x, z, heading: 0, radius, halfLength: radius })
  /** Whether the rider's vehicle is inside something solid: a building, a wall, a parked car in a row. */
  const insideSolid = () => { const o = mine(); return circles(o).some(([x, z]) => solid(x, z, o.radius * 0.55)) }
  const halt = () => { const s = S(); s.speed = 0; s.velocityX = 0; s.velocityZ = 0; s.steer = 0 }
  const place = (x, z, heading) => { const s = S(); s.x = x; s.z = z; s.heading = heading; halt() }
  const go = (speed) => { const s = S(); const [fx, fz] = fwd(s.heading); s.speed = speed; s.velocityX = fx * speed; s.velocityZ = fz * speed }
  const settle = async () => { key('KeyW', 'keyup'); await until(() => S().rider.phase === 'on' && S().crashLeft === 0, 20000); halt(); await sleep(150) }
  const afoot = () => S().rider.phase === 'afoot'
  const getOut = async () => {
    if (afoot()) return true
    await settle()
    for (let i = 0; i < 4 && !afoot(); i++) { halt(); await press('KeyF'); await until(afoot, 2500) }
    return afoot()
  }
  const walkTo = (x, z) => { const r = S().rider; r.x = x; r.z = z; r.walkX = 0; r.walkZ = 0; r.velocityX = 0; r.velocityZ = 0 }
  /** A straight run, clear of anything solid and of traffic, 'length' long towards (x, z), ending 'short' of it: where to start a drive at it. */
  const runUp = (x, z, length, short, width, ignore = null) => {
    for (let turn = 0; turn < 16; turn++) {
      const angle = (turn / 16) * Math.PI * 2
      const [dx, dz] = [Math.sin(angle), Math.cos(angle)]
      let clear = true
      for (let d = short; d <= length + 3 && clear; d += 0.6) if (solid(x + dx * d, z + dz * d, width + 0.25)) clear = false
      if (!clear) continue
      const sx = x + dx * length, sz = z + dz * length
      if (V().some((v) => v !== B().vehicle && v !== ignore && Math.abs(v.x) < 1e5 && Math.hypot(v.x - sx, v.z - sz) < 9)) continue
      return { x: sx, z: sz, heading: Math.atan2(-dx, -dz) }
    }
    return null
  }
  /** Drives at 'speed' from where it is for 'seconds', calling 'watch' every frame. */
  const drive = async (speed, seconds, watch) => {
    go(speed)
    key('KeyW')
    const end = performance.now() + seconds * 1000
    while (performance.now() < end) { await frame(); watch() }
    key('KeyW', 'keyup')
  }
  /** The first wall within reach along some direction from a point, with a clear run to it. */
  const findWall = (x, z, width, halfLength) => {
    let best = null
    for (let ring = 0; ring < 30 && !best; ring++) {
      const cx = x + (ring ? Math.sin(ring * 2.4) * ring * 3 : 0), cz = z + (ring ? Math.cos(ring * 2.4) * ring * 3 : 0)
      if (solid(cx, cz, halfLength + 0.6)) continue
      if (V().some((v) => v !== B().vehicle && Math.abs(v.x) < 1e5 && Math.hypot(v.x - cx, v.z - cz) < 9)) continue
      for (let turn = 0; turn < 24 && !best; turn++) {
        const angle = (turn / 24) * Math.PI * 2
        const [dx, dz] = [Math.sin(angle), Math.cos(angle)]
        let hit = 0
        for (let d = 1; d <= 30 && !hit; d += 0.3) if (solid(cx + dx * d, cz + dz * d, 0.15)) hit = d
        if (hit < halfLength + 7) continue
        // Met square on: the wall is as far off a little to either side.
        let square = true
        for (const side of [-0.7, 0.7]) {
          let beside = 0
          for (let d = hit - 1.5; d <= hit + 1.5 && !beside; d += 0.25) if (solid(cx + dx * d + dz * side, cz + dz * d - dx * side, 0.15)) beside = d
          if (!beside || Math.abs(beside - hit) > 0.5) square = false
        }
        if (!square) continue
        // Nothing beside the way there: it would be a scrape along a wall, not a drive into one.
        let clear = true
        for (let d = 0; d < hit - width - 1.2 && clear; d += 0.5) if (solid(cx + dx * d, cz + dz * d, width + 0.3)) clear = false
        if (clear) best = { x: cx, z: cz, heading: angle, distance: hit }
      }
    }
    return best
  }
  return { sleep, frame, S, B, W, V, solid, key, press, until, prompts, marker, looseBoxShown, onGround, fwd, sideGap, mine, circles, overlap, depthOf, insideSolid, halt, place, go, settle, afoot, getOut, walkTo, runUp, drive, findWall }
})()
`

/** Waves down a moving vehicle of one of `kinds`, and gets into it. */
const HAIL = (kinds, limits, late = false) => `
const x = window.__x, { S, B, V } = x
const kinds = ${JSON.stringify(kinds)}
const out = { hailed: false }
if (!(await x.getOut())) return JSON.stringify({ ...out, why: 'could not get off the vehicle' })
const moving = (v) => kinds.includes(v.kind) && x.onGround(v) && !v.taken && !v.halt && v.speed > 3.5
const nearestToMe = (v) => { const r = S().rider; let best = null, gap = 6; for (const o of V()) { if (!x.onGround(o) || o.taken === 'driven') continue; const g = x.sideGap(o, r.x, r.z); if (g < gap) { gap = g; best = o } } return best === v }
let target = null
for (let attempt = 0; attempt < 14 && !target; attempt++) {
  const r = S().rider
  const pick = await x.until(() => V().filter(moving).sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z))[attempt % 3] ?? V().filter(moving)[0], kinds.includes('bus') ? 40000 : 25000, 250)
  if (!pick) {
    // None about (buses keep to the roads with stops): over to a road they run on, to wait for one.
    const here = S().rider
    const lanes = (x.W().roadLanes ?? []).filter((l) => !l.closed && !l.inJunction && (!kinds.includes('bus') || l.buses) && !x.solid(l.startX + l.forwardZ * 5, l.startZ - l.forwardX * 5, 0.5)).sort((a, b) => Math.hypot(a.startX - here.x, a.startZ - here.z) - Math.hypot(b.startX - here.x, b.startZ - here.z))
    const lane = lanes[Math.min(lanes.length - 1, 20 + attempt * 60)]
    if (lane) x.walkTo(lane.startX + lane.forwardZ * 5, lane.startZ - lane.forwardX * 5)
    continue
  }
  // Stand at the kerb a little ahead of it, on its left.
  const [fx, fz] = x.fwd(pick.heading)
  let spot = null
  for (const side of [pick.radius + 2.2, pick.radius + 3.4, -(pick.radius + 2.6)]) for (const lead of [pick.speed * 1.1 + 5, pick.speed * 0.6 + 4, pick.speed * 1.8 + 6]) {
    const sx = pick.x + fx * lead + fz * side, sz = pick.z + fz * lead - fx * side
    if (!spot && !x.solid(sx, sz, 0.5)) spot = [sx, sz]
  }
  if (!spot) continue
  x.walkTo(spot[0], spot[1])
  // As it comes by: F, as soon as it's the one the prompt is for.
  const end = performance.now() + 7000
  while (performance.now() < end) {
    await x.frame()
    const r = S().rider
    if (!moving(pick)) break
    // Late: only once it has gone by, as a player who presses F a moment late does.
    const passed = (r.x - pick.x) * Math.sin(pick.heading) + (r.z - pick.z) * Math.cos(pick.heading) < -pick.halfLength - 1.5
    if ((!${late} || passed) && x.sideGap(pick, r.x, r.z) < (${late} ? 5.9 : 5) && nearestToMe(pick) && x.prompts().some((p) => /Drive/.test(p))) {
      out.speedAtHail = +pick.speed.toFixed(1)
      out.gapAtHail = +x.sideGap(pick, r.x, r.z).toFixed(1)
      x.key('KeyF'); await x.frame(); await x.frame(); x.key('KeyF', 'keyup')
      if (B().wanted === pick) target = pick
      break
    }
  }
}
if (!target) return JSON.stringify({ ...out, why: 'no moving ' + kinds.join('/') + ' came by to wave at' })
out.hailed = true
out.kind = target.kind
// While it pulls up: the line on screen and the marker on it.
await x.sleep(250)
out.markerWhileWaving = x.marker()
const began = performance.now()
await x.until(() => target.taken === 'empty' || target.lane === -1 || B().wanted !== target, 12000, 30)
out.stopped = target.taken === 'empty'
out.stopSeconds = +((performance.now() - began) / 1000).toFixed(1)
const r = S().rider
out.stopGap = +x.sideGap(target, r.x, r.z).toFixed(1)
await x.sleep(350)
out.promptsEmpty = x.prompts()
out.markerEmpty = x.marker()
// Stood within arm's reach, they're in it already (no key needed).
out.gotInAtOnce = B().vehicle === target
// Without walking a step: F from where they stand (it stood within ${limits.getInFrom} m).
await x.press('KeyF')
await x.until(() => B().vehicle === target, 1500)
out.gotInByKey = B().vehicle === target
if (!out.gotInByKey) {
  // As it was: only by walking right up to it.
  const [fx, fz] = x.fwd(target.heading)
  x.walkTo(target.x + fz * (target.radius + 1), target.z - fx * (target.radius + 1))
  await x.until(() => B().vehicle === target, 2500)
}
out.gotIn = B().vehicle === target
await x.until(() => S().rider.phase === 'on', 4000)
out.shape = x.W().riderBox ? [...x.W().riderBox].map((n) => +n.toFixed(2)) : null
out.size = [+target.radius.toFixed(2), +target.halfLength.toFixed(2)]
return JSON.stringify(out)
`

/** Takes a parked car from a kerbside row, or a parked bike (one standing loose, or in a row). */
const TAKE_PARKED = (car) => `
const x = window.__x, { S, B, W } = x
const out = { took: false }
if (!(await x.getOut())) return JSON.stringify({ ...out, why: 'could not get off the vehicle' })
const r = S().rider
const near = (list) => list.filter((p) => Math.abs(p.x) < 1e5).sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z)).slice(0, 12)
// A car with a parked scooter beside it isn't one to try: F takes the scooter, the nearer of the two.
const loneCar = (p) => p.car && !W().loose.some((o) => Math.abs(o.x) < 1e5 && Math.hypot(o.x - p.x, o.z - p.z) < 6)
const spots = ${car ? `near(B().kerbside.filter(loneCar))` : `[...near(W().loose.filter((p) => !p.body && !p.rotation)).slice(0, 6), ...near(B().kerbside.filter((p) => !p.car)).slice(0, 6)]`}
for (const spot of spots) {
  let stood = false
  for (let turn = 0; turn < 8 && !stood; turn++) {
    const sx = spot.x + Math.sin(turn * Math.PI / 4) * ${car ? 2.6 : 1.7}, sz = spot.z + Math.cos(turn * Math.PI / 4) * ${car ? 2.6 : 1.7}
    if (x.solid(sx, sz, 0.35)) continue
    x.walkTo(sx, sz)
    stood = true
  }
  if (!stood) continue
  const offered = await x.until(() => x.prompts().some((p) => /Drive/.test(p)), 1200)
  if (!offered) continue
  await x.press('KeyF')
  if (await x.until(() => B().vehicle, 1500)) break
}
if (!B().vehicle) return JSON.stringify({ ...out, why: 'no parked ${car ? 'car' : 'bike'} could be taken' })
if (${car} !== (B().vehicle.kind !== 'bike')) return JSON.stringify({ ...out, wrong: B().vehicle.kind, why: 'took a ' + B().vehicle.kind + ' instead' })
await x.until(() => S().rider.phase === 'on', 4000)
out.took = true
out.kind = B().vehicle.kind
out.shape = W().riderBox ? [...W().riderBox].map((n) => +n.toFixed(2)) : null
out.size = [+B().vehicle.radius.toFixed(2), +B().vehicle.halfLength.toFixed(2)]
out.boxOnIt = x.looseBoxShown()
return JSON.stringify(out)
`

/** Drives whatever the rider is on into a wall. */
const INTO_WALL = (speed) => `
const x = window.__x, { S } = x
await x.settle()
const me = x.mine()
const wall = x.findWall(S().x, S().z, me.radius, me.halfLength)
if (!wall) return JSON.stringify({ ran: false, why: 'no wall with a clear run to it nearby' })
x.place(wall.x, wall.z, wall.heading)
await x.sleep(200)
const crashes = S().crashCount
let inside = 0, frames = 0, furthest = 0, boxLoose = false, boxShown = false
await x.drive(${speed}, Math.max(2.2, wall.distance / ${speed} + 1.4), () => {
  frames++
  if (x.insideSolid()) inside++
  furthest = Math.max(furthest, Math.hypot(S().x - wall.x, S().z - wall.z))
  if (S().bag.loose) boxLoose = true
  if (x.looseBoxShown()) boxShown = true
})
return JSON.stringify({ ran: true, wallAt: +wall.distance.toFixed(1), went: +furthest.toFixed(1), framesInside: inside, frames, crashed: S().crashCount > crashes, boxLoose, boxShown })
`

/** Drives into the back of a vehicle in the traffic. `kinds`: which, or any. */
const INTO_TRAFFIC = (speed, kinds = null) => `
const x = window.__x, { S, B, V } = x
// Up to three runs: one it never catches (it turned off, or pulled away) says nothing either way.
let result = null
for (let run = 1; run <= 3; run++) {
result = await (async () => {
await x.settle()
const me = x.mine()
const kinds = ${JSON.stringify(kinds)}
let target = null, start = null
const ok = (v) => v !== B().vehicle && x.onGround(v) && !v.taken && (!kinds || kinds.includes(v.kind))
for (let attempt = 0; attempt < 60 && !start; attempt++) {
  const list = V().filter(ok).sort((a, b) => Math.hypot(a.x - S().x, a.z - S().z) - Math.hypot(b.x - S().x, b.z - S().z))
  for (const v of list) {
    const [fx, fz] = x.fwd(v.heading)
    const back = v.halfLength + me.halfLength + 5 + v.speed * 0.4
    const sx = v.x - fx * back, sz = v.z - fz * back
    let clear = true
    for (let d = 0; d <= back - v.halfLength && clear; d += 0.6) if (x.solid(sx + fx * d, sz + fz * d, me.radius + 0.2)) clear = false
    if (!clear || V().some((o) => o !== v && o !== B().vehicle && Math.abs(o.x) < 1e5 && x.overlap({ x: sx + fx * back / 2, z: sz + fz * back / 2, heading: v.heading, radius: me.radius + 0.3, halfLength: back / 2 + me.halfLength }, o) > 0)) continue
    target = v
    start = { x: sx, z: sz, heading: v.heading }
    break
  }
  if (!start) await x.sleep(500)
}
if (!start) return { ran: false, why: 'no traffic with a clear run up behind it' }
x.place(start.x, start.z, start.heading)
const crashes = S().crashCount
let deepest = -Infinity, hit = false, slowest = Infinity
await x.drive(Math.max(${speed}, target.speed + 7), 2.4, () => {
  if (target.body || target.fallen) hit = true
  else if (target.lane !== -1) deepest = Math.max(deepest, x.overlap(x.mine(), target))
  slowest = Math.min(slowest, Math.hypot(S().velocityX, S().velocityZ))
})
return { ran: true, target: target.kind, deepest: +deepest.toFixed(2), knockedOver: hit, slowedTo: +slowest.toFixed(1), crashed: S().crashCount > crashes, boxLoose: S().bag.loose, boxShown: x.looseBoxShown(), runs: run }
})()
if (!result.ran || result.knockedOver || result.deepest > -0.3) break
}
return JSON.stringify(result)
`

/** Drives into a car parked in a kerbside row (it's solid, as a wall is). */
const INTO_KERBSIDE = (speed) => `
const x = window.__x, { S, B } = x
await x.settle()
const me = x.mine()
const rows = B().kerbside.filter((p) => p.car && Math.abs(p.x) < 1e5).sort((a, b) => Math.hypot(a.x - S().x, a.z - S().z) - Math.hypot(b.x - S().x, b.z - S().z)).slice(0, 40)
let start = null, car = null
for (const item of rows) {
  start = x.runUp(item.x, item.z, me.halfLength + 8, me.halfLength + 2.2, me.radius)
  if (start) { car = item; break }
}
if (!start) return JSON.stringify({ ran: false, why: 'no kerbside car with a clear run to it nearby' })
x.place(start.x, start.z, start.heading)
await x.sleep(200)
let inside = 0, nearest = Infinity
await x.drive(${speed}, 2.6, () => {
  if (x.insideSolid()) inside++
  nearest = Math.min(nearest, -x.depthOf(car.x, car.z, 0.5))
})
return JSON.stringify({ ran: true, framesInside: inside, nearest: +nearest.toFixed(2), stillThere: Math.abs(car.x) < 1e5 })
`

/** Drives into a parked scooter standing loose: it's knocked away, never passed through. */
const INTO_PARKED_SCOOTER = (speed) => `
const x = window.__x, { S, W } = x
await x.settle()
const me = x.mine()
const loose = W().loose.filter((p) => Math.abs(p.x) < 1e5 && !p.rotation).sort((a, b) => Math.hypot(a.x - S().x, a.z - S().z) - Math.hypot(b.x - S().x, b.z - S().z)).slice(0, 30)
// Up to three tries: a run that's stopped short by something else (a pole, a person) never meets it, and says nothing either way.
let tries = 0, last = null
for (const item of loose) {
  if (tries >= 3) break
  if (W().loose.some((o) => o !== item && Math.hypot(o.x - item.x, o.z - item.z) < 2.5)) continue
  const start = x.runUp(item.x, item.z, me.halfLength + 9, 1.4, me.radius)
  if (!start) continue
  tries++
  await x.settle()
  x.place(start.x, start.z, start.heading)
  await x.sleep(300)
  const from = { x: item.x, z: item.z }
  let deepest = -Infinity
  await x.drive(${speed}, 2.2, () => { deepest = Math.max(deepest, x.depthOf(item.x, item.z, 0.3)) })
  last = { ran: true, deepest: +deepest.toFixed(2), moved: +Math.hypot(item.x - from.x, item.z - from.z).toFixed(1), tries }
  if (last.moved > 0.3 || deepest > -0.2) return JSON.stringify(last)
}
return JSON.stringify(last ?? { ran: false, why: 'no parked scooter with a clear run to it nearby' })
`

/** Knocks a two-wheeler in the traffic over, then drives into it where it lies. */
const INTO_FALLEN_BIKE = `
const x = window.__x, { S, B, V } = x
await x.settle()
const me = x.mine()
let bike = null
for (let attempt = 0; attempt < 30 && !bike; attempt++) {
  bike = V().find((v) => v !== B().vehicle && Math.abs(v.x) < 1e5 && v.lane !== -1 && v.kind === 'bike' && (v.fallen || v.body) && Math.hypot(v.x - S().x, v.z - S().z) < 80) ?? null
  if (!bike) await x.sleep(200)
}
if (!bike) return JSON.stringify({ ran: false, why: 'no fallen bike nearby' })
// Once it has come to rest.
await x.sleep(1500)
const start = x.runUp(bike.x, bike.z, me.halfLength + 7, 2.2, me.radius, bike)
if (!start) return JSON.stringify({ ran: false, why: 'no clear run to the fallen bike' })
x.place(start.x, start.z, start.heading)
await x.sleep(200)
let deepest = -Infinity
await x.drive(6, 2.4, () => { if (bike.lane !== -1 && (bike.fallen || bike.body)) deepest = Math.max(deepest, x.depthOf(bike.x, bike.z, 0.3)) })
return JSON.stringify({ ran: true, deepest: +deepest.toFixed(2) })
`

/** Back to the rider's own scooter, where it was left. */
const BACK_TO_OWN = `
const x = window.__x, { S, B, W } = x
const out = {}
if (!B().own) return JSON.stringify({ back: !B().vehicle, why: 'not on a borrowed vehicle' })
if (!(await x.getOut())) return JSON.stringify({ back: false, why: 'could not get out' })
const own = B().own
x.walkTo(own.x + Math.cos(own.heading) * 1.1, own.z - Math.sin(own.heading) * 1.1)
out.prompt = await x.until(() => x.prompts().find((p) => /your/.test(p)), 2000)
await x.press('KeyF')
await x.until(() => !B().vehicle && S().rider.phase === 'on', 4000)
out.back = !B().vehicle && S().rider.phase === 'on'
out.at = Math.hypot(S().x - own.x, S().z - own.z) < 0.5
out.shape = W().riderBox ? [...W().riderBox].map((n) => +n.toFixed(2)) : null
out.boxLoose = S().bag.loose
return JSON.stringify(out)
`

/** After a crash: once the rider is back on, where the box is. */
const AFTER_CRASH = `
const x = window.__x, { S } = x
await x.settle()
return JSON.stringify({ on: S().rider.phase === 'on', boxLoose: S().bag.loose, boxShown: x.looseBoxShown() })
`

export async function run(page) {
  const results = []
  // `pass` null: skipped, as the check couldn't be set up here (no wall with a clear run, nothing it was aimed at reached). Not a failure, and said so.
  const report = (name, pass, detail = '') => {
    results.push({ name, pass, detail })
    console.log(`${pass === null ? 'SKIP' : pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  }
  const ranOr = (result, pass) => (result.ran ? pass : null)
  const ask = async (code) => JSON.parse(await page.evaluate(code))
  const wants = (part) => !ONLY || ONLY.includes(part)

  await page.goto(`${BASE}/?debug=1&spawn=${SPAWN}&hour=11&weather=clear`, 2500)
  await page.evaluate(`const explore = () => [...document.querySelectorAll('.menu-button')].find((b) => /explore/i.test(b.textContent)); for (let i = 0; i < 160 && !explore(); i++) await new Promise((r) => setTimeout(r, 250)); explore().click()`)
  await page.evaluate(`const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 100 && !document.querySelector('.loading-screen'); i++) await sleep(50); for (let i = 0; i < 900 && (document.querySelector('.loading-screen') || !window.__deliverItScooter || !window.__deliverItTraffic); i++) await sleep(100)`)
  await page.evaluate(`window.__awake = setInterval(() => { window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); const sky = window.__deliverItSky; if (sky) { sky.hours = 11; sky.weather = 'clear'; sky.weatherLeft = 9999; sky.rain = 0 } }, 400); window.__deliverItQuality?.('low')`)
  await page.evaluate(LIB)
  // Traffic takes a moment to come out.
  await page.sleep(6000)
  const hooks = await ask(`return JSON.stringify({ explore: window.__deliverItStore.getState().explore, borrow: !!window.__deliverItBorrow, traffic: window.__deliverItTraffic.vehicles.filter((v) => v.lane !== -1 && Math.abs(v.x) < 1e5).length })`)
  report('Explore starts, with traffic out', hooks.explore && hooks.borrow && hooks.traffic > 5, `${hooks.traffic} vehicles`)

  /** Everything a borrowed vehicle is driven into. */
  const battery = async (label, { twoWheeler }) => {
    const wall = await ask(INTO_WALL(twoWheeler ? 7 : 12))
    report(`${label}: into a wall, it stops at it`, ranOr(wall, wall.framesInside === 0), wall.ran ? `wall at ${wall.wallAt} m, went ${wall.went} m, ${wall.framesInside} of ${wall.frames} frames inside it` : wall.why)
    const traffic = await ask(INTO_TRAFFIC(twoWheeler ? 9 : 13))
    report(`${label}: into traffic, it hits it`, !traffic.ran ? null : traffic.deepest >= LIMITS.overlap ? false : traffic.knockedOver || traffic.deepest > -0.3 ? true : null, traffic.ran ? `a ${traffic.target}; deepest overlap ${traffic.deepest} m${traffic.knockedOver ? ', knocked over' : ''}` : traffic.why)
    const row = await ask(INTO_KERBSIDE(twoWheeler ? 6 : 9))
    report(`${label}: into a car parked in a kerbside row, it stops at it`, ranOr(row, row.framesInside === 0 && row.nearest > -0.3), row.ran ? `${row.framesInside} frames inside it, nearest ${row.nearest} m` : row.why)
    const parked = await ask(INTO_PARKED_SCOOTER(twoWheeler ? 6 : 10))
    report(`${label}: into a parked scooter, it's knocked away`, !parked.ran ? null : parked.deepest >= LIMITS.overlap ? false : parked.moved > 0.3 ? true : parked.deepest < -0.5 ? null : false, parked.ran ? `deepest ${parked.deepest} m inside, it moved ${parked.moved} m` : parked.why)
    if (!twoWheeler) {
      const knock = await ask(INTO_TRAFFIC(14, ['bike']))
      const fallen = knock.ran ? await ask(INTO_FALLEN_BIKE) : { ran: false, why: knock.why }
      report(`${label}: into a fallen bike, it's pushed, not passed through`, ranOr(fallen, fallen.deepest < LIMITS.overlap), fallen.ran ? `deepest ${fallen.deepest} m inside` : fallen.why)
    }
    const after = await ask(AFTER_CRASH)
    report(`${label}: no delivery box fell from it`, !after.boxLoose && !after.boxShown && !wall.boxShown && !traffic.boxShown)
  }
  /** The rider's shape in the physics world is the vehicle's: a little inside its outline. */
  const shapeFits = (shape, size, twoWheeler) => !!shape && (twoWheeler ? shape[0] < 0.45 && shape[2] < 0.7 : shape[0] <= size[0] && shape[0] > size[0] - 0.4 && shape[2] <= size[1] && shape[2] > size[1] - 0.5)

  if (wants('hail-late')) {
    // Waved at a moment late, as it goes by: it still pulls up close, and F gets in from where the rider stands.
    const hail = await ask(HAIL(['sedan', 'hatchback', 'suv', 'mpv'], LIMITS, true))
    report('A car waved at as it goes by: stops within 6 m of the rider', hail.hailed && hail.stopped && hail.stopGap <= LIMITS.stopsWithin, hail.hailed ? `a ${hail.kind} at ${hail.speedAtHail} m/s, ${hail.gapAtHail} m off; stood ${hail.stopGap} m off after ${hail.stopSeconds} s` : hail.why)
    if (hail.hailed) report('A car waved at as it goes by: F gets in from there', hail.gotInByKey, `prompts: ${hail.promptsEmpty.join(' | ') || 'none'}`)
  }
  const hails = [['hail-car', 'car', ['sedan', 'hatchback', 'suv']], ['hail-auto', 'auto', ['auto']], ['hail-bus', 'bus', ['bus']], ['hail-bike', 'bike', ['bike']]]
  for (const [part, label, kinds] of hails) {
    if (!wants(part)) continue
    const hail = await ask(HAIL(kinds, LIMITS))
    report(`A moving ${label}: waved down`, hail.hailed && hail.stopped, hail.hailed ? `a ${hail.kind} at ${hail.speedAtHail} m/s, ${hail.gapAtHail} m off; stood after ${hail.stopSeconds} s` : hail.why)
    if (!hail.hailed) continue
    report(`A moving ${label}: stops within 6 m of the rider`, hail.stopped && hail.stopGap <= LIMITS.stopsWithin, `${hail.stopGap} m`)
    report(`A moving ${label}: a marker on it while it pulls up`, hail.markerWhileWaving, `marker ${hail.markerWhileWaving}`)
    report(`A moving ${label}: "F · Get in" once it's empty, and F gets in`, hail.gotInAtOnce || (hail.promptsEmpty.some((p) => /Get (in|on)/.test(p)) && hail.gotInByKey), hail.gotInAtOnce ? `it stood ${hail.stopGap} m off, within arm's reach: in it at once` : `prompts: ${hail.promptsEmpty.join(' | ') || 'none'}; F ${hail.gotInByKey ? 'got in' : 'did nothing'}`)
    if (!hail.gotIn) continue
    report(`A moving ${label}: the rider's shape is the ${label}'s size`, shapeFits(hail.shape, hail.size, label === 'bike'), `shape ${hail.shape ? `${(hail.shape[0] * 2).toFixed(1)} × ${(hail.shape[2] * 2).toFixed(1)}` : 'unknown'} m, the ${hail.kind} ${(hail.size[0] * 2).toFixed(1)} × ${(hail.size[1] * 2).toFixed(1)} m`)
    await battery(`Borrowed ${label}`, { twoWheeler: label === 'bike' })
    if (label === 'bike') {
      const crash = await ask(INTO_WALL(15))
      const after = await ask(AFTER_CRASH)
      report('Borrowed bike: a crash, and no delivery box appears or falls', ranOr(crash, crash.crashed && !crash.boxLoose && !crash.boxShown && !after.boxShown), crash.ran ? `crashed ${crash.crashed}, box loose ${crash.boxLoose}, box drawn ${crash.boxShown}` : crash.why)
    }
  }

  for (const [part, label, car] of [['parked-car', 'parked car', true], ['parked-bike', 'parked bike', false]]) {
    if (!wants(part)) continue
    const took = await ask(TAKE_PARKED(car))
    report(`A ${label}: taken with F`, took.took, took.took ? `a ${took.kind}` : took.why)
    if (!took.took) continue
    report(`A ${label}: the rider's shape is its size`, shapeFits(took.shape, took.size, !car), `shape ${took.shape ? `${(took.shape[0] * 2).toFixed(1)} × ${(took.shape[2] * 2).toFixed(1)}` : 'unknown'} m, the ${took.kind} ${(took.size[0] * 2).toFixed(1)} × ${(took.size[1] * 2).toFixed(1)} m`)
    await battery(`Borrowed ${label}`, { twoWheeler: !car })
    if (!car) {
      const crash = await ask(INTO_WALL(15))
      const after = await ask(AFTER_CRASH)
      report('Borrowed parked bike: a crash, and no delivery box appears or falls', ranOr(crash, crash.crashed && !crash.boxLoose && !crash.boxShown && !after.boxShown), crash.ran ? `crashed ${crash.crashed}, box loose ${crash.boxLoose}, box drawn ${crash.boxShown}` : crash.why)
    }
  }

  if (wants('own')) {
    const back = await ask(BACK_TO_OWN)
    report('Back to your own scooter', back.back && back.at !== false, back.back ? `prompt "${back.prompt ?? ''}"` : back.why)
    report('Own scooter: the rider\'s shape is the scooter\'s again', !!back.shape && back.shape[0] < 0.45 && back.shape[2] < 0.7 && !back.boxLoose, back.shape ? `shape ${(back.shape[0] * 2).toFixed(1)} × ${(back.shape[2] * 2).toFixed(1)} m` : 'shape unknown')
    const traffic = await ask(INTO_TRAFFIC(12))
    const afterTraffic = await ask(AFTER_CRASH)
    report('Own scooter: into traffic, it hits it', ranOr(traffic, traffic.deepest < LIMITS.overlap), traffic.ran ? `a ${traffic.target}; deepest overlap ${traffic.deepest} m` : traffic.why)
    report('Own scooter: the box is back on after that', afterTraffic.on && !afterTraffic.boxLoose && !afterTraffic.boxShown)
    const crash = await ask(INTO_WALL(15))
    report('Own scooter: a crash knocks the delivery box off', ranOr(crash, crash.crashed && crash.boxLoose && crash.boxShown), crash.ran ? `crashed ${crash.crashed}, box loose ${crash.boxLoose}, box drawn ${crash.boxShown}` : crash.why)
    const after = await ask(AFTER_CRASH)
    report('Own scooter: the box is back on once the rider is up', after.on && !after.boxLoose && !after.boxShown)
  }

  if (wants('garage')) {
    // Another vehicle of the rider's own, as the Garage or GaadiGo hands one over: mid-crash, with the box in the road.
    const crash = await ask(INTO_WALL(15))
    const swapped = await ask(`const x = window.__x; const before = { loose: x.S().bag.loose, shown: x.looseBoxShown() }; window.__deliverItStore.getState().setVehicle('bike'); await x.sleep(400); return JSON.stringify({ before, loose: x.S().bag.loose, shown: x.looseBoxShown(), id: window.__deliverItStore.getState().vehicleId })`)
    // No crash to set it up (no wall near enough), or the rider up again before the change: nothing in the road to test.
    report('Another vehicle from the Garage, with the box in the road: the box is gone', !crash.ran || !swapped.before.loose ? null : swapped.id === 'bike' && !swapped.loose && !swapped.shown, `before: loose ${swapped.before.loose}; after: loose ${swapped.loose}, drawn ${swapped.shown}`)
    const second = await ask(INTO_WALL(15))
    const after = await ask(AFTER_CRASH)
    report('Another vehicle from the Garage: a crash, and no delivery box appears or falls', !second.ran ? null : second.crashed && !second.boxLoose && !second.boxShown && !after.boxLoose && !after.boxShown, second.ran ? `crashed ${second.crashed}, box loose ${second.boxLoose}, box drawn ${second.boxShown}` : second.why)
    await page.evaluate(`window.__deliverItStore.getState().setVehicle('scooter')`)
  }

  const errors = page.logs.filter((l) => /^exception|^error/.test(l) && !/Clock|KTX2|non-indexed|favicon|posthog/i.test(l)).slice(0, 8)
  report('No errors in the console', errors.length === 0, errors.join(' ;; '))

  const failed = results.filter((r) => r.pass === false)
  const skipped = results.filter((r) => r.pass === null)
  console.log(`\n${results.length - failed.length - skipped.length} of ${results.length} passed, ${skipped.length} skipped${failed.length ? `; failed: ${failed.map((r) => r.name).join('; ')}` : ''}`)
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(results, null, 1))
  if (failed.length) process.exitCode = 1
}
