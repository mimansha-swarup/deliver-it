import { fetchPackedData } from '../game/packedData'
import { addFootprint, addPost, type CollisionWorld } from './collision'
import type { GroundPoint } from './worldUtils'
import type { Infill } from './infillPlots'
import type { BuildingFeature } from './mapData'
import type { SetbackReport } from './buildingSetback'

/*
 * The first steps of planning the city, done once ahead and shipped with the game: buildings set
 * back from the roads (buildingSetback.ts), shops put in their ground floors (streetPresets.ts) and
 * the empty plots built on (infillPlots.ts). They come out the same every time for the same map and
 * the same rules, and were two seconds of every load, on the way between pressing Play and riding
 * when it's pressed at once. (The house kit's plan was tried too: 0.8 s more, but 7 MB more to
 * download, gzipped, so it's planned here as before.)
 *
 * The planned result (public/data/hsr-plan.json, made by scripts/bake_plan.mjs from a build of the
 * game with `?bakeplan`) carries the fingerprint of what made it (`__PLAN_HASH__`, vite.config.ts: the
 * source of these steps and every file they import, and the map's files). It's used only when that
 * matches this build's: after any change to them the game plans these steps itself, as before, and
 * says so in the console, until the script is run again. `?check` shows both give the same city.
 */

/** Where the planned result is, beside the map's files. */
export const PLAN_BAKE_URL = '/data/hsr-plan.json'

/** What infill adds to the collision world, in order, for the planned result to add again. */
export type Solid = ['footprint', GroundPoint[]] | ['post', number, number, number]

/**
 * A building after the setback and the shops: one the setback left as the map has it, by its place
 * in the map's list and its kind now (a ground-floor shop may have made it one), or the whole
 * building where it was trimmed or replaced. Most are left as they are: this halves the file.
 */
type PackedBuilding = [index: number, kind: BuildingFeature['kind']] | BuildingFeature

export type PlanBake = {
  hash: string
  /** How many buildings the map had before the setback: a check that it's this map. */
  mapBuildings: number
  /** Every building after the setback and the ground-floor shops, before infill (`packBuildings`). */
  buildings: PackedBuilding[]
  setback: { report: SetbackReport; plots: GroundPoint[][] }
  groundFloorShops: number
  infill: Infill
}

/** `?bakeplan`: plan these steps here (never from a planned result) and keep them to be saved, as `__deliverItPlanBake`. */
export const BAKING = typeof location !== 'undefined' && new URLSearchParams(location.search).has('bakeplan')

/**
 * Why the planned city wasn't used, for `sayPlanUse`: set where it's turned down. Null while nothing has.
 */
let rejected: string | null = null

/** How the planned result's download is going: bytes in, of how many (0 until the answer says), since when. */
const download = { received: 0, total: 0, started: 0, done: false }

/** Reads a response a chunk at a time, counting into `download`. */
async function countedDownload(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`${url} answered ${response.status}`)
  download.total = Number(response.headers.get('content-length') ?? 0)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    download.received += value.length
  }
  return new Blob(chunks as BlobPart[]).arrayBuffer()
}

let loading: Promise<PlanBake | null> | null = null

/**
 * The planned result, if there's one for this build and map; null when there's none, it's stale, or it's
 * being made. Started as the page opens (game/preload.ts), beside the map, and the same download after.
 */
export function loadPlanBake(): Promise<PlanBake | null> {
  loading ??= readPlanBake()
  return loading
}

async function readPlanBake(): Promise<PlanBake | null> {
  if (BAKING) {
    rejected = 'being made (?bakeplan)'
    return null
  }
  download.started = performance.now()
  try {
    const bake = JSON.parse(new TextDecoder().decode(await fetchPackedData(PLAN_BAKE_URL, countedDownload))) as PlanBake
    download.done = true
    if (bake.hash !== __PLAN_HASH__) {
      rejected = `made from other code or another map (its fingerprint ${bake.hash}, this build's ${__PLAN_HASH__}): run scripts/bake_plan.mjs and build again`
      return null
    }
    return bake
  } catch (error) {
    rejected = `couldn't be read (${error instanceof Error ? error.message : String(error)})`
    return null
  }
}

/**
 * Waits for the planned result once the map is read, for as long as it's still quicker than planning
 * those steps here: at most `BAKE_WAIT.most` ms, and less once, from the bytes in so far and how fast
 * they've come, it can't be in by then (but not before `BAKE_WAIT.least`, when there's little to go
 * on). Planning them here takes about two seconds on a quick laptop, four on a slower one; reading the
 * planned result, a quarter of one. It was 1.5 s, whatever: on a first visit, with nothing in the
 * browser's cache, the 1.9 MB file was still coming then, and a new player planned the city here.
 */
export async function waitForPlanBake(): Promise<PlanBake | null> {
  const bake = loadPlanBake()
  const from = performance.now()
  let settled = false
  void bake.finally(() => (settled = true))
  for (;;) {
    if (settled) return bake
    const now = performance.now()
    const waited = now - from
    const left = download.total - download.received
    const rate = download.received / Math.max(1, now - download.started)
    // When it would be in at this rate, with time to read it. Nothing to go on yet (no answer, no bytes): wait on, to `most`.
    const due = download.total > 0 && rate > 0 ? waited + left / rate + BAKE_WAIT.reading : 0
    if (waited >= BAKE_WAIT.most || (waited >= BAKE_WAIT.least && due > BAKE_WAIT.most)) {
      const kb = (bytes: number) => Math.round(bytes / 1024)
      rejected ??= `not in within ${(waited / 1000).toFixed(1)} s of the map (${kb(download.received)} of ${download.total ? kb(download.total) : '?'} KB, ${Math.round(rate * 8 / 1000 * 10) / 10} Mbit/s): quicker to plan here`
      return null
    }
    await new Promise((done) => setTimeout(done, 50))
  }
}

/**
 * Says once, in the console, whether the planned city was used, and if not, why not: "[plan] used"
 * or "[plan] rejected: …". Also kept as `__deliverItPlanUse`, for scripts. Called once planning starts.
 */
export function sayPlanUse(used: boolean, buildings: number, bake: PlanBake | null | undefined) {
  if (!used && !rejected && bake) rejected = `for another map (${bake.mapBuildings} buildings, this map has ${buildings})`
  const words = used ? 'used' : `rejected: ${rejected ?? 'not there'}`
  console.info(`[plan] ${words}`)
  ;(window as unknown as { __deliverItPlanUse?: string }).__deliverItPlanUse = words
}

/**
 * The buildings after the setback and the shops, against the map's own list and each one's outline
 * as the map had it (`rings`, taken before the setback, which trims an outline by putting a new ring
 * in its place): the ones left as they were, by their place in it.
 */
export function packBuildings(buildings: BuildingFeature[], map: BuildingFeature[], rings: unknown[]): PackedBuilding[] {
  const placeOf = new Map(map.map((building, index) => [building, index]))
  return buildings.map((building) => {
    const index = placeOf.get(building)
    return index !== undefined && building.geometry.coordinates[0] === rings[index] && building.geometry.coordinates.length === 1 && building.civicUse === undefined ? [index, building.kind] : building
  })
}

/** The buildings again from `packBuildings`' list and the map's own (the same objects, as they'd have been). */
export function unpackBuildings(packed: PackedBuilding[], map: BuildingFeature[]): BuildingFeature[] {
  return packed.map((item) => {
    if (!Array.isArray(item)) return item
    const building = map[item[0]]
    building.kind = item[1]
    return building
  })
}

/**
 * Waiting for the planned result after the map is read, in milliseconds (`waitForPlanBake`): at most
 * `most`, about what planning those steps here costs a slower laptop; at least `least` before giving up
 * on an estimate; and `reading`, what unpacking and reading it takes once it's in.
 */
export const BAKE_WAIT = { most: 3500, least: 500, reading: 250 }

/**
 * The planned steps' numbers rounded, in place, as they're made and as they're saved: a position in
 * degrees (a GeoJSON `coordinates`, a `lat` or `lng`) to 7 places (about a centimetre), and every other
 * number (metres, radians) to 3 (a millimetre). The saved file is half the size for it (1.9 MB gzipped
 * was 0.9). Done to the planning here too, at the same steps, so a city planned here is the same, to the
 * last digit, as one read from the file. Arrays and objects stay the same ones (`packBuildings` knows a
 * building by its outline's identity).
 */
export function roundPlan(value: unknown, degrees = false): void {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const item = value[i]
      if (typeof item === 'number') value[i] = degrees ? roundTo(item, 1e7) : roundTo(item, 1e3)
      else if (item && typeof item === 'object') roundPlan(item, degrees)
    }
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    for (const key in record) {
      const item = record[key]
      const inDegrees = degrees || key === 'coordinates' || key === 'lat' || key === 'lng'
      if (typeof item === 'number') record[key] = inDegrees ? roundTo(item, 1e7) : roundTo(item, 1e3)
      else if (item && typeof item === 'object' && key !== 'properties') roundPlan(item, inDegrees)
    }
  }
}

/** A number rounded to 1/scale: the nearest double to that decimal, as the file's JSON reads back. */
export function roundTo(value: number, scale: number): number {
  return Math.round(value * scale) / scale
}

/** Whether a planned result is for this map (it's the same build: the fingerprint matched). */
export function bakeFits(bake: PlanBake | null | undefined, buildings: BuildingFeature[]): bake is PlanBake {
  return !!bake && bake.mapBuildings === buildings.length
}

/** Adds infill's solids to the collision world again, in the order it added them. */
export function replaySolids(collisions: CollisionWorld, solids: Solid[]) {
  for (const solid of solids) {
    if (solid[0] === 'footprint') addFootprint(collisions, solid[1])
    else addPost(collisions, solid[1], solid[2], solid[3])
  }
}

/** With `?bakeplan`: the result, to be read by scripts/bake_plan.mjs. */
export function keepBake(bake: PlanBake) {
  ;(window as unknown as { __deliverItPlanBake?: string }).__deliverItPlanBake = JSON.stringify(bake)
}
