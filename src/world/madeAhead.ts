import type { LineFeature } from './mapData'
import type { CollisionWorld } from './collision'
import type { ConstructionSite } from './sitePlacement'
import type { SurfaceMap } from './surfaceMap'
import type { Flyovers } from './transitPlacement'

/*
 * The parts' heaviest shapes, made from the planned city while the title screen waits.
 *
 * The city is planned on the title screen (World.tsx's `planAhead`), but each part still built its
 * shapes from the plan after Play: the flyovers' decks, the ground's grass cover, the kerbs, the
 * building sites and the footpaths' pavers were a second and more of the load. Each of those parts
 * adds a task here, at import, that makes its shapes and keeps them where the part will look first;
 * once the plan is done they run one at a time between frames, and stop the moment Play is pressed
 * (what's left is made in the load, as before).
 */

/** What the tasks are made from: pieces of the planned city. */
export type AheadPlan = {
  roads: LineFeature[]
  collisions: CollisionWorld
  isInCorner: (x: number, z: number) => boolean
  sites: ConstructionSite[]
  surface: SurfaceMap
  flyovers: Flyovers
}

export const aheadTasks: ((plan: AheadPlan) => void)[] = []

const kept = new WeakMap<object, Map<string, unknown>>()

/**
 * What `make` makes from `from`, made once and kept for as long as `from` is (the same plan gives
 * the same thing). A part that frees it on unmounting is given the freed one again if it mounts
 * again: three.js sends a freed shape or picture to the graphics card again when it's next drawn.
 */
export function keptAhead<T>(from: object, name: string, make: () => T): T {
  let byName = kept.get(from)
  if (!byName) {
    byName = new Map()
    kept.set(from, byName)
  }
  if (!byName.has(name)) byName.set(name, make())
  return byName.get(name) as T
}

/** Runs the tasks one at a time between frames, while `waiting` says Play still hasn't been pressed. */
export function runAhead(plan: AheadPlan, waiting: () => boolean) {
  let next = 0
  const run = () => {
    if (next >= aheadTasks.length || !waiting()) return
    aheadTasks[next++](plan)
    setTimeout(run, 0)
  }
  setTimeout(run, 0)
}
