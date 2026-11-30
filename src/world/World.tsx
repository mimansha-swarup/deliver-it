import { Suspense, use, useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import * as THREE from 'three'
import { useGameStore } from '../game/gameStore'
import { borrow } from '../game/borrow'
import { markPartBuilt, useLaunch, WORLD_PART_COUNT, type WorldPart } from '../game/launch'
import { useThree } from '@react-three/fiber'
import { worldPlanner } from './planAhead'
import { Sky } from '../sky/Sky'
import { createCrashPhysics } from '../physics/crashPhysics'
import { loadRapier } from '../physics/rapier'
import { createTrafficWorld, setBusStops, trafficDebug } from '../traffic/trafficLogic'
import { createTrafficSignals } from '../traffic/trafficSignals'
import { Player } from '../vehicle/Player'
import { Boundary } from './Boundary'
import { Skyline } from './Skyline'
import { Buildings } from './Buildings'
import { Cables } from './Cables'
import { CityKit } from './CityKit'
import { placeCityKit } from './cityKitPlacement'
import { addBody, addPost, addWall, createCollisionWorld, hasClearLine, isNearBuilding, removePost } from './collision'
import { DarkStores } from './DarkStoreBuilding'
import { addDarkStorePosts, findDarkStores } from './darkStore'
import { GrassField } from './GrassField'
import { Ground } from './Ground'
import { Lighting } from './Lighting'
import { placeRoadFeatures } from './roadFeatures'
import { RoadDetails } from './RoadDetails'
import { createSurface, type Surface as RideSurface } from './surface'
import { loadMapData, type MapData } from './mapData'
import { plantParks } from './parkPlanting'
import { Parks } from './Parks'
import { createRandom, forEachRoadNear, generateRoadsideProps, indexRoadPieces, isClearOfRoads, nearestRoadPiece, toRoadPieces } from './props'
import { planBoundaries, planJunctionRailings } from './fencing'
import { distanceToEdge, innerPoint, planPlacesOfWorship, templeCompounds } from './worship'
// TEMPORARY: J jumps to the Jagannath temples, in the dev server only.
import { teleportSpots } from '../dev/teleportSpots'
import { findSpawn, isDebug, referenceStreetsOnly, requestedSpawn } from '../dev/spawn'
import { doorsteps } from '../game/doorsteps'
import { eateries } from '../game/eateries'
import { areaAt, setAreas } from '../game/areas'
import { POLICE, policePosts } from '../game/police'
import { spotPlaces } from '../game/discovery'
import { fixedInterests } from '../game/interact'
import { planSociety } from './society'
import { talkPlaces } from '../talk/talk'
import { SocietyGate } from './SocietyGate'
import { EvChargers } from './EvChargers'
import { CityEvents } from './CityEvents'
import { chargerSpot } from './fuelStationData'
import { Temples } from './Temples'
import { ShopPeople } from './ShopPeople'
import { StrayDogs } from './StrayDogs'
import { planShopPeople } from './shopPeoplePlacement'
import { planAgara } from './agaraPlacement'
import { planLakeLife } from './lakePlacement'
import { LakeLife } from './LakeLife'
import { Festival } from './Festival'
import { mapMarkers } from '../game/mapMarkers'
import { agaraPlaces } from '../game/agaraPlaces'
import { Agara } from './Agara'
import { Fences } from './Fences'
import { buildStreetEdges } from './streetEdgeGeometry'
import { StreetEdges } from './StreetEdges'
import { groundLift, settleParkedScooters } from './groundLift'
import { usesNewGround } from './streetEdgeConfig'
import { addGroundFloorShops, assignStreetPresets, listStreets, streetPresetOf } from './streetPresets'
import { generateRoofTanks } from './roofTanks'
import { planHouseKit } from './houseKit'
import { createSurfaceMap, Surface, worldSurface } from './surfaceMap'
import { setBuildingsBack } from './buildingSetback'
import { addPotPlants, ANIMAL_BODY, placeStoryProps } from './storyPlacement'
import { placeLandmarks } from './landmarkPlacement'
import { CityLandmarks } from './CityLandmarks'
import { StoryProps } from './StoryProps'
import { lonLatToWorld, PLAY_AREA, type GroundPoint } from './worldUtils'
import { SurfaceDebug } from '../dev/SurfaceDebug'
import { HOME_FACING, HOME_NEAR, MAIN_STORE_NEAR, MAIN_STORE_SEARCH, nearestHouseGate, petrolPumpBunk, petrolPumpSpawn, startAtGate, darkStoreSpawn } from './homeStart'
import { forcedTutorial } from '../game/tutorial'
import { plantContextTrees } from './treeSpecies'
import { clearOverheads, keepViewClear } from './overheadClearance'
import { HouseKitMesh } from './HouseKitMesh'
import { Kerbs } from './Kerbs'
import { RestrictedWall } from './RestrictedWall'
import { ConstructionSites } from './ConstructionSites'
import { findConstructionSites, siteOutline } from './sitePlacement'
import { addRestrictedWalls } from './restricted'
import { RoadMarkings } from './RoadMarkings'
import { createRoadGraph } from './roadGraph'
import { Roads } from './Roads'
import { RoadsideProps } from './RoadsideProps'
import { ShopFronts } from './ShopFronts'
import { LandmarkSigns } from './LandmarkSigns'
import { placeLandmarkSigns } from './landmarks'
import { FuelStations } from './FuelStations'
import { findTyreShops, forecourtOutline, FUEL_STATIONS, isOnForecourt, placeFuelStations, pumpVisitors, tyreShopVisitors } from './fuelStationData'
import { IDLE_POSE } from '../traffic/gait'
import { planPitches } from './pitches'
import { SportsPitches } from './SportsPitches'
import { createDeckLevels, DECK_STEP_UP, flyoverFootprints, planBusStand, planFlyoverDecks, planFlyovers, planMetro, deckReport } from './transitPlacement'
import { Transit } from './Transit'
import { fillEmptyPlots, type Infill } from './infillPlots'
import { WarmAssets } from './WarmAssets'
import { markLoad, startLaps } from '../dev/loadTimeline'
import { runAhead } from './madeAhead'
import { BAKING, bakeFits, keepBake, roundPlan, sayPlanUse, packBuildings, replaySolids, unpackBuildings } from './planBake'
import { Hoardings } from './Hoardings'
import { StiltParking } from './StiltParking'
import { StreetLife } from './StreetLife'
import { placeStreetLife } from './streetPlacement'
import { fillShopUnits, generateShopFronts } from './shopFrontPlacement'
import { typeByChance, typeByChanceOnMainRoad } from './signboards'
import { addParkedCarWalls, markParkedOnLanes, parkedFootprints, planStreetParking, STREET_CAR_MODELS } from './streetParking'

/** A door the rider walks in at is kept clear this far round it, and this far either side of the walk to it from the road, in metres. */
const DOORWAY = { clear: 3, path: 1.6 }
/** Doors are filed in squares this wide, in metres, for `inDoorway`. */
const DOOR_CELL = 16

/** Cars parked along the kerb are drawn this far, in metres: further than those under buildings, as they're in the open. */
const STREET_PARKING_DRAW = 150
/** No parking this close to where the ride starts, in metres. */
const SPAWN_CLEAR = 12

const SIGNAL_POLE_RADIUS = 0.1
const MENU_BOARD_RADIUS = 0.35
/** A shop front with nothing solid behind it gets its own wall: tested at these places across its width (shares of it) and depths behind its line (metres), and built this thick, in metres. */
const SHOP_FRONT_WALL = { across: [-0.45, -0.25, 0, 0.25, 0.45], depths: [0.7, 1.5], thick: 1.6 }

type RapierModule = Awaited<ReturnType<typeof loadRapier>>

type WorldPlan = ReturnType<typeof buildWorld> extends Generator<BuildPause, infer Plan, void> ? Plan : never

/** `?check=1`: the plan's steps print a checksum of what they placed (dev/loadTimeline), to compare two builds of the game. */
const CHECK = typeof location !== 'undefined' && new URLSearchParams(location.search).has('check')

/** Debug: a number that changes if anything the infill placed does, for checking a faster way gives the same city. */
function planChecksum(value: unknown): string {
  let sum = 0
  let count = 0
  const visit = (item: unknown) => {
    if (typeof item === 'number') {
      sum = (sum * 31 + Math.round(item * 1e6)) % 2147483647
      count++
    } else if (typeof item === 'boolean') {
      sum = (sum * 31 + (item ? 7 : 3)) % 2147483647
    } else if (typeof item === 'string') {
      for (let i = 0; i < item.length; i++) sum = (sum * 31 + item.charCodeAt(i)) % 2147483647
    } else if (Array.isArray(item)) item.forEach(visit)
    else if (item && typeof item === 'object' && !ArrayBuffer.isView(item) && !(item instanceof Map) && !(item instanceof Set)) for (const key of Object.keys(item).sort()) visit((item as Record<string, unknown>)[key])
  }
  visit(value)
  return `${count}:${sum}`
}

/** The physics engine, handed to a world build that has paused for it (see `buildWorld`). */
type RapierHolder = { rapier?: RapierModule }

/** What the world build yields: a step done (a good place to let the page breathe), or a wait for the physics engine. */
const STEP = 'step'
const NEEDS_PHYSICS = 'physics'
type BuildPause = typeof STEP | typeof NEEDS_PHYSICS

type Build = { data: MapData; holder: RapierHolder; steps: Generator<BuildPause, WorldPlan, void>; world: WorldPlan | null; waiting: boolean }

/** The last world built, kept outside React. See `getWorld`. */
let built: Build | null = null

function buildFor(data: MapData): Build {
  if (built?.data !== data) {
    const holder: RapierHolder = {}
    built = { data, holder, steps: buildWorld(data, holder), world: null, waiting: false }
  }
  return built
}

/** Runs the build one step on, unless it's done or waiting for the physics engine. True if there's more to do now. */
function advanceWorld(build: Build): boolean {
  if (build.world || build.waiting) return false
  const result = build.steps.next()
  if (result.done) {
    build.world = result.value
    return false
  }
  if (result.value === NEEDS_PHYSICS && !build.holder.rapier) {
    build.waiting = true
    return false
  }
  return true
}

/**
 * Plans the world ahead, from the title screen: as soon as the map is in, its steps run one at a
 * time between frames (each a few hundred milliseconds at most), so most of it is done by the time
 * Play is pressed. The title's pictures pan on the compositor, so they keep moving meanwhile.
 * Waits for the physics engine where the build needs it.
 */
function planAhead() {
  void loadMapData().then((data) => {
    const build = buildFor(data)
    const run = () => {
      if (built !== build) return
      if (advanceWorld(build)) setTimeout(run, 0)
      // Planned: the parts' heaviest shapes next, while Play still hasn't been pressed (madeAhead.ts).
      else if (build.world) {
        const { world } = build
        runAhead({ roads: data.roads, collisions: world.collisions, isInCorner: world.edges.isInCorner, sites: world.sites, surface: world.surfaceMap, flyovers: world.flyovers }, () => !useLaunch.getState().requested)
      }
      else if (build.waiting && !build.world) {
        void loadRapier().then((rapier) => {
          build.holder.rapier = rapier
          build.waiting = false
          setTimeout(run, 0)
        })
      }
    }
    setTimeout(run, 0)
  }, () => {})
}

worldPlanner.ahead = planAhead

/**
 * Starts building the world from the map alone, as soon as it's read: everything up to the step
 * that needs the physics engine (a 3 MB download, which may still be coming), where it pauses.
 */
function startWorld(data: MapData) {
  const build = buildFor(data)
  while (advanceWorld(build));
  return build
}

/**
 * The world is built once and kept here, not in `useMemo`. While textures and
 * models are still loading, a part of the world "suspends", and React throws
 * away everything it had rendered so far and starts again, memos included. For
 * the whole of HSR, that rebuilt the world about fifteen times before it showed.
 */
function getWorld(data: MapData, rapier: RapierModule) {
  const build = buildFor(data)
  build.holder.rapier = rapier
  build.waiting = false
  while (advanceWorld(build));
  return finishWorld(build.world)
}

function finishWorld<T>(world: T | null): T {
  if (!world) throw new Error('The world build stopped before the end')
  return world
}

/**
 * Everything placed in the world, in order. Trees and lamps are solid, so they're
 * added to the collision world as they're placed. Awnings and kit pieces go first,
 * while the collision world holds nothing but buildings.
 */
function* buildWorld(data: MapData, holder: RapierHolder) {
  const lap = startLaps('plan')
  // Each road's kind of street, from its OSM class and the shops along it. Everything below dresses roads by it.
  const presetSummary = assignStreetPresets(data.roads, data.buildings, data.places, referenceStreetsOnly())
  if (isDebug()) (window as unknown as { __deliverItStreets?: () => unknown }).__deliverItStreets = () => listStreets(data.roads)
  // Debug: whether a point is inside something solid, for checking walls from the console.
  if (isDebug()) (window as unknown as { __deliverItSolidAt?: (x: number, z: number, radius: number) => boolean }).__deliverItSolidAt = (x, z, radius) => isNearBuilding(collisions, x, z, radius)
  if (import.meta.env.DEV) console.info('[streets]', JSON.stringify(presetSummary, (_key, value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : value)))
  const roadPieces = toRoadPieces(data.roads)
  const roadIndex = indexRoadPieces(roadPieces)
  lap('presets and road index')
  yield STEP
  // No building stands on a road or its footpath: trimmed back, made smaller, or replaced by a walled plot.
  // Flyovers aren't ridden or drawn as ground roads, but their footprint is kept clear all the same:
  // no building is kept or built under one (they come after the roads, so road numbers stay the same).
  const clearRoads = [...data.roads, ...data.flyovers]
  const clearIndex = indexRoadPieces(toRoadPieces(clearRoads))
  const flyoverDecks = planFlyoverDecks(data)
  // Planned ahead and shipped with the game, when it fits (planBake.ts): the setback, the shops and the infill.
  const baked = bakeFits(data.bake, data.buildings) ? data.bake : null
  sayPlanUse(baked !== null, data.buildings.length, data.bake)
  const mapBuildings = data.buildings.length
  const mapList = baked || BAKING ? data.buildings.slice() : []
  const mapRings = BAKING ? data.buildings.map((building) => building.geometry.coordinates[0]) : []
  if (baked) {
    data.buildings.length = 0
    data.buildings.push(...unpackBuildings(baked.buildings, mapList))
  }
  const setback = baked ? baked.setback : setBuildingsBack({ ...data, roads: clearRoads }, clearIndex)
  // Planned here: its numbers rounded as the planned result's are (planBake.ts' `roundPlan`), so the city is the same either way.
  if (!baked) {
    roundPlan(data.buildings)
    roundPlan(setback.plots)
  }
  worldSurface.report['buildings set back'] = setback.report
  lap(`building setback${baked ? ', planned ahead' : ''}: ${JSON.stringify(setback.report)}`)
  yield STEP
  // Shops on the ground floor of nearly every building along shop streets and main roads, as on 27th Main.
  const groundFloorShops = baked ? baked.groundFloorShops : addGroundFloorShops(data.buildings, data.roads, roadIndex)
  // With `?bakeplan`, what's to be saved: the buildings now, before the infill adds to them.
  const bakeBuildings = BAKING ? data.buildings.slice() : null
  if (import.meta.env.DEV) console.info('[streets] ground-floor shops added:', groundFloorShops)
  const collisions = createCollisionWorld(data.buildings)
  lap('ground-floor shops and collisions')
  yield STEP
  // Military land is walled off first, so nothing is placed through its wall.
  addRestrictedWalls(collisions, data.restricted)
  // Empty plots beside the streets are built on, before anything else looks at the buildings.
  let infill: Infill
  if (baked) {
    infill = baked.infill
    data.buildings.push(...infill.buildings)
    replaySolids(collisions, infill.solids)
  } else {
    infill = fillEmptyPlots(data.buildings, clearRoads, roadPieces, clearIndex, collisions, {
      parks: data.parks,
      areas: data.areas,
      fuel: FUEL_STATIONS,
      worship: data.worship,
    })
    roundPlan(infill)
  }
  if (bakeBuildings) keepBake({ hash: __PLAN_HASH__, mapBuildings, buildings: packBuildings(bakeBuildings, mapList, mapRings), setback, groundFloorShops, infill })
  for (const shrine of infill.shrines) if (!data.worship.includes(shrine)) data.worship.push(shrine)
  for (const park of infill.parks) if (!data.parks.includes(park)) data.parks.push(park)
  // Debug: the pocket parks' corners, to go and look at them from the console.
  if (isDebug()) (window as unknown as { __deliverItPocketParks?: unknown }).__deliverItPocketParks = infill.parks.map((park) => park.geometry.coordinates[0].map((p) => { const [x, , z] = lonLatToWorld(p); return [x, z] }))
  lap(`infill: ${infill.buildings.length} buildings, ${infill.parks.length} pocket parks` + (CHECK ? ` [check ${planChecksum([infill, data.buildings.map((building) => [building.geometry.coordinates, building.kind, (building as { civicUse?: string }).civicUse ?? ""])])}]` : ''))
  yield STEP
  if (import.meta.env.DEV) console.info('[streets] infill:', JSON.stringify({ buildings: infill.buildings.length, sites: infill.sites.length, cars: infill.parkedCars.length, hoardings: infill.hoardings.length, pumps: infill.pumps.length, shrines: infill.shrines.length, parks: infill.parks.length }))
  const mappedShops = generateShopFronts(data.places, collisions)
  const kit = placeCityKit(data.buildings, data.roads, collisions, mappedShops)
  lap('shop fronts and city kit')
  yield STEP
  const graph = createRoadGraph(data.roads)
  const signalNodes = createTrafficSignals(graph).junctions.map(({ node }) => node)
  // The main dark store: the shop front nearest a spot on 27th Main in Sector 2, central to the streets round it.
  const stores = findDarkStores(data.buildings, graph, collisions, mappedShops, MAIN_STORE_NEAR, signalNodes, { min: 0, max: MAIN_STORE_SEARCH })
  for (const store of stores) addDarkStorePosts(collisions, store)
  lap('road graph and dark stores')
  yield STEP
  // Before trees, lamps and parked scooters, which must keep clear of the compound walls it adds.
  const houses = planHouseKit(data.buildings, data.roads, collisions, stores)
  // Front doors, for deliveries to the door (game/doorsteps.ts).
  doorsteps.doors = houses.doors
  // The gated society: the biggest gated block of flats, with a guard at its gate (society.ts).
  const society = planSociety(houses.doors, collisions)
  doorsteps.society = society
  if (isDebug()) Object.assign(window, { __society: society })
  lap('house kit')
  yield STEP
  // Building sites take open plots before trees and lamps do, and are solid to them.
  const sites = [...findConstructionSites(data, collisions), ...infill.sites]
  if (isDebug()) Object.assign(window, { __deliverItSites: sites, __deliverItInfillSites: infill.sites.length })
  // Petrol bunks take their forecourts before trees and lamps do, and their pillars and pumps are solid.
  const fuel = placeFuelStations(data.roads, data.fuelRoofs, collisions, infill.pumps)
  // An EV charger at each bunk, solid like the pumps (EvChargers.tsx).
  for (const station of fuel) {
    const charger = chargerSpot(station)
    addPost(collisions, charger.x, charger.z, 0.32)
  }
  if (isDebug() && fuel.length > 0) Object.assign(window, { __bunk: petrolPumpBunk(fuel), __charger: chargerSpot(petrolPumpBunk(fuel)) })
  // The riders' bay at each dark store: on its footpath, short of the kerb.
  // Temples, mosques and churches: shrines where the map has only a pin, and striped compound walls.
  const worship = planPlacesOfWorship(data.worship, data.buildings, roadIndex, collisions, clearIndex)
  // The ground map: what every spot is (road, footpath, paved, building, park, plot...), which
  // everything placed from here on asks first (surfaceMap.ts).
  const surfaceMap = createSurfaceMap(data, { paved: fuel.map(forecourtOutline), plots: sites.map(siteOutline) })
  // Under the flyovers: nothing tall, and no grass (bare earth, groundCover.ts). Not paved: the concrete
  // shader over that much ground cost about 1.3 ms a frame on High.
  // The overhead layer holds each deck's underside height, for keeping trees and lamps clear of it.
  for (const { outline, underside } of flyoverFootprints(flyoverDecks)) surfaceMap.markOverhead(outline, underside)
  worldSurface.map = surfaceMap
  // A tyre puncture shop on open ground beside the bunks that have some (fuelStationData.ts).
  const tyreShops = findTyreShops(fuel, (x, z) => surfaceMap.at(x, z) === Surface.Open, collisions)
  // Landmarks to steer by: Agara Lake's water (on the surface map, before anything is planted), the
  // metro viaduct, bus shelters, the BDA Complex's board (landmarkPlacement.ts).
  const cityLandmarks = placeLandmarks({ data, surface: surfaceMap, roads: roadIndex, collisions })
  worldSurface.report.landmarks = cityLandmarks.report
  // The metro from OSM on the viaduct's pillars: tracks, stations, trains, and what waits below (transit.ts).
  const metro = planMetro({ data, landmarks: cityLandmarks, surface: surfaceMap, roads: roadIndex, collisions })
  worldSurface.report.metro = metro.report
  // The flyovers, as scenery overhead, with traffic on them and life underneath (transitPlacement.ts).
  const flyovers = planFlyovers({ decks: flyoverDecks, surface: surfaceMap, collisions })
  worldSurface.report.flyovers = flyovers.report
  // Agara's Abhaya Anjaneya statue by the flyover, and the life at its temple's door (agaraPlacement.ts).
  const lakeRows = cityLandmarks.lake
  const lakeMiddle: GroundPoint | null = lakeRows.length
    ? [PLAY_AREA.minX + lakeRows.reduce((sum, [, first, last]) => sum + (first + last) / 2, 0) / lakeRows.length, PLAY_AREA.minZ + lakeRows.reduce((sum, [row]) => sum + row, 0) / lakeRows.length]
    : null
  // Agara Lake's shore: the path round it, benches, the morning's joggers and dog walkers, birds (lakePlacement.ts).
  const lakeLife = planLakeLife({ middle: lakeMiddle, surface: surfaceMap, collisions })
  worldSurface.report.lake = lakeLife.report
  const agara = planAgara({ worship, decks: flyoverDecks, surface: surfaceMap, roads: roadIndex, collisions, stops: cityLandmarks.stops, lake: lakeMiddle })
  worldSurface.report.agara = agara.report
  // For sounds, the title card and the spots list: where things are (game/agaraPlaces.ts).
  agaraPlaces.statue = agara.statue
  agaraPlaces.temple = agara.door
  agaraPlaces.jagannath = agara.jagannath
  agaraPlaces.junction = agara.spawn
  agaraPlaces.lake = lakeLife.birds
  agaraPlaces.isUnderDeck = (x, z) => surfaceMap.isOverhead(x, z)
  // On the maps: the statue and the Jagannath temple.
  mapMarkers.list = [
    ...(agara.statue ? [{ x: agara.statue.x, z: agara.statue.z, text: 'Anjaneya Statue', color: '#e8862a' }] : []),
    ...(agara.jagannath ? [{ x: agara.jagannath.x, z: agara.jagannath.z, text: 'Jagannath Temple', color: '#d9a93a' }] : []),
  ]
  // HSR Layout's bus stand by the BDA Complex, its bays showing the routes most stops have.
  const routeCounts = new Map<string, number>()
  for (const stop of cityLandmarks.stops) for (const route of stop.routes) routeCounts.set(route, (routeCounts.get(route) ?? 0) + 1)
  const busStand = planBusStand({ data, surface: surfaceMap, roads: roadIndex, collisions, routes: [...routeCounts.entries()].sort((a, b) => b[1] - a[1]).map(([route]) => route).slice(0, 12) })
  worldSurface.report.busStand = { placed: busStand ? 1 : 0 }
  // Two of the Namma spots are simply places: the bus stand, and under any metro station (game/discovery.ts).
  spotPlaces.busstand = busStand ? { x: busStand.x, z: busStand.z } : null
  spotPlaces.metro = metro.stations.map(({ x, z }) => ({ x, z }))
  if (isDebug()) Object.assign(window, { __spots: spotPlaces })
  if (isDebug()) (window as unknown as { __deliverItLandmarks?: unknown }).__deliverItLandmarks = cityLandmarks
  lap(`sites, fuel and worship: ${fuel.length} bunks, ${fuel.filter(({ yard }) => yard > 0).length} with a yard, ${tyreShops.length} tyre shops`)
  yield STEP
  // TEMPORARY: a spot on the street in front of each Jagannath temple, facing it.
  teleportSpots.length = 0
  for (const site of worship.filter(({ faith }) => faith === 'kalinga')) {
    const inside = innerPoint(site.outline)
    const out = distanceToEdge(site.outline, inside, site.front) + 9
    const [frontX, frontZ] = site.front
    teleportSpots.push({ name: site.name ?? 'Jagannath temple', x: inside[0] + frontX * out, z: inside[1] + frontZ * out, heading: Math.atan2(-frontX, -frontZ) })
  }
  // Walls and fences go up before trees, lamps and benches, which then keep clear of them:
  // closed loops round compounds, school grounds, parks and bunks, then OSM's mapped lines.
  const boundaries = planBoundaries(data, roadIndex, collisions, { temples: templeCompounds(data.worship), plots: setback.plots, bunks: fuel.map(forecourtOutline) })
  worldSurface.report.boundaries = boundaries.report
  lap(`boundaries: ${JSON.stringify(boundaries.report)}`)
  yield STEP
  // Main roads get more showrooms; other streets the everyday mix.
  const shopFronts = fillShopUnits(houses.shopUnits, mappedShops, (roll, x, z) => {
    const near = nearestRoadPiece(roadIndex, x, z, 20)
    return near && streetPresetOf(data.roads[near.piece.road])?.name === 'main' ? typeByChanceOnMainRoad(roll) : typeByChance(roll)
  })
  // Every shop front is solid. Nearly all stand on their building's own wall; a few don't (a mapped
  // shop set on a wall its building doesn't reach along, a front wider than what's behind it), and
  // there a scooter went up the footpath and in among the painted shelves. Each front is tested
  // across its width, just behind its line; one with a gap gets a wall of its own along the line,
  // thick enough (`SHOP_FRONT_WALL.thick`) that the camera is kept out as it is by a building.
  let frontsClosed = 0
  for (const { x, z, rotation, width } of shopFronts) {
    const outX = Math.sin(rotation)
    const outZ = Math.cos(rotation)
    let open = false
    for (const across of SHOP_FRONT_WALL.across) {
      for (const depth of SHOP_FRONT_WALL.depths) {
        if (!isNearBuilding(collisions, x - outX * depth + outZ * across * width, z - outZ * depth - outX * across * width, 0.05)) open = true
      }
    }
    if (!open) continue
    frontsClosed++
    const back = SHOP_FRONT_WALL.thick / 2 + 0.05
    const half = width / 2
    addWall(collisions, [x - outX * back - outZ * half, z - outZ * back + outX * half], [x - outX * back + outZ * half, z - outZ * back - outX * half], SHOP_FRONT_WALL.thick)
  }
  lap(`shop fronts closed: ${frontsClosed} of ${shopFronts.length} had a gap behind them`)
  // Menu boards on the pavement are solid too.
  for (const { menuBoard } of shopFronts) if (menuBoard) addPost(collisions, menuBoard[0], menuBoard[1], MENU_BOARD_RADIUS)
  const props = generateRoadsideProps(data.roads, collisions, shopFronts, (x, z) => isOnForecourt(fuel, x, z))
  // The doors the rider walks in at (the dark stores, and the chai stalls and darshinis), each with
  // the way to it from the road. They're kept clear: no tree, pole, parked vehicle or person standing
  // within `DOORWAY.clear` metres of the door, or on the walk to it from where the rider parks.
  const doorways = [
    ...stores.map(({ x, z, rotation, node }) => ({ x: x + Math.sin(rotation) * 1.1, z: z + Math.cos(rotation) * 1.1, fromX: graph.xs[node], fromZ: graph.zs[node] })),
    ...shopFronts
      .filter(({ type }) => type === 'chai' || type === 'darshini')
      .map(({ x, z, rotation }) => ({ x: x + Math.sin(rotation) * 0.9, z: z + Math.cos(rotation) * 0.9, fromX: x + Math.sin(rotation) * 9, fromZ: z + Math.cos(rotation) * 9 })),
  ]
  // Each door is filed in the squares its walk and clear space reach, so a point is checked against the few
  // doors near it, not all 700 (asked of some 40,000 trees, poles, scooters and people, it was half a second).
  const doorGrid = new Map<number, typeof doorways>()
  const doorReach = Math.max(DOORWAY.clear, DOORWAY.path + 1.2) + 0.5
  const doorKey = (cellX: number, cellZ: number) => (cellX + 5000) * 10000 + (cellZ + 5000)
  for (const door of doorways) {
    for (let cellX = Math.floor((Math.min(door.x, door.fromX) - doorReach) / DOOR_CELL); cellX <= Math.floor((Math.max(door.x, door.fromX) + doorReach) / DOOR_CELL); cellX++) {
      for (let cellZ = Math.floor((Math.min(door.z, door.fromZ) - doorReach) / DOOR_CELL); cellZ <= Math.floor((Math.max(door.z, door.fromZ) + doorReach) / DOOR_CELL); cellZ++) {
        const key = doorKey(cellX, cellZ)
        const cell = doorGrid.get(key)
        if (cell) cell.push(door)
        else doorGrid.set(key, [door])
      }
    }
  }
  const inDoorway = (x: number, z: number, clear: number = DOORWAY.clear, path: number = DOORWAY.path) =>
    (doorGrid.get(doorKey(Math.floor(x / DOOR_CELL), Math.floor(z / DOOR_CELL))) ?? []).some((door) => {
      if (Math.hypot(x - door.x, z - door.z) < clear) return true
      const wayX = door.fromX - door.x
      const wayZ = door.fromZ - door.z
      const along = Math.max(0, Math.min(1, ((x - door.x) * wayX + (z - door.z) * wayZ) / (wayX * wayX + wayZ * wayZ || 1)))
      return Math.hypot(x - door.x - wayX * along, z - door.z - wayZ * along) < path
    })
  const clearedFromDoorways = { trees: 0, poles: 0, scooters: 0, people: 0 }
  const keepOffDoorways = (list: typeof props.trees, count: 'trees' | 'poles') =>
    list.filter((prop) => {
      if (!inDoorway(prop.x, prop.z)) return true
      removePost(collisions, prop.x, prop.z)
      clearedFromDoorways[count]++
      return false
    })
  props.trees = keepOffDoorways(props.trees, 'trees')
  props.lamps = keepOffDoorways(props.lamps, 'poles')
  // A cable needs both its poles.
  props.postPairs = props.postPairs.filter(({ from, to }) => !inDoorway(from.x, from.z) && !inDoorway(to.x, to.z))
  // Scooters parked by a door are part of the street; only the ones on the walk itself go.
  props.parkedScooters = props.parkedScooters.filter((prop) => {
    if (!inDoorway(prop.x, prop.z, DOORWAY.path, DOORWAY.path)) return true
    clearedFromDoorways.scooters++
    return false
  })
  lap('shop units and roadside props')
  yield STEP
  // Hedges inside the compound walls join the median shrubs, drawn together.
  props.bushes.push(...houses.hedges)
  const benches = plantParks(data, collisions, props)
  benches.push(...lakeLife.benches)
  // No tree stands on the lake's path (its ground is paved; the parks' planting doesn't ask).
  if (lakeMiddle && lakeLife.birds) {
    const reach = lakeLife.birds.reach + 40
    const onPath = (x: number, z: number) => Math.hypot(x - lakeMiddle[0], z - lakeMiddle[1]) < reach && [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].some(([dx, dz]) => surfaceMap.at(x + dx, z + dz) === Surface.Paved)
    const kept = props.trees.filter((tree) => {
      if (!onPath(tree.x, tree.z)) return true
      removePost(collisions, tree.x, tree.z)
      return false
    })
    worldSurface.report.lake = { ...lakeLife.report, treesOffPath: props.trees.length - kept.length }
    props.trees.splice(0, props.trees.length, ...kept)
  }
  // Trees placed by where they grow: palms and ashokas behind compound gates, a peepal or banyan
  // by each temple, a big tree on some junction corners (treeSpecies.ts).
  const junctions = graph.links.flatMap((links, node) => {
    if (links.length < 3) return []
    let reach = 0
    forEachRoadNear(roadIndex, graph.xs[node], graph.zs[node], 2, (piece) => (reach = Math.max(reach, piece.width / 2)))
    return [{ x: graph.xs[node], z: graph.zs[node], reach }]
  })
  props.trees.push(...plantContextTrees({ gates: houses.gates, temples: worship, junctions, roads: roadIndex, collisions }))
  // Every tree and lamp post is in: none comes up through a flyover or the viaduct (overheadClearance.ts).
  const overhead = clearOverheads(surfaceMap, props, collisions)
  worldSurface.report.overhead = overhead
  // The flyover's view of Agara's statue: no tall tree between the deck and him.
  if (agara.statue) {
    const view = { lowered: 0, removed: 0 }
    for (const deck of agara.viewDecks) {
      const cleared = keepViewClear(props, collisions, agara.statue, { ...deck.path, heights: deck.heights })
      view.lowered += cleared.lowered
      view.removed += cleared.removed
    }
    worldSurface.report.agara = { ...agara.report, viewTreesLowered: view.lowered, viewTreesRemoved: view.removed }
    lap(`statue view: ${JSON.stringify(view)}`)
  }
  lap(`overhead clearance: ${JSON.stringify(overhead)}`)
  // Carts and name boards take what room the trees, lamps and parked scooters have left.
  const life = placeStreetLife(data.roads, collisions, props)
  // The small things that tell a street's story: dogs, a cow, chairs, pots, garbage, cycles, papers, transformers.
  const { story, refused: storyRefused } = placeStoryProps({ roads: data.roads, index: roadIndex, collisions, props, shopFronts, gates: houses.gates })
    // Debug: where the story props are, to go and look at them from the console.
  // The city kit's planters beside doors were faceted cones: they're pots with leafy plants now, like the shops'.
  const potRandom = createRandom(20261119)
  for (const piece of kit.filter(({ piece }) => piece === 'Prop_Planter_Single')) {
    story.pots.push({ x: piece.x, z: piece.z, rotation: piece.rotation, variation: potRandom() })
    addPotPlants(story, piece.x, piece.z, piece.rotation, potRandom)
  }
  // The dogs out with the lake's morning walkers sit with the street's.
  story.dog.push(...lakeLife.dogs)
  for (const dog of lakeLife.dogs) addBody(collisions, dog.x, dog.z, dog.rotation, ...ANIMAL_BODY.dog)
  kit.splice(0, kit.length, ...kit.filter(({ piece }) => piece !== 'Prop_Planter_Single'))
  // The plants in the pots are small leafy bushes, drawn with the hedges in the tree style.
  props.bushes.push(...story.potPlants)
  if (isDebug()) (window as unknown as { __deliverItStory?: unknown }).__deliverItStory = story
  if (isDebug()) Object.assign(window, { __deliverItMetro: metro, __deliverItWorship: worship, __deliverItFlyovers: flyovers, __deliverItAgara: agara, __deliverItLake: lakeLife, __deliverItBusStand: busStand, __deliverItShops: shopFronts, __deliverItPitches: surfaceMap.pitches, __deliverItSurface: surfaceMap, __deliverItFuel: fuel, __deliverItBoundaries: boundaries })
  worldSurface.report['story props'] = { ...Object.fromEntries(Object.entries(story).map(([kind, list]) => [kind, list.length])), refused: storyRefused }
  lap(`parks and street life: ${props.trees.length} trees, ${props.lamps.length} lamps, ${JSON.stringify(props.counts)}; story ${JSON.stringify(worldSurface.report['story props'])}`)
  yield STEP
  // The new ground, where a road has it: kerbs, corners, raised footpaths. It sets those streets' heights.
  const edges = buildStreetEdges({
    roads: data.roads,
    pieces: roadPieces,
    index: roadIndex,
    gates: houses.gates,
    trees: props.trees,
    keepLow: (x, z) => isOnForecourt(fuel, x, z),
    fronts: shopFronts,
  })
  groundLift.at = edges.liftAt
  lap('street edges')
  yield STEP
  // Before traffic takes them over: no parked scooter with one wheel on the footpath and one off it.
  props.parkedScooters = settleParkedScooters(
    props.parkedScooters,
    edges.liftAt,
    (x, z) => !isNearBuilding(collisions, x, z, 0.45) && isClearOfRoads(roadIndex, x, z, 0.35),
  )
  // Kerbside parking: cars and bikes parallel to the road edge (streetParking.ts), made solid once
  // the traffic lanes exist, below.
  // Home: the family house nearest the spot on 16th Cross Road, and the start in front of its gate.
  const homeGate = nearestHouseGate(houses.gates, HOME_NEAR)
  const homeStart = homeGate ? startAtGate(homeGate, roadIndex, HOME_FACING) : null
  // Where this ride starts: a debug street, the place the rider was last, or home.
  const spawnSlug = requestedSpawn()
  const saved = forcedTutorial() ? null : useGameStore.getState().lastPosition
  const spawn =
    (spawnSlug === 'petrol-pump' ? petrolPumpSpawn(fuel) : spawnSlug === 'dark-store' ? darkStoreSpawn(stores[0], graph) : spawnSlug === 'gated-society' ? (society ? { ...startAtGate({ x: society.gate.x, z: society.gate.z, width: 4.2 }, roadIndex, [society.gate.x + society.alongX * 40, society.gate.z + society.alongZ * 40]), name: society.name } : null) : spawnSlug === 'agara-flyover-top' ? agara.topSpawn : spawnSlug === 'agara-flyover' ? agara.spawn : spawnSlug === 'agara-temple' ? agara.templeSpawn : spawnSlug ? findSpawn(data.roads, spawnSlug) : null) ??
    (saved ? { name: 'Where you left off', ...saved } : null) ??
    homeStart
  // Not where the ride starts, so the scooter never starts inside a parked car.
  const starts = [homeStart, spawn].filter((point) => point !== null).map(({ x, z }): [number, number] => [x, z])
  const parking = planStreetParking({
    roads: data.roads,
    pieces: roadPieces,
    graph,
    gates: houses.gates,
    collisions,
    // Nor across a door the rider walks in at, or the walk to it.
    keepClear: (x, z) => isOnForecourt(fuel, x, z) || starts.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < SPAWN_CLEAR) || inDoorway(x, z, DOORWAY.clear, DOORWAY.path + 1.2),
    roadIndex,
  })
  lap(`street parking: ${parking.cars.length} cars, ${parking.bikes.length} bikes; refused ${JSON.stringify(parking.rejected)}`)
  yield STEP
  worldSurface.report['parked vehicles'] = { cars: parking.cars.length, bikes: parking.bikes.length, ...Object.fromEntries(Object.entries(parking.rejected).map(([why, count]) => [`refused, ${why}`, count])) }
  // The physics engine: the build pauses here until it has come down (see `advanceWorld`).
  yield NEEDS_PHYSICS
  const physics = createCrashPhysics(holder.rapier!, collisions)
  lap('parked scooters and physics')
  yield STEP
  // Water collects under the Agara flyover by the junction in heavy rain.
  const features = placeRoadFeatures(graph, agara.spawn ? [{ x: agara.spawn.x, z: agara.spawn.z, reach: 170 }] : [])
  // Main roads are busier and have buses; quiet streets have less (streetPresets.ts).
  // A road with a bus stop on it has buses, whatever kind of street it is: nobody waits at a shelter no bus comes to.
  const busRoads = new Set<number>()
  for (const stop of cityLandmarks.stops) {
    const near = nearestRoadPiece(roadIndex, stop.x, stop.z, 14)
    if (near) busRoads.add(near.piece.road)
  }
  const streetAt = (x: number, z: number) => {
    const near = nearestRoadPiece(roadIndex, x, z, 4)
    if (!near) return null
    const preset = streetPresetOf(data.roads[near.piece.road])
    return preset && busRoads.has(near.piece.road) && !preset.buses ? { ...preset, buses: true } : preset
  }
  const traffic = createTrafficWorld(graph, collisions, props.parkedScooters, physics, features.breakersOnLink, Math.random, streetAt, flyovers.decks)
  // Buses pull up at the shelters, which are at OSM's bus stops (landmarkPlacement.ts).
  setBusStops(traffic, cityLandmarks.stops)
  // Traffic police at the lights nearest the Agara junction: jumping a red there is a fine (JunctionWatch.tsx).
  agaraPlaces.police = null
  agara.police = null
  if (agara.spawn) {
    let nearest: { post: (typeof traffic.signals.posts)[number]; distance: number } | null = null
    for (const post of traffic.signals.posts) {
      const distance = Math.hypot(post.x - agara.spawn.x, post.z - agara.spawn.z)
      if (distance < 600 && (!nearest || distance < nearest.distance)) nearest = { post, distance }
    }
    if (nearest) {
      const { post } = nearest
      // Beside the pole, a step back from the kerb, watching the stop line.
      const x = post.x + Math.cos(post.rotation) * 1.1
      const z = post.z - Math.sin(post.rotation) * 1.1
      agaraPlaces.police = { x, z, junction: post.junction }
      agara.police = { x, z, rotation: post.rotation }
      worldSurface.report.agara = { ...(worldSurface.report.agara ?? {}), policeMetresFromJunction: Math.round(nearest.distance) }
    }
  }
  if (isDebug()) Object.assign(window, { __deliverItTrafficWorld: traffic, __deliverItTrafficDebug: trafficDebug, __deliverItBorrow: borrow })
  lap('road features and traffic')
  yield STEP
  // After the lanes, so parked cars don't count as blocking them: traffic eases out around them instead.
  markParkedOnLanes(traffic.roadLanes, parkedFootprints(parking))
  addParkedCarWalls(collisions, parking)
  // After the lanes, as a pole by the kerb would otherwise close the pavement path beside it.
  for (const { x, z } of traffic.signals.posts) addPost(collisions, x, z, SIGNAL_POLE_RADIUS)
  // Medians too: a lane runs close beside each, and would otherwise count as blocked.
  for (const { start, end, width } of edges.medians) addWall(collisions, start, end, width)
  // Railings on the way into the junctions, after the lanes for the same reason.
  const railings = planJunctionRailings(traffic.signals.posts, roadIndex, houses.gates, collisions, (x, z) => isOnForecourt(fuel, x, z))
  const fences = [...boundaries.runs, ...railings]
  // Flats are delivered to at the building's door (missions/Errand.tsx), in through the compound's
  // open gate. Where that walk is blocked all the same (a tree or a post in the gateway, another
  // plot's wall), the door is marked `shutIn`, and the way in is at the gate (missionPlanner.ts).
  const gatedFlats = houses.doors.filter((door) => door.apartment && door.gate)
  for (const door of gatedFlats) {
    const { x, z, outX, outZ, gate } = door
    if (!gate) continue
    // Straight in through the middle of the gate, or to either side of something standing in it.
    door.shutIn = ![0, 1.2, -1.2].some((side) => hasClearLine(collisions, gate.x + outX * 1.5 + outZ * side, gate.z + outZ * 1.5 - outX * side, x + outX * 1.2 + outZ * side * 0.5, z + outZ * 1.2 - outX * side * 0.5, 0.3))
  }
  const shutIn = gatedFlats.filter((door) => door.shutIn)
  worldSurface.report.flatDoors = { behindAGate: gatedFlats.length, enteredAtTheGate: shutIn.length }
  if (isDebug()) Object.assign(window, { __flatDoors: { gated: gatedFlats, shutIn } })
  const tanks = [...generateRoofTanks(data.buildings), ...houses.tanks]
  lap('railings and tanks')
  yield STEP
  const groundSurface = createSurface(data.roads, features, edges.heightAt)
  // The flyovers are ridden: a wheel no more than a step below a deck is on it (transitPlacement.ts).
  const decks = createDeckLevels(flyovers.decks)
  lap(`flyover ends: ${deckReport.endsClosed} closed, ${deckReport.endsLeftOpen} left open where they join another deck`)
  if (isDebug()) (window as unknown as { __deliverItDeckSolid?: unknown }).__deliverItDeckSolid = (x: number, z: number, height: number, radius: number) => isNearBuilding(decks.collisionsAt(height), x, z, radius)
  const surface: RideSurface = {
    wetAt: groundSurface.wetAt,
    heightAt(x, z, near = 0) {
      const ground = groundSurface.heightAt(x, z)
      const deck = decks.heightAt(x, z, near + DECK_STEP_UP)
      return deck !== null && deck > ground ? deck : ground
    },
  }
  const newSoilArea = findNewGroundArea(roadPieces.filter((piece) => usesNewGround(data.roads[piece.road])))
  // Shopkeepers, customers and walkers at the shops, as many as each street's preset says.
  const shopPeople = planShopPeople(shopFronts, data.roads, roadIndex)
  // Nobody stands about in a doorway the rider walks in at, or paces across one.
  const peopleBefore = shopPeople.standing.length + shopPeople.walkers.length
  shopPeople.standing = shopPeople.standing.filter((person) => !inDoorway(person.x, person.z))
  shopPeople.walkers = shopPeople.walkers.filter(({ from, to }) => !inDoorway(from[0], from[1]) && !inDoorway(to[0], to[1]) && !inDoorway((from[0] + to[0]) / 2, (from[1] + to[1]) / 2))
  clearedFromDoorways.people = peopleBefore - shopPeople.standing.length - shopPeople.walkers.length
  worldSurface.report.doorways = { doors: doorways.length, ...clearedFromDoorways }
  // The sellers and devotees at Agara's temple door stand with the rest.
  // Traffic police at the major junctions too: the widest signal junctions (they're listed widest first), spaced apart (game/police.ts).
  policePosts.list = agaraPlaces.police && agara.police ? [{ ...agaraPlaces.police, rotation: agara.police.rotation, name: 'Agara junction' }] : []
  for (let junction = 0; junction < traffic.signals.junctions.length && policePosts.list.length < POLICE.junctions + 1; junction++) {
    const node = traffic.signals.junctions[junction].node
    const jx = graph.xs[node]
    const jz = graph.zs[node]
    if (policePosts.list.some((other) => Math.hypot(other.x - jx, other.z - jz) < POLICE.spacing)) continue
    const post = traffic.signals.posts.find((candidate) => candidate.junction === junction)
    if (!post) continue
    // Beside the pole on the side away from the road: straight out from the stop line's middle, past the pole.
    const awayX = post.x - post.stopX
    const awayZ = post.z - post.stopZ
    const away = Math.hypot(awayX, awayZ) || 1
    const x = post.x + (awayX / away) * 0.9
    const z = post.z + (awayZ / away) * 0.9
    if (isNearBuilding(collisions, x, z, 0.4) || surfaceMap.at(x, z) === Surface.Road) continue
    policePosts.list.push({ x, z, rotation: post.rotation, junction, name: graph.roadNames[node] ? `${graph.roadNames[node]} junction` : 'the junction' })
    shopPeople.standing.push({ x, z, heading: post.rotation, body: 0, tint: 0.92, skin: 0.78, idle: IDLE_POSE.weight, phase: junction * 0.7 })
  }
  if (isDebug()) Object.assign(window, { __police: policePosts })
  shopPeople.standing.push(...agara.people)
  // The traffic policeman at the junction's lights, facing the traffic he watches.
  if (agara.police) shopPeople.standing.push({ x: agara.police.x, z: agara.police.z, heading: agara.police.rotation, body: 0, tint: 0.92, skin: 0.8, idle: IDLE_POSE.weight, phase: 1.3 })
  // Kids out playing on the sports pitches, which get their courts, hoops, nets and stumps (pitches.ts).
  for (const [i, { x, z, heading }] of planPitches(surfaceMap.pitches, collisions).entries())
    shopPeople.standing.push({ x, z, heading, body: 1, tint: (i * 0.61) % 1, skin: 0.72 + ((i * 0.17) % 0.33), idle: i % 3 === 0 ? IDLE_POSE.weight : IDLE_POSE.still, phase: i * 3.1 })
  // People on the bus stand's island.
  for (const [i, { x, z, heading }] of (busStand?.people ?? []).entries())
    shopPeople.standing.push({ x, z, heading, body: (i % 2) as 0 | 1, tint: (i * 0.41) % 1, skin: 0.72 + ((i * 0.13) % 0.33), idle: i % 3 === 0 ? IDLE_POSE.phone : IDLE_POSE.weight, phase: i * 1.7 })
  // People waiting at the bus stops: two to five in front of each shelter, facing the road. They get
  // on when a bus pulls up, and others come along to wait in their place (ShopPeople.tsx).
  cityLandmarks.stops.forEach((stop, i) => {
    const waiting = 2 + ((i * 7) % 4)
    const alongX = Math.cos(stop.rotation)
    const alongZ = -Math.sin(stop.rotation)
    for (let k = 0; k < waiting; k++) {
      const across = (k - (waiting - 1) / 2) * 0.95 + ((i % 5) - 2) * 0.2
      const out = 0.15 + (k % 2) * 0.55
      shopPeople.standing.push({ x: stop.x + alongX * across + Math.sin(stop.rotation) * out, z: stop.z + alongZ * across + Math.cos(stop.rotation) * out, heading: stop.rotation + ((k % 3) - 1) * 0.3, body: ((i + k) % 2) as 0 | 1, tint: ((i * 0.37 + k * 0.29) % 1), skin: 0.72 + ((i + k) * 0.11) % 0.33, idle: (i + k) % 3 === 0 ? IDLE_POSE.phone : (i + k) % 3 === 1 ? IDLE_POSE.weight : IDLE_POSE.still, phase: i * 2.3 + k * 1.1, stop: { x: stop.x, z: stop.z, alongX, alongZ } })
    }
  })
  talkPlaces.stops = cityLandmarks.stops
  // At every vendor's cart: the vendor beside it, facing the road, and at most of them a customer or two on the footpath in front.
  life.carts.forEach((cart, i) => {
    const alongX = Math.cos(cart.rotation)
    const alongZ = -Math.sin(cart.rotation)
    // Which side of the cart the road is on.
    const roadSide = surfaceMap.at(cart.x + alongZ * 3.4, cart.z - alongX * 3.4) === Surface.Road ? 1 : surfaceMap.at(cart.x - alongZ * 3.4, cart.z + alongX * 3.4) === Surface.Road ? -1 : 0
    if (roadSide === 0) return
    const toRoadX = alongZ * roadSide
    const toRoadZ = -alongX * roadSide
    const facingRoad = Math.atan2(toRoadX, toRoadZ)
    const end = i % 2 ? 1 : -1
    const free = (x: number, z: number) => !isNearBuilding(collisions, x, z, 0.3) && surfaceMap.at(x, z) !== Surface.Road
    const vendor = { x: cart.x + alongX * end * 1.2 - toRoadX * 0.15, z: cart.z + alongZ * end * 1.2 - toRoadZ * 0.15 }
    if (free(vendor.x, vendor.z)) shopPeople.standing.push({ ...vendor, heading: facingRoad - end * 0.5, body: 0, tint: (i * 0.43 + 0.1) % 1, skin: 0.7 + ((i * 0.19) % 0.3), idle: i % 2 ? IDLE_POSE.weight : IDLE_POSE.still, phase: i * 1.9 })
    const customers = (i * 5) % 3
    for (let k = 0; k < customers; k++) {
      const x = cart.x + toRoadX * 1.15 + alongX * (k - (customers - 1) / 2) * 0.8
      const z = cart.z + toRoadZ * 1.15 + alongZ * (k - (customers - 1) / 2) * 0.8
      if (free(x, z)) shopPeople.standing.push({ x, z, heading: facingRoad + Math.PI + (k - 0.5) * 0.4, body: ((i + k) % 2) as 0 | 1, tint: (i * 0.31 + k * 0.47) % 1, skin: 0.72 + (((i + k) * 0.13) % 0.33), idle: k % 2 ? IDLE_POSE.chat : IDLE_POSE.weight, phase: i * 0.9 + k * 2.1 })
    }
  })
  // The petrol bunks' attendants, at the car filling up at each (fuelStationData.ts).
  const pumps = [...fuel.map(pumpVisitors), ...tyreShops.map((shop) => {
    const { vehicles, mechanic } = tyreShopVisitors(shop)
    return { vehicles, attendants: [mechanic] }
  })]
  pumps.forEach(({ attendants }, i) =>
    attendants.forEach(({ x, z, heading }) => shopPeople.standing.push({ x, z, heading, body: 0, tint: (i * 0.37) % 1, skin: 0.8, idle: IDLE_POSE.weight, phase: i * 7 })),
  )
  lap('surface, soil and shop people')
  yield STEP
  // Signs go on walls only, so they can be placed at any point once the buildings are in.
  const landmarks = placeLandmarkSigns(data.roads, collisions)
  const home = homeGate ? { x: homeGate.x, z: homeGate.z } : null
  // Chai stalls, by their street, for the phone's Maps app to offer as places to go.
  const chaiStalls = shopFronts
    .filter(({ type }) => type === 'chai')
    .map(({ x, z }) => {
      const near = nearestRoadPiece(roadIndex, x, z, 25)
      const street = near ? data.roads[near.piece.road].properties.name : undefined
      return { x, z, name: street ? `Chai stall · ${street}` : 'Chai stall' }
    })
  // What kind of place each spot is, for the sounds that belong to places (game/areas.ts).
  setAreas({
    signals: signalNodes.map((node) => ({ x: graph.xs[node], z: graph.zs[node] })),
    shops: shopFronts.map(({ x, z }) => ({ x, z })),
    // The Agara temples have their own bells (placeSounds.ts).
    temples: worship
      .map(({ outline }) => ({ x: outline.reduce((sum, [px]) => sum + px, 0) / outline.length, z: outline.reduce((sum, [, pz]) => sum + pz, 0) / outline.length }))
      .filter(({ x, z }) => ![agaraPlaces.temple, agaraPlaces.jagannath].some((own) => own && Math.hypot(own.x - x, own.z - z) < 90)),
    vendors: life.carts.map(({ x, z }) => ({ x, z })),
    water: agaraPlaces.lake ? [agaraPlaces.lake] : [],
    streetAt: (x, z) => streetAt(x, z)?.name ?? null,
  })
  if (isDebug()) Object.assign(window, { __areaAt: areaAt })
  // Chai stalls and darshinis can be walked into, to eat and rest (game/eateries.ts): worth getting off for.
  eateries.list = shopFronts
    .filter(({ type }) => type === 'chai' || type === 'darshini')
    .map(({ x, z, rotation, type }) => ({ x, z, outX: Math.sin(rotation), outZ: Math.cos(rotation), kind: type === 'chai' ? 'chai' as const : 'darshini' as const }))
  fixedInterests.list = eateries.list.map(({ x, z }) => ({ x, z, reach: 16 }))
  if (isDebug()) Object.assign(window, { __eateries: eateries })
  lap('spawn and landmarks' + (CHECK ? ` [check ${planChecksum([kit, shopFronts, props, landmarks, spawn, shopPeople, sites, fuel, tyreShops, houses.doors, story, fences, features, stores.map(({ x, z, node }) => [x, z, node]), parking.cars.length, parking.bikes.length])}]` : ''))
  yield STEP

  return { collisions, props, shopFronts, kit, graph, traffic, tanks, benches, stores, houses, life, sites, surface, features, landmarks, fuel, edges, newSoilArea, fences, worship, spawn, shopPeople, infill, home, streetParked: [...parking.cars, ...parking.bikes, ...pumps.flatMap(({ vehicles }) => vehicles)], chaiStalls, surfaceMap, story, cityLandmarks, tyreShops, metro, flyovers, busStand, agara, lakeLife, society, deckCollisions: decks.collisionsAt }
}

/** Tells the loading screen a part is on screen. It sits beside the part, so it only mounts once the part has. */
/**
 * Draws the whole built world once behind the loading screen, with nothing culled, then lets the
 * ride start: shaders for everything (the metro's, the trains', the shadow ones, which only compile
 * when something is first drawn into the shadow map), every geometry and every texture reach the GPU
 * now, not in the frame where each first comes into view. Instanced meshes with no copies yet (the
 * trains, waiting off the line) are drawn with one for this frame.
 */
function Prewarm() {
  const { gl, scene, camera } = useThree()
  const ready = useLaunch((state) => state.built.length >= WORLD_PART_COUNT && !state.warmed)
  useEffect(() => {
    if (!ready) return
    let live = true
    // A frame on, so every part has had its first frame (instance lists filled).
    const id = requestAnimationFrame(async () => {
      markLoad('prewarm start')
      const culled: THREE.Object3D[] = []
      const empty: THREE.InstancedMesh[] = []
      scene.traverse((object) => {
        if (object.frustumCulled) {
          culled.push(object)
          object.frustumCulled = false
        }
        if (object instanceof THREE.InstancedMesh && object.count === 0 && object.instanceMatrix.count > 0) {
          empty.push(object)
          object.count = 1
        }
      })
      try {
        await gl.compileAsync(scene, camera)
        if (!live) return
        gl.shadowMap.needsUpdate = true
        gl.render(scene, camera)
      } finally {
        for (const object of culled) object.frustumCulled = true
        for (const mesh of empty) mesh.count = 0
      }
      markLoad('prewarm done')
      if (live) useLaunch.setState({ warmed: true })
    })
    return () => {
      live = false
      cancelAnimationFrame(id)
    }
  }, [ready, gl, scene, camera])
  return null
}

function Built({ name }: { name: WorldPart }) {
  useEffect(() => {
    markLoad(`part: ${name}`)
    markPartBuilt(name)
  }, [name])
  return null
}

/**
 * Marks when a part starts rendering. Parts render one after another, so the time to the next
 * part's mark is how long this one took to build its shapes (see dev/loadTimeline.ts).
 */
function RenderMark({ name }: { name: WorldPart }) {
  markLoad(`render: ${name}`)
  return null
}

/**
 * Parts whose objects never move once placed. three.js works out every object's place in the
 * world again every frame (`updateMatrixWorld`), about a tenth of the game's JavaScript; for these
 * it's worked out once, and the whole branch is skipped after that. Their streamed squares are
 * added at the origin, where nothing needs working out. Anything that moves an object (the sky,
 * the sun, grass, street life, the player and traffic) is left out.
 */
const STILL_PARTS = new Set<WorldPart>([
  'ground', 'parks', 'roads', 'kerbs', 'streetEdges', 'restrictedWall', 'sites', 'markings', 'roadFeatures', 'buildings',
  'houses', 'stilts', 'hoardings', 'cityKit', 'cables', 'shops', 'landmarks', 'fuel', 'temples', 'fences', 'boundary',
])

/** One part of the world, with its own Suspense boundary. */
function Part({ name, children }: { name: WorldPart; children: ReactNode }) {
  const group = useRef<THREE.Group>(null)
  return (
    <Suspense fallback={null}>
      <RenderMark name={name} />
      {/* Named, so a profile can tell which part each draw call belongs to. A group draws nothing. */}
      <group ref={group} name={`part:${name}`}>{children}</group>
      {STILL_PARTS.has(name) && <HoldStill group={group} />}
      <Built name={name} />
    </Suspense>
  )
}

/**
 * Works out a still part's place in the world once, then has three.js skip it. It sits inside the
 * part's Suspense boundary, after it, so it runs when the part's contents are actually on screen,
 * and again when a change of quality has remounted any of them.
 */
function HoldStill({ group }: { group: RefObject<THREE.Group | null> }) {
  const quality = useGameStore((state) => state.quality)
  useLayoutEffect(() => placeOnce(group.current), [group, quality])
  return null
}

function placeOnce(still: THREE.Group | null) {
  if (!still) return
  still.matrixWorldAutoUpdate = true
  still.updateMatrixWorld(true)
  still.matrixWorldAutoUpdate = false
}

export function World() {
  const data = use(loadMapData())
  // Most of the build needs only the map: it starts now, while the physics engine may still be downloading.
  startWorld(data)
  const rapier = use(loadRapier())

  const { collisions, props, shopFronts, kit, graph, traffic, tanks, benches, stores, houses, life, sites, surface, features, landmarks, fuel, edges, newSoilArea, fences, worship, spawn, shopPeople, infill, home, streetParked, chaiStalls, surfaceMap, story, cityLandmarks, tyreShops, metro, flyovers, busStand, agara, lakeLife, society, deckCollisions } =
    getWorld(data, rapier)
  useEffect(() => useLaunch.setState({ planned: true }), [])
  // "Use any vehicle" can take the cars and bikes parked along the kerbs (game/borrow.ts).
  useEffect(() => {
    borrow.kerbside = streetParked
    borrow.collisions = collisions
  }, [streetParked, collisions])
  useEffect(() => useGameStore.getState().setPlaces({ chai: chaiStalls }), [chaiStalls])

  // Each part has its own Suspense boundary, the player and traffic included.
  // While a part's textures or models load, it "suspends". Without a boundary of
  // its own, React would throw away every part not yet on screen and redo it,
  // rebuilding their shapes each time. With one, the parts that are ready go on
  // screen, and only the part still loading waits.
  return (
    <Suspense fallback={null}>
      <WarmAssets>
        <Part name="sky"><Sky /></Part>
        <Part name="lighting"><Lighting /></Part>
        <Part name="ground"><Ground newSoilArea={newSoilArea} surface={surfaceMap} /></Part>
        <Part name="parks"><Parks data={data} /></Part>
        <Part name="grass"><GrassField surface={surfaceMap} /></Part>
        <Part name="roads"><Roads roads={data.roads} /></Part>
        <Part name="kerbs"><Kerbs roads={data.roads} collisions={collisions} isInCorner={edges.isInCorner} /></Part>
        <Part name="streetEdges"><StreetEdges edges={edges} /></Part>
        <Part name="restrictedWall"><RestrictedWall zones={data.restricted} /></Part>
        <Part name="sites"><ConstructionSites sites={sites} /></Part>
        <Part name="markings"><RoadMarkings roads={data.roads} /></Part>
        <Part name="roadFeatures"><RoadDetails features={features} /></Part>
        <Part name="buildings"><Buildings buildings={data.buildings} /></Part>
        <Part name="houses"><HouseKitMesh kit={houses} /></Part>
        <Part name="stilts">
          <StiltParking vehicles={[...houses.stiltParking, ...infill.parkedCars]} />
          <StiltParking vehicles={streetParked} drawDistance={STREET_PARKING_DRAW} carModels={STREET_CAR_MODELS} />
        </Part>
        <Part name="hoardings"><Hoardings hoardings={infill.hoardings} /></Part>
        <Part name="cityKit"><CityKit placements={kit} /></Part>
        <Part name="darkStore"><DarkStores stores={stores} /></Part>
        <Part name="props"><RoadsideProps props={props} tanks={tanks} benches={benches} creepers={houses.creepers} bushes={props.bushes} /></Part>
        <Part name="streetLife"><StreetLife life={life} kolams={houses.kolams} /></Part>
        <Part name="story"><StoryProps story={story} /></Part>
        <Part name="cityLandmarks"><CityLandmarks landmarks={cityLandmarks} /></Part>
        <Part name="cables"><Cables props={props} collisions={collisions} /></Part>
        <Part name="shops"><ShopFronts shopFronts={shopFronts} /></Part>
        <Part name="shopPeople"><ShopPeople people={shopPeople} traffic={traffic} /><StrayDogs traffic={traffic} collisions={collisions} /></Part>
        <Part name="landmarks"><LandmarkSigns signs={landmarks} /></Part>
        <Part name="fuel"><FuelStations stations={fuel} tyreShops={tyreShops} /><EvChargers stations={fuel} /></Part>
        <Part name="pitches"><SportsPitches pitches={surfaceMap.pitches} /></Part>
        <Part name="transit"><Transit metro={metro} flyovers={flyovers} busStand={busStand} /></Part>
        <Part name="agara"><Agara agara={agara} /><LakeLife lake={lakeLife} /><Festival festival={agara.festival} traffic={traffic} collisions={collisions} graph={graph} /><CityEvents traffic={traffic} collisions={collisions} graph={graph} /></Part>
        <Part name="temples"><Temples sites={worship} /></Part>
        <Part name="fences"><Fences runs={fences} />{society && <SocietyGate society={society} />}</Part>
        <Part name="boundary"><Boundary /><Skyline /></Part>
        {isDebug() && <SurfaceDebug surface={surfaceMap} />}
        <Prewarm />
        <Part name="player"><Player stores={stores} collisions={collisions} deckCollisions={deckCollisions} graph={graph} traffic={traffic} surface={surface} bunks={fuel} spawn={spawn} home={home} /></Part>
      </WarmAssets>
    </Suspense>
  )
}

/** The box round every road with the new ground, as min x, min z, max x, max z, where the new soil is tried. */
function findNewGroundArea(pieces: { start: [number, number]; end: [number, number] }[]): [number, number, number, number] {
  if (pieces.length === 0) return [0, 0, 0, 0]
  const xs = pieces.flatMap((piece) => [piece.start[0], piece.end[0]])
  const zs = pieces.flatMap((piece) => [piece.start[1], piece.end[1]])
  const margin = 40
  return [Math.min(...xs) - margin, Math.min(...zs) - margin, Math.max(...xs) + margin, Math.max(...zs) + margin]
}
