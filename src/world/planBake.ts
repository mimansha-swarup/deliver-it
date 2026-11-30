import { fetchPackedJson } from '../game/packedData'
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

/** The planned result, if there's one for this build and map. Fetched beside the map; null when there's none, it's stale, or it's being made. */
export async function loadPlanBake(): Promise<PlanBake | null> {
  if (BAKING) {
    rejected = 'being made (?bakeplan)'
    return null
  }
  try {
    const bake = await fetchPackedJson<PlanBake>(PLAN_BAKE_URL)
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

/** It came too late: it isn't waited for more than `BAKE_WAIT` ms after the map (mapData.ts). */
export function bakeTooLate() {
  rejected ??= `not in within ${BAKE_WAIT} ms of the map`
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

/** Waits for the planned result no longer than this after the map, in milliseconds: on a slow connection, planning it here is quicker. */
export const BAKE_WAIT = 1500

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
