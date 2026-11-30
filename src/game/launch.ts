import { create } from 'zustand'

/**
 * The parts of the world, in the order World draws them, each with the name the
 * loading screen shows while it's being built.
 */
export const WORLD_PARTS = {
  sky: 'Sky',
  lighting: 'Sunlight',
  ground: 'Ground',
  parks: 'Parks',
  grass: 'Grass',
  roads: 'Roads',
  kerbs: 'Kerbs',
  streetEdges: 'Street edges',
  restrictedWall: 'The military wall',
  sites: 'Building sites',
  markings: 'Road markings',
  roadFeatures: 'Speed breakers and potholes',
  buildings: 'Buildings',
  houses: 'Balconies and gates',
  stilts: 'Stilt parking',
  hoardings: 'Hoardings',
  cityKit: 'Street details',
  darkStore: 'The dark store',
  props: 'Trees and lamps',
  streetLife: 'Street life',
  story: 'Dogs, chairs and clutter',
  cityLandmarks: 'The lake, the metro and bus shelters',
  cables: 'Cables',
  shops: 'Shops',
  landmarks: 'Shop signs',
  shopPeople: 'Shopkeepers and customers',
  fuel: 'Petrol bunks',
  pitches: 'Sports pitches',
  transit: 'The metro, flyovers and bus stands',
  agara: 'The Anjaneya statue at Agara',
  temples: 'Temples, mosques and churches',
  fences: 'Walls, fences and railings',
  boundary: 'The edge of the map',
  player: 'Your scooter and the traffic',
} as const

export type WorldPart = keyof typeof WORLD_PARTS

export const WORLD_PART_COUNT = Object.keys(WORLD_PARTS).length

type Launch = {
  /** Play was pressed, so the loading screen is up. */
  requested: boolean
  /**
   * The loading screen has been painted. Building the world keeps the page busy
   * for seconds at a time, so it waits for this, or the title would freeze
   * instead of the loading screen showing.
   */
  curtainDrawn: boolean
  /** Everything has been placed: roads, houses, trees, traffic lanes. */
  planned: boolean
  /** The parts that are on screen, newest last. */
  built: WorldPart[]
  /**
   * Streamed parts still building the map squares right around the rider. The ride waits for
   * them behind the loading screen, so riding doesn't start with a run of long frames.
   */
  nearWaiting: string[]
  /**
   * Everything built has been drawn once, behind the loading screen, with nothing culled: every
   * shader (shadow ones too), geometry and texture is on the GPU before riding (Prewarm in World.tsx).
   */
  warmed: boolean
  /**
   * The loading screen is still over the picture, though the ride has started behind it: it stays
   * until the frame rate has settled (LoadingScreen.tsx). The rider's controls are held meanwhile.
   */
  covered: boolean
  /** Streamed parts with squares still to build in reach, under the cover (`setStreamWaiting`). */
  streamWaiting: string[]
}

/** How far along getting from the title screen to riding is. Nothing here is saved. */
export const useLaunch = create<Launch>(() => ({ requested: false, curtainDrawn: false, planned: false, built: [], nearWaiting: [], streamWaiting: [], warmed: false, covered: true }))

/**
 * A streamed part says whether it still has squares to build within its reach of the rider, while the
 * cover is up (`streamWaiting`): the cover stays until they're all built (ui/LoadingScreen.tsx), so the
 * streets round about aren't still being built, at a frame's small share, in the first seconds of riding.
 */
export function setStreamWaiting(id: string, waiting: boolean) {
  const { streamWaiting } = useLaunch.getState()
  if (waiting === streamWaiting.includes(id)) return
  useLaunch.setState({ streamWaiting: waiting ? [...streamWaiting, id] : streamWaiting.filter((other) => other !== id) })
}

/**
 * Between the ride starting and the cover lifting, squares within `reach` metres of the rider build at
 * `budget` ms a frame, and the cover waits for them; further ones stream in as they always do. Only
 * then: before the ride starts, that much a frame on squares further off slowed the parts' building
 * (the load, on a laptop on battery, went from about 10 s to 12 to 18).
 */
export const COVER_STREETS = { reach: 160, budget: 40 }

/** A streamed part says whether it's still building squares around the rider (see `nearWaiting`). */
export function setNearWaiting(id: string, waiting: boolean) {
  const { nearWaiting } = useLaunch.getState()
  if (waiting === nearWaiting.includes(id)) return
  useLaunch.setState({ nearWaiting: waiting ? [...nearWaiting, id] : nearWaiting.filter((other) => other !== id) })
}

/**
 * Milliseconds a frame may spend on squares right around the rider: plenty behind the loading
 * screen, where nobody sees a slow frame, and a share of one frame once riding.
 */
export const NEAR_BUDGET = { loading: 60, riding: 8 }

export function markPartBuilt(part: WorldPart) {
  const { built } = useLaunch.getState()
  if (!built.includes(part)) useLaunch.setState({ built: [...built, part] })
}
