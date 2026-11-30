import { addFootprint, addPost, isNearBuilding, type CollisionWorld } from './collision'
import { replaySolids, roundTo, type Solid } from './planBake'
import type { BuildingFeature, LineFeature, PolygonFeature } from './mapData'
import { isClearOfRoads, type RoadIndex, type RoadPiece } from './props'
import type { ConstructionSite } from './sitePlacement'
import type { StiltVehicle } from './houseKit'
import { streetPresetOf, streetRandom, type StreetPresetName } from './streetPresets'
import type { PlaceOfWorship } from './worship'
import { isInsideBounds, isInsideOutline, lonLatToWorld, WORLD_ORIGIN, type GroundPoint, type LonLat } from './worldUtils'

/*
 * Filling the empty plots beside the streets (ART_DIRECTION.md: a street with
 * life in it; no bare fields along the road). OSM maps only some of HSR's
 * buildings, so long stretches of road had nothing beside them but red soil.
 * Each preset street's sides are walked, and wherever a plot's worth of ground
 * beside the footpath is clear of buildings, roads, parks and the like, it's
 * built on, as such a street would be:
 *
 * - residential: houses, set back behind a compound wall (houseKit.ts gives them
 *   walls, gates and tanks), some with a car in the yard; now and then a
 *   building site instead;
 * - shop streets: buildings with shops on the ground floor;
 * - main roads: shops and showrooms, now and then a hoarding on a gap, and,
 *   where a long gap allows, a petrol pump or a small roadside temple.
 *
 * The buildings are added to the map's own list, so every part of the world
 * that dresses, draws and makes solid the map's buildings treats them alike.
 * Each choice is seeded from the street and the spot, so a street is filled the
 * same way on every visit.
 */

/** A hoarding on two posts, facing the road. */
export type Hoarding = { x: number; z: number; rotation: number; width: number; poster: number }

export type Infill = {
  buildings: BuildingFeature[]
  sites: ConstructionSite[]
  parkedCars: StiltVehicle[]
  hoardings: Hoarding[]
  /** Spots for the extra petrol pumps, as the fuel station list has them. */
  pumps: { lat: number; lng: number }[]
  shrines: PlaceOfWorship[]
  /** Pocket parks on residential streets: added to the map's parks, so they get a lawn, trees, benches, a fence and a place on the map. */
  parks: PolygonFeature[]
  /** What it made solid, in order: added again to the collision world from a planned result (planBake.ts). */
  solids: Solid[]
}

type PlotRule = {
  /** Along the road, and back from it, in metres: [smallest, largest]. */
  width: [number, number]
  depth: [number, number]
  /** Behind the footpath's far edge, in metres. */
  setback: number
  /** Gap between neighbouring buildings, in metres: [smallest, largest]. */
  gap: [number, number]
  floors: [number, number]
}

const RULES: Record<StreetPresetName, PlotRule> = {
  // Set back 2.2 m: a narrow yard behind a compound wall, with room for a car in it. Close-packed,
  // as HSR's plots are: neighbours a metre or less apart.
  residential: { width: [8.5, 12], depth: [11, 14], setback: 1.8, gap: [0.4, 1.2], floors: [1, 3] },
  shop: { width: [7, 10], depth: [11, 15], setback: 0.4, gap: [0.1, 0.5], floors: [2, 3] },
  main: { width: [8, 12], depth: [12, 16], setback: 0.5, gap: [0.1, 0.6], floors: [2, 4] },
}

/** A house on a narrow strip stands behind a yard this deep, in metres: room for the compound wall and gate. */
const NARROW_YARD = 1.5
/** Shallower plots tried, in metres, where a full one doesn't fit in front of a building further back. */
const SHALLOWER: Record<StreetPresetName, number[]> = { residential: [9, 8, 6.5], shop: [9, 7, 6], main: [9, 7, 6] }
/** Shares of residential plots that become a building site, and of houses with a car in the yard. */
const SITE_SHARE = 0.07
const CAR_SHARE = 0.35
/** On a main road: shares of plots left as a gap with a hoarding at the front. */
const HOARDING_SHARE = 0.08
/** A petrol pump or a temple needs a gap this long, and one is placed at most this often along a main road, in metres. */
const PUMP_GAP = 34
const PUMP_SPACING = 750
const SHRINE_SPACING = 450
/**
 * A pocket park on a residential street: where a gap at least `POCKET_RUN` long is free, at most
 * one within `POCKET_SPACING` of another, and on `POCKET_SHARE` of the chances. `POCKET_DEPTH`
 * back from the footpath.
 */
const POCKET_RUN = 18
const POCKET_DEPTH = 14
const POCKET_SPACING = 350
const POCKET_SHARE = 0.5
/** Land the map gives these uses is left alone. */
const BUILDABLE_LAND = new Set(['residential', 'commercial', 'retail', 'industrial', 'construction'])
const METRES_PER_DEGREE = 111_320
const LON_SCALE = Math.cos((WORLD_ORIGIN.lat * Math.PI) / 180)

/** The inverse of `lonLatToWorld`. */
function worldToLonLat([x, z]: GroundPoint): LonLat {
  return [WORLD_ORIGIN.lon + x / (METRES_PER_DEGREE * LON_SCALE), WORLD_ORIGIN.lat - z / METRES_PER_DEGREE]
}

function toOutline(feature: PolygonFeature): GroundPoint[] {
  return feature.geometry.coordinates[0].map((position): GroundPoint => {
    const [x, , z] = lonLatToWorld(position)
    return [x, z]
  })
}

/** Outlines sorted into squares by their boxes, for asking quickly whether a point is inside one. */
class OutlineGrid {
  private readonly cells = new Map<number, { outline: GroundPoint[]; box: [number, number, number, number] }[]>()
  private static readonly CELL = 64
  add(outline: GroundPoint[]) {
    const xs = outline.map((p) => p[0])
    const zs = outline.map((p) => p[1])
    // With its box, so a point outside it is ruled out without walking the outline.
    const entry = { outline, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] as [number, number, number, number] }
    for (let cx = Math.floor(entry.box[0] / OutlineGrid.CELL); cx <= Math.floor(entry.box[1] / OutlineGrid.CELL); cx++) {
      for (let cz = Math.floor(entry.box[2] / OutlineGrid.CELL); cz <= Math.floor(entry.box[3] / OutlineGrid.CELL); cz++) {
        const key = (cx + 1000) * 2000 + (cz + 1000)
        const list = this.cells.get(key)
        if (list) list.push(entry)
        else this.cells.set(key, [entry])
      }
    }
  }
  contains(x: number, z: number): boolean {
    const list = this.cells.get((Math.floor(x / OutlineGrid.CELL) + 1000) * 2000 + (Math.floor(z / OutlineGrid.CELL) + 1000))
    if (!list) return false
    for (const { outline, box } of list) {
      if (x < box[0] || x > box[1] || z < box[2] || z > box[3]) continue
      if (isInsideOutline(outline, x, z)) return true
    }
    return false
  }
}

/** The map's data is kept between builds of the world in the dev server: it's filled once, and the same infill given again. */
const filled = new WeakMap<BuildingFeature[], Infill>()

/**
 * Finds the empty plots along every preset street and fills them. Adds the new
 * buildings to `buildings` (and to `collisions`, as they're placed, so no two
 * overlap), and returns everything else for the parts that draw it.
 */
export function fillEmptyPlots(
  buildings: BuildingFeature[],
  roads: LineFeature[],
  pieces: RoadPiece[],
  index: RoadIndex,
  collisions: CollisionWorld,
  keepOut: { parks: PolygonFeature[]; areas: PolygonFeature[]; fuel: { lat: number; lng: number }[]; worship: PlaceOfWorship[] },
): Infill {
  const done = filled.get(buildings)
  if (done) {
    // What it made solid goes into this build's collision world too (all of it: buildings, sites, hoardings, cars).
    replaySolids(collisions, done.solids)
    return done
  }
  const infill: Infill = { buildings: [], sites: [], parkedCars: [], hoardings: [], pumps: [], shrines: [], parks: [], solids: [] }
  // Each solid thing it places, kept in order as well as added (planBake.ts replays them).
  // Rounded to the millimetre as they're added, as the planned result keeps them (planBake.ts' `roundPlan`).
  const footprint = (corners: GroundPoint[]) => {
    const rounded = corners.map(([x, z]) => [roundTo(x, 1e3), roundTo(z, 1e3)] as GroundPoint)
    infill.solids.push(['footprint', rounded])
    addFootprint(collisions, rounded)
  }
  const post = (x: number, z: number, radius: number) => {
    const rounded = [roundTo(x, 1e3), roundTo(z, 1e3), roundTo(radius, 1e3)] as const
    infill.solids.push(['post', ...rounded])
    addPost(collisions, ...rounded)
  }
  filled.set(buildings, infill)

  const out = new OutlineGrid()
  for (const park of keepOut.parks) out.add(toOutline(park))
  for (const area of keepOut.areas) {
    if (!BUILDABLE_LAND.has(area.properties.landuse ?? '') || area.properties.amenity || area.properties.leisure) out.add(toOutline(area))
  }
  const fuelSpots = keepOut.fuel.map(({ lat, lng }) => lonLatToWorld([lng, lat]))
  const worshipSpots = keepOut.worship.flatMap((place) => (place.point ? [place.point] : []))
  const lastPump: GroundPoint[] = []
  const lastShrine: GroundPoint[] = [...worshipSpots]
  const lastPocket: GroundPoint[] = keepOut.parks.map((park) => {
    const outline = toOutline(park)
    return [outline.reduce((sum, [x]) => sum + x, 0) / outline.length, outline.reduce((sum, [, z]) => sum + z, 0) / outline.length]
  })

  const testGround = (x: number, z: number) =>
    isInsideBounds(x, z, 4) &&
    !isNearBuilding(collisions, x, z, 0.6) &&
    isClearOfRoads(index, x, z, 1.2) &&
    !out.contains(x, z) &&
    fuelSpots.every(([fx, , fz]) => Math.hypot(fx - x, fz - z) > 45)
  // The plot sizes tried at one spot share most of their test points, so each point's answer is
  // kept, on a 25 cm grid, until something is built (which can change it).
  let known = new Map<number, boolean>()
  const isFree = (x: number, z: number) => {
    // The key is kept under 2^30: a Map of small whole numbers is several times quicker than one of
    // large ones, which the engine stores as boxed doubles. Past 4 km from the middle (nowhere on
    // this map) a point is simply tested each time.
    const kx = Math.round(x * 4) + 16384
    const kz = Math.round(z * 4) + 16384
    if (kx < 0 || kx > 32767 || kz < 0 || kz > 32767) return testGround(x, z)
    const key = kx * 32768 + kz
    let free = known.get(key)
    if (free === undefined) {
      free = testGround(x, z)
      known.set(key, free)
    }
    return free
  }
  const forget = () => {
    known = new Map()
  }

  if (import.meta.env.DEV) {
    // Debug: why a spot is or isn't built on.
    ;(window as unknown as { __deliverItInfill?: unknown }).__deliverItInfill = infill
    ;(window as unknown as { __deliverItInfillWhy?: unknown }).__deliverItInfillWhy = (x: number, z: number) => ({
      inside: isInsideBounds(x, z, 4),
      clearOfBuildings: !isNearBuilding(collisions, x, z, 0.6),
      clearOfRoads: isClearOfRoads(index, x, z, 1.2),
      outsideKeptLand: !out.contains(x, z),
      awayFromFuel: fuelSpots.every(([fx, , fz]) => Math.hypot(fx - x, fz - z) > 45),
    })
  }
  pieces.forEach((piece, pieceNumber) => {
    const road = roads[piece.road]
    const preset = streetPresetOf(road)
    if (!preset) return
    const rule = RULES[preset.name]
    const dx = piece.end[0] - piece.start[0]
    const dz = piece.end[1] - piece.start[1]
    const length = Math.hypot(dx, dz)
    if (length < 2) return
    const along: GroundPoint = [dx / length, dz / length]
    const random = streetRandom(road, pieceNumber * 7919 + 17)

    for (const side of [1, -1]) {
      // Out from the road on this side: a quarter turn from along.
      const outward: GroundPoint = side > 0 ? [-along[1], along[0]] : [along[1], -along[0]]
      // The plot's front: behind the footpath, and the yard or forecourt.
      const behindFootpath = piece.width / 2 + preset.footpath
      const at = (s: number, o: number): GroundPoint => [piece.start[0] + along[0] * s + outward[0] * o, piece.start[1] + along[1] * s + outward[1] * o]
      // Faces the road: out of its front is towards the road, the opposite of outward.
      const rotation = Math.atan2(-outward[0], -outward[1])

      /** Whether a plot from s along, `width` wide and `depth` deep, is all clear. */
      const plotIsFree = (s: number, width: number, depth: number, from = behindFootpath + rule.setback) => {
        for (let i = 0; i <= 3; i++) {
          for (let j = 0; j <= 3; j++) {
            const [x, z] = at(s + (width * i) / 3, from + (depth * j) / 3)
            if (!isFree(x, z)) return false
          }
        }
        return true
      }
      /** How far along from s the ground stays free, for a plot `depth` deep, up to `most`. */
      const freeRun = (s: number, depth: number, most: number) => {
        let run = 0
        while (run + 2 <= most && plotIsFree(s + run, 2, depth)) run += 2
        return run
      }

      // Plots start along this piece but may run on past its end: the map splits a street into short
      // pieces at every node, and the clearance checks stop a plot at a side road or a building anyway.
      let s = 0.5
      while (s < length) {
        const width = rule.width[0] + random() * (rule.width[1] - rule.width[0])
        // A full plot if there's room; if a building stands further back, a shallower one in front of it
        // (a row of one-room shops, a small house), so no deep strip of bare earth is left by the road.
        const full = rule.depth[0] + random() * (rule.depth[1] - rule.depth[0])
        // On a narrow strip a house can also stand nearer the road, behind a shallow yard.
        const tries = [full, ...SHALLOWER[preset.name]].map((depth) => ({ depth, setback: rule.setback }))
        if (preset.name === 'residential') tries.push({ depth: 6.5, setback: NARROW_YARD })
        const fit = tries.find(({ depth, setback }) => plotIsFree(s, width, depth, behindFootpath + setback))
        if (!fit) {
          s += 2
          continue
        }
        const depth = fit.depth
        const front = behindFootpath + fit.setback
        const middle = at(s + width / 2, front + depth / 2)

        if (preset.name === 'main') {
          // A long gap: perhaps a petrol pump, or a little temple.
          const run = freeRun(s, 18, PUMP_GAP + 4)
          if (run >= PUMP_GAP && lastPump.every(([px, pz]) => Math.hypot(px - middle[0], pz - middle[1]) > PUMP_SPACING) && random() < 0.6) {
            const spot = at(s + PUMP_GAP / 2, front + 6)
            const [lng, lat] = worldToLonLat(spot)
            infill.pumps.push({ lat, lng })
            lastPump.push(spot)
            s += PUMP_GAP + 4
            continue
          }
          if (lastShrine.every(([px, pz]) => Math.hypot(px - middle[0], pz - middle[1]) > SHRINE_SPACING) && random() < 0.25) {
            const spot = at(s + width / 2, front + 4)
            infill.shrines.push({ faith: 'hindu', buildingIds: [], point: spot })
            lastShrine.push(spot)
            s += width + 2
            continue
          }
          if (random() < HOARDING_SHARE) {
            const [x, z] = at(s + width / 2, front + 1)
            infill.hoardings.push({ x, z, rotation, width: Math.min(width - 1, 7), poster: Math.floor(random() * 8) })
            post(x, z, 0.4)
            forget()
            s += width + 1
            continue
          }
        }

        if (preset.name === 'residential' && lastPocket.every(([px, pz]) => Math.hypot(px - middle[0], pz - middle[1]) > POCKET_SPACING)) {
          const run = freeRun(s, POCKET_DEPTH, POCKET_RUN + 12)
          if (run >= POCKET_RUN && random() < POCKET_SHARE) {
            const parkFront = behindFootpath + 0.4
            const corners = [at(s, parkFront), at(s + run, parkFront), at(s + run, parkFront + POCKET_DEPTH), at(s, parkFront + POCKET_DEPTH)]
            infill.parks.push({
              id: `pocket-park/${road.id}/${pieceNumber}/${side}/${Math.round(s)}`,
              properties: { leisure: 'park' },
              geometry: { type: 'Polygon', coordinates: [[...corners, corners[0]].map(worldToLonLat)] },
            })
            out.add(corners)
            lastPocket.push(at(s + run / 2, parkFront + POCKET_DEPTH / 2))
            forget()
            s += run + 2
            continue
          }
        }

        if (preset.name === 'residential' && random() < SITE_SHARE) {
          infill.sites.push({ x: middle[0], z: middle[1], rotation, width, depth, floors: 2 + Math.floor(random() * 2), seed: Math.floor(random() * 1e6) })
          const corners = [at(s, front), at(s + width, front), at(s + width, front + depth), at(s, front + depth)]
          footprint(corners)
          forget()
          s += width + rule.gap[1]
          continue
        }

        // A building: houses on residential streets, shops on the others.
        const corners: GroundPoint[] = [at(s, front), at(s + width, front), at(s + width, front + depth), at(s, front + depth)]
        const ring = [...corners, corners[0]].map(worldToLonLat)
        const floors = Math.min(depth < 9 ? 2 : Infinity, rule.floors[0] + Math.floor(random() * (rule.floors[1] - rule.floors[0] + 1)))
        const kind = preset.name === 'residential' ? 'house' : 'shop'
        const building: BuildingFeature = {
          id: `infill/${road.id}/${pieceNumber}/${side}/${Math.round(s)}`,
          properties: { building: kind === 'house' ? 'house' : 'retail', 'building:levels': String(floors) },
          geometry: { type: 'Polygon', coordinates: [ring] },
          kind,
        }
        buildings.push(building)
        infill.buildings.push(building)
        footprint(corners)
        forget()

        // A car in the yard, beside the gate, parallel to the wall.
        if (kind === 'house' && fit.setback >= 1.8 && random() < CAR_SHARE) {
          const [x, z] = at(s + width * 0.72, front - fit.setback / 2)
          infill.parkedCars.push({ x, z, rotation: Math.atan2(along[0], along[1]) + (random() < 0.5 ? 0 : Math.PI), variation: random(), car: true })
          post(x, z, 1.1)
          forget()
        }
        s += width + rule.gap[0] + random() * (rule.gap[1] - rule.gap[0])
      }
    }
  })
  return infill
}
