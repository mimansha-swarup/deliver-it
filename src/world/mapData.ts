import { markLoad } from '../dev/loadTimeline'
import { BAKE_WAIT, bakeTooLate, loadPlanBake, type PlanBake } from './planBake'
import { fetchPackedData, fetchPackedJson } from '../game/packedData'
import { waitForPreloadedMap } from '../game/preload'
import { classifyBuildings, type BuildingKind } from './buildingKinds'
import { findPlacesOfWorship, type PlaceOfWorship } from './worship'
import { FUEL_STATIONS } from './fuelStationData'
import { cutOutRestricted, isRestricted } from './restricted'
import { lonLatToWorld, type LonLat } from './worldUtils'

type Properties = Record<string, string | undefined>

type Geometry =
  | { type: 'Point'; coordinates: LonLat }
  | { type: 'LineString'; coordinates: LonLat[] }
  | { type: 'Polygon'; coordinates: LonLat[][] }

export type Feature<G extends Geometry = Geometry> = {
  id: string
  properties: Properties
  geometry: G
}

export type PointFeature = Feature<Extract<Geometry, { type: 'Point' }>>
export type LineFeature = Feature<Extract<Geometry, { type: 'LineString' }>>
export type PolygonFeature = Feature<Extract<Geometry, { type: 'Polygon' }>>

/** A building, with what it's used for worked out from the map. */
export type BuildingFeature = PolygonFeature & {
  kind: BuildingKind
  /** For a civic building, what it is when the map says: it gets that kind's front (houseKit.ts). */
  civicUse?: CivicUse
}

export type CivicUse = 'school' | 'hospital'

export type MapData = {
  /** The first steps of planning, done ahead and shipped with the game, when they fit this build and map (planBake.ts). */
  bake?: PlanBake | null
  buildings: BuildingFeature[]
  roads: LineFeature[]
  footways: LineFeature[]
  /** Walls, fences, guard rails and road barriers mapped in OSM, from their own small file. */
  barriers: LineFeature[]
  /** Parks, playgrounds and sports pitches. */
  parks: PolygonFeature[]
  places: PointFeature[]
  /** Temples, mosques and churches, whose buildings have the kind `temple` (see worship.ts). */
  worship: PlaceOfWorship[]
  /** Other outlines: housing colonies, campuses, land use. The phone map labels the named ones. */
  areas: PolygonFeature[]
  /** Military land: walled off, with no roads or paths inside. */
  restricted: PolygonFeature[]
  /**
   * Petrol bunk canopies. The map has them as buildings tagged `roof`, which
   * would be drawn as solid blocks, so they're taken out of `buildings` and
   * `FuelStations` puts an open canopy on pillars in their place.
   */
  fuelRoofs: PolygonFeature[]
  /**
   * Flyovers: roads mapped as bridges or above the ground (`bridge`, `layer` 1 or more), such as
   * the Silk Board flyover. Taken out of `roads`, which are all at ground level: they're drawn as
   * scenery overhead (transitPlacement.ts), not ridden.
   */
  flyovers: LineFeature[]
  /** Metro lines, stations and entrances, bus stops and bus stations, from OSM (scripts/prepare_transit.mjs). */
  transit: Feature[]
}

/** A roof this close to a petrol bunk's mapped spot is its canopy, in metres. */
const FUEL_ROOF_REACH = 35

/** True for a `roof` building near one of the petrol bunks. */
function isFuelRoof({ properties, geometry }: PolygonFeature): boolean {
  if (properties.building !== 'roof') return false
  const ring = geometry.coordinates[0]
  const lon = ring.reduce((sum, [x]) => sum + x, 0) / ring.length
  const lat = ring.reduce((sum, [, y]) => sum + y, 0) / ring.length
  const metresPerDegree = 111_320
  return FUEL_STATIONS.some(
    (station) =>
      Math.hypot((station.lng - lon) * metresPerDegree * Math.cos((lat * Math.PI) / 180), (station.lat - lat) * metresPerDegree) <
      FUEL_ROOF_REACH,
  )
}

const MAP_URL = `${import.meta.env.BASE_URL}data/hsr-compact.geojson`
/** OSM ways tagged `barrier` in the same area, on the ground (not on flyovers). Made with Overpass. */
const BARRIERS_URL = `${import.meta.env.BASE_URL}data/hsr-barriers.geojson`

/**
 * Buildings OSM doesn't have yet, traced from satellite images by Google and
 * Microsoft, via Overture Maps. Made by scripts/prepare_extra_buildings.py,
 * which leaves out any on a mapped building, road, park or military land.
 */
const EXTRA_BUILDINGS_URL = `${import.meta.env.BASE_URL}data/hsr-extra-buildings.geojson`
/** Temples, mosques and churches OSM doesn't have, or hasn't named, from Overture. Made by scripts/prepare_extra_places.py. */
const EXTRA_WORSHIP_URL = `${import.meta.env.BASE_URL}data/hsr-extra-worship.geojson`
const TRANSIT_URL = `${import.meta.env.BASE_URL}data/hsr-transit.geojson`

/** A small extra file. Without it the game still runs, with OSM's buildings only. */
async function fetchExtra(url: string): Promise<Feature[]> {
  try {
    return (await fetchPackedJson<{ features: Feature[] }>(url)).features
  } catch {
    return []
  }
}

/** The mapped barriers. Without them the game still runs, only without those fences. */
async function fetchBarriers(): Promise<LineFeature[]> {
  try {
    const { features } = await fetchPackedJson<{ features: LineFeature[] }>(BARRIERS_URL)
    return features.filter((feature) => feature.geometry.type === 'LineString')
  } catch {
    return []
  }
}

/** OSM `highway` values a scooter should not treat as a road. */
const GREEN_SPACES = new Set(['park', 'garden', 'playground', 'pitch'])
const NOT_DRIVABLE = new Set(['footway', 'path'])

/** Road classes that have flyovers: the small bridges on other roads are over drains, at ground level. */
const FLYOVER_ROADS = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link'])
/** A road counts as a flyover only if this much of it, in metres, under one name, is bridge. */
const FLYOVER_MIN_LENGTH = 150

/** A major road mapped as a bridge or viaduct above the ground (layer 1 or higher). */
function isFlyover(properties: Feature['properties']): boolean {
  const { bridge, layer, highway } = properties as { bridge?: string; layer?: string; highway?: string }
  return FLYOVER_ROADS.has(highway ?? '') && (bridge === 'yes' || bridge === 'viaduct') && Number(layer ?? 0) >= 1
}

function lineLength(coordinates: LonLat[]): number {
  let length = 0
  for (let i = 1; i < coordinates.length; i++) {
    const [ax, , az] = lonLatToWorld(coordinates[i - 1])
    const [bx, , bz] = lonLatToWorld(coordinates[i])
    length += Math.hypot(bx - ax, bz - az)
  }
  return length
}

function sortFeatures(features: Feature[]): MapData {
  const data: MapData = { buildings: [], roads: [], footways: [], barriers: [], worship: [], parks: [], places: [], areas: [], restricted: [], fuelRoofs: [], flyovers: [], transit: [] }
  const buildings: PolygonFeature[] = []
  const areas = data.areas

  for (const feature of features) {
    const { geometry, properties } = feature

    if (geometry.type === 'Polygon' && properties.building) {
      const building = { ...feature, geometry }
      if (isFuelRoof(building)) data.fuelRoofs.push(building)
      else buildings.push(building)
    } else if (geometry.type === 'Polygon' && GREEN_SPACES.has(properties.leisure ?? '')) {
      data.parks.push({ ...feature, geometry })
    } else if (geometry.type === 'LineString' && properties.highway && isFlyover(properties) && !NOT_DRIVABLE.has(properties.highway)) {
      data.flyovers.push({ ...feature, geometry })
    } else if (geometry.type === 'LineString' && properties.highway) {
      const layer = NOT_DRIVABLE.has(properties.highway) ? data.footways : data.roads
      layer.push({ ...feature, geometry })
    } else if (geometry.type === 'Point') {
      data.places.push({ ...feature, geometry })
    } else if (geometry.type === 'Polygon') {
      areas.push({ ...feature, geometry })
    }
  }

  // Flyovers short in all, under their name (or alone, unnamed), are bridges after all: back to the roads.
  const flyoverLength = new Map<string, number>()
  for (const flyover of data.flyovers) {
    const key = flyover.properties.name ?? flyover.id
    flyoverLength.set(key, (flyoverLength.get(key) ?? 0) + lineLength(flyover.geometry.coordinates))
  }
  const short = data.flyovers.filter((flyover) => (flyoverLength.get(flyover.properties.name ?? flyover.id) ?? 0) < FLYOVER_MIN_LENGTH)
  data.roads.push(...short)
  data.flyovers = data.flyovers.filter((flyover) => !short.includes(flyover))

  data.buildings = classifyBuildings(buildings, data.places, areas)
  const found = findPlacesOfWorship(data.buildings, data.places, areas)
  data.worship = found.worship
  data.places = found.places
  data.restricted = areas.filter(isRestricted)
  data.roads = cutOutRestricted(data.roads, data.restricted)
  data.footways = cutOutRestricted(data.footways, data.restricted)
  return data
}

async function fetchMapData(): Promise<MapData> {
  const barriers = fetchBarriers()
  const extraBuildings = fetchExtra(EXTRA_BUILDINGS_URL)
  const extraWorship = fetchExtra(EXTRA_WORSHIP_URL)
  const transit = fetchExtra(TRANSIT_URL)
  const bake = loadPlanBake()
  // The page's loader is usually downloading it already. Otherwise, download it here.
  const preloaded = await waitForPreloadedMap()
  markLoad('map downloaded')
  let text: string
  if (preloaded) {
    text = new TextDecoder().decode(preloaded)
  } else {
    text = new TextDecoder().decode(await fetchPackedData(MAP_URL))
  }

  const { features } = JSON.parse(text) as { features: Feature[] }
  const data = sortFeatures([...features, ...(await extraBuildings), ...(await extraWorship)])
  data.barriers = cutOutRestricted(await barriers, data.restricted)
  data.transit = await transit
  // The planned city is waited for a little at most (`BAKE_WAIT`): later than that, it's quicker to plan here.
  data.bake = await Promise.race([bake, new Promise<null>((done) => setTimeout(() => {
    bakeTooLate()
    done(null)
  }, BAKE_WAIT))])
  markLoad(data.bake ? 'map read, with the planned city' : 'map read')

  const buildingKinds: Partial<Record<BuildingKind, number>> = {}
  for (const { kind } of data.buildings) buildingKinds[kind] = (buildingKinds[kind] ?? 0) + 1

  console.info('[map] loaded', {
    buildings: data.buildings.length,
    buildingKinds,
    roads: data.roads.length,
    footways: data.footways.length,
    places: data.places.length,
  })
  return data
}

let mapData: Promise<MapData> | undefined

/** Returns the same promise every time, so the file is only fetched once. */
export function loadMapData(): Promise<MapData> {
  mapData ??= fetchMapData()
  return mapData
}
