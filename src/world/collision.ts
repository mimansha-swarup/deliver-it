import type { PolygonFeature } from './mapData'
import { isRingInPlayArea, lonLatToWorld, type GroundPoint } from './worldUtils'

/** A building outline in world coordinates. The last point joins back to the first. */
export type Footprint = GroundPoint[]

/** Buildings sorted into grid cells, so a check only looks at those nearby. */
export type CollisionWorld = Map<number, Footprint[]>

const CELL_SIZE = 20

/** Largest radius a check may use. Footprints are stored in every cell this close. */
const MAX_CHECK_RADIUS = 2

/** Enough for a tight corner between two buildings, where one push causes another. */
const PUSH_PASSES = 3

function toCell(position: number): number {
  return Math.floor(position / CELL_SIZE)
}

/** One number for a pair of cells. The offset keeps negative cells unique. */
function cellKey(cellX: number, cellZ: number): number {
  return (cellX + 5000) * 10000 + (cellZ + 5000)
}

/**
 * Each footprint's box: [min x, max x, min z, max z]. A check first asks whether the point is
 * near the box at all, which rules out nearly every footprint in a cell without measuring it.
 * Kept on the footprint itself: loading asks millions of times, and looking each one up in a
 * WeakMap was a fifth of that.
 */
type Boxed = Footprint & { box?: [number, number, number, number] }

export function addFootprint(world: CollisionWorld, footprint: Footprint) {
  const xs = footprint.map(([x]) => x)
  const zs = footprint.map(([, z]) => z)
  ;(footprint as Boxed).box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  const firstX = toCell(Math.min(...xs) - MAX_CHECK_RADIUS)
  const lastX = toCell(Math.max(...xs) + MAX_CHECK_RADIUS)
  const firstZ = toCell(Math.min(...zs) - MAX_CHECK_RADIUS)
  const lastZ = toCell(Math.max(...zs) + MAX_CHECK_RADIUS)

  for (let cellX = firstX; cellX <= lastX; cellX++) {
    for (let cellZ = firstZ; cellZ <= lastZ; cellZ++) {
      const key = cellKey(cellX, cellZ)
      const cell = world.get(key)
      if (cell) cell.push(footprint)
      else world.set(key, [footprint])
    }
  }
}

export function createCollisionWorld(buildings: PolygonFeature[]): CollisionWorld {
  const world: CollisionWorld = new Map()

  for (const building of buildings) {
    const ring = building.geometry.coordinates[0]
    if (!isRingInPlayArea(ring)) continue

    addFootprint(
      world,
      ring.slice(0, -1).map((position): GroundPoint => {
        const [x, , z] = lonLatToWorld(position)
        return [x, z]
      }),
    )
  }

  return world
}

/** A copy that later additions to the original don't change. The outlines themselves are shared, as they never change. */
export function copyCollisionWorld(world: CollisionWorld): CollisionWorld {
  return new Map([...world].map(([key, cell]) => [key, [...cell]]))
}

/** Adds a thin solid wall from one point to another, such as a compound wall. */
export function addWall(world: CollisionWorld, [startX, startZ]: GroundPoint, [endX, endZ]: GroundPoint, thickness: number): Footprint | null {
  const length = Math.hypot(endX - startX, endZ - startZ)
  if (length === 0) return null
  const sideX = (-(endZ - startZ) / length) * (thickness / 2)
  const sideZ = ((endX - startX) / length) * (thickness / 2)
  const footprint: Footprint = [
    [startX + sideX, startZ + sideZ],
    [endX + sideX, endZ + sideZ],
    [endX - sideX, endZ - sideZ],
    [startX - sideX, startZ - sideZ],
  ]
  addFootprint(world, footprint)
  return footprint
}

/** Takes a footprint out again (the very one that was added): a barricade that's only up for a while. */
export function removeFootprint(world: CollisionWorld, footprint: Footprint) {
  for (const cell of world.values()) {
    const index = cell.indexOf(footprint)
    if (index >= 0) cell.splice(index, 1)
  }
}

/** Adds a small solid post, such as a tree trunk or a lamp post. */
/**
 * An animal standing or lying (a cow, a sleeping dog): solid along its body, `back` to `ahead` metres
 * along the way it faces (`heading`, its nose along +z turned about y) and `width` across. A post at
 * its middle let the rider through its head and its rump.
 */
export function addBody(world: CollisionWorld, x: number, z: number, heading: number, back: number, ahead: number, width: number): Footprint | null {
  const alongX = Math.sin(heading)
  const alongZ = Math.cos(heading)
  return addWall(world, [x - alongX * back, z - alongZ * back], [x + alongX * ahead, z + alongZ * ahead], width)
}

export function addPost(world: CollisionWorld, x: number, z: number, radius: number) {
  const sides = 6
  const footprint: Footprint = []
  for (let side = 0; side < sides; side++) {
    const angle = (side / sides) * Math.PI * 2
    footprint.push([x + Math.cos(angle) * radius, z + Math.sin(angle) * radius])
  }
  addFootprint(world, footprint)
}

/** Takes away a post added by `addPost` at (x, z), from every cell it's in. False if there's none there. */
export function removePost(world: CollisionWorld, x: number, z: number): boolean {
  const isPost = (footprint: Footprint) => {
    if (footprint.length !== 6) return false
    let sumX = 0
    let sumZ = 0
    for (const [px, pz] of footprint) {
      sumX += px
      sumZ += pz
    }
    return Math.abs(sumX / 6 - x) < 0.01 && Math.abs(sumZ / 6 - z) < 0.01
  }
  let found = false
  const reach = MAX_CHECK_RADIUS + 1
  for (let cellX = toCell(x - reach); cellX <= toCell(x + reach); cellX++) {
    for (let cellZ = toCell(z - reach); cellZ <= toCell(z + reach); cellZ++) {
      const key = cellKey(cellX, cellZ)
      const cell = world.get(key)
      if (!cell) continue
      const index = cell.findIndex(isPost)
      if (index < 0) continue
      cell.splice(index, 1)
      found = true
    }
  }
  return found
}

/**
 * Finds the nearest point on a footprint's outline, and whether (x, z) is inside.
 * "Inside" uses the ray test: walk in one direction and count the walls you
 * cross. An odd number means you started inside.
 */
function measureFootprint(footprint: Footprint, x: number, z: number) {
  let nearestX = 0
  let nearestZ = 0
  let nearestSquared = Infinity
  let inside = false

  for (let i = 0, previous = footprint.length - 1; i < footprint.length; previous = i++) {
    const [ax, az] = footprint[previous]
    const [bx, bz] = footprint[i]
    const edgeX = bx - ax
    const edgeZ = bz - az

    const lengthSquared = edgeX * edgeX + edgeZ * edgeZ
    const along = lengthSquared === 0 ? 0 : ((x - ax) * edgeX + (z - az) * edgeZ) / lengthSquared
    const clamped = Math.max(0, Math.min(1, along))
    const pointX = ax + edgeX * clamped
    const pointZ = az + edgeZ * clamped

    const squared = (x - pointX) ** 2 + (z - pointZ) ** 2
    if (squared < nearestSquared) {
      nearestSquared = squared
      nearestX = pointX
      nearestZ = pointZ
    }

    if (az > z !== bz > z && x < ax + ((z - az) / edgeZ) * edgeX) inside = !inside
  }

  return { nearestX, nearestZ, distance: Math.sqrt(nearestSquared), inside }
}

/**
 * Where a wall is, and the direction pointing away from the building. `startX`,
 * `startZ` and `alongX`, `alongZ` give the wall's start and direction, and `offset`
 * is how far along it the nearest point is, so things can be kept within its ends.
 */
export type WallSpot = {
  x: number
  z: number
  normalX: number
  normalZ: number
  length: number
  startX: number
  startZ: number
  alongX: number
  alongZ: number
  offset: number
}

/** Finds the closest wall to a point, or null if none is within `reach`. */
export function findNearestWall(
  world: CollisionWorld,
  x: number,
  z: number,
  reach: number,
): WallSpot | null {
  let best: WallSpot | null = null
  let bestDistance = reach

  for (let cellX = toCell(x - reach); cellX <= toCell(x + reach); cellX++) {
    for (let cellZ = toCell(z - reach); cellZ <= toCell(z + reach); cellZ++) {
      for (const footprint of world.get(cellKey(cellX, cellZ)) ?? []) {
        const centreX = footprint.reduce((sum, point) => sum + point[0], 0) / footprint.length
        const centreZ = footprint.reduce((sum, point) => sum + point[1], 0) / footprint.length

        for (let i = 0, previous = footprint.length - 1; i < footprint.length; previous = i++) {
          const [ax, az] = footprint[previous]
          const [bx, bz] = footprint[i]
          const length = Math.hypot(bx - ax, bz - az)
          if (length === 0) continue

          const along = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (length * length)
          const clamped = Math.max(0, Math.min(1, along))
          const wallX = ax + (bx - ax) * clamped
          const wallZ = az + (bz - az) * clamped
          const distance = Math.hypot(x - wallX, z - wallZ)
          if (distance >= bestDistance) continue

          // Either side of a wall could be outside, so pick the one facing away from the middle.
          const sideX = (bz - az) / length
          const sideZ = -(bx - ax) / length
          const facesOut = (ax - centreX) * sideX + (az - centreZ) * sideZ > 0
          bestDistance = distance
          best = {
            x: wallX,
            z: wallZ,
            normalX: facesOut ? sideX : -sideX,
            normalZ: facesOut ? sideZ : -sideZ,
            length,
            startX: ax,
            startZ: az,
            alongX: (bx - ax) / length,
            alongZ: (bz - az) / length,
            offset: clamped * length,
          }
        }
      }
    }
  }

  return best
}

/** Things narrower than this, in metres, are "small" to a walker: posts, poles, parked two-wheelers (see `pushOutOfBuildings`). */
const SMALL_THING = 1.7

/**
 * Moves a circle out of any buildings it overlaps. Updates `point` in place.
 * `smallRadius`: the circle's size against small things, under `SMALL_THING` metres across (a parked
 * two-wheeler's post, a pole, a bollard): a person on foot turns their shoulders past those, where a
 * wall takes their full width. Left out, the one radius is used for everything.
 */
export function pushOutOfBuildings(
  world: CollisionWorld,
  point: { x: number; z: number },
  fullRadius: number,
  smallRadius = fullRadius,
) {
  for (let pass = 0; pass < PUSH_PASSES; pass++) {
    const nearby = world.get(cellKey(toCell(point.x), toCell(point.z)))
    if (!nearby) return

    let moved = false
    for (const footprint of nearby) {
      const radius = smallRadius !== fullRadius && measure(footprint).span < SMALL_THING ? smallRadius : fullRadius
      const box = (footprint as Boxed).box
      if (box && (point.x < box[0] - radius || point.x > box[1] + radius || point.z < box[2] - radius || point.z > box[3] + radius)) continue
      const { nearestX, nearestZ, distance, inside } = measureFootprint(footprint, point.x, point.z)
      if (!inside && distance >= radius) continue
      if (distance === 0) continue

      // Outside: move away from the wall. Inside: move through it and out.
      const direction = inside ? 1 : -1
      const push = inside ? distance + radius : radius - distance
      point.x += (((nearestX - point.x) / distance) * push * direction)
      point.z += (((nearestZ - point.z) / distance) * push * direction)
      moved = true
    }
    if (!moved) return
  }
}

/** True when a point is inside a building or within `radius` of one. */
export function isNearBuilding(world: CollisionWorld, x: number, z: number, radius: number): boolean {
  const nearby = world.get(cellKey(toCell(x), toCell(z)))
  if (!nearby) return false

  for (const footprint of nearby) {
    const box = (footprint as Boxed).box
    if (box && (x < box[0] - radius || x > box[1] + radius || z < box[2] - radius || z > box[3] + radius)) continue
    if (isNearFootprint(footprint, x, z, radius)) return true
  }
  return false
}

/**
 * Each footprint's size, worked out once. `thickness`: twice its area over the length of its
 * outline (a wall's thickness, a post's radius, a square building's half width). `span`: its
 * longest side to side, along the map's axes.
 */
type Measured = Footprint & { thickness?: number; span?: number }

function measure(footprint: Footprint): { thickness: number; span: number } {
  const measured = footprint as Measured
  if (measured.thickness === undefined || measured.span === undefined) {
    let area = 0
    let around = 0
    let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity]
    for (let i = 0, previous = footprint.length - 1; i < footprint.length; previous = i++) {
      const [ax, az] = footprint[previous]
      const [bx, bz] = footprint[i]
      area += ax * bz - bx * az
      around += Math.hypot(bx - ax, bz - az)
      minX = Math.min(minX, bx)
      maxX = Math.max(maxX, bx)
      minZ = Math.min(minZ, bz)
      maxZ = Math.max(maxZ, bz)
    }
    measured.thickness = around === 0 ? 0 : Math.abs(area) / around
    measured.span = Math.max(maxX - minX, maxZ - minZ)
  }
  return measured as { thickness: number; span: number }
}

/** A parked vehicle's footprint, as the camera's test tells it from a wall's: at least this thick, and shorter than this, in metres. */
const VEHICLE_SIZE = { thick: 0.9, long: 6 }

/**
 * As `isNearBuilding`, for a camera, which isn't stopped by everything a wheel is. Things under
 * `post` metres across (poles, tree trunks, bollards) never count: one crossing the view is
 * nothing. Things under `thickness` metres thick (compound walls, fences, parked vehicles) count
 * only with `low` set: a camera above them looks over them. Of those, parked vehicles count only
 * with `vehicles` set (as `low`, unless said): on foot they're seen through instead
 * (camera/seeThrough.ts).
 */
export function blocksView(world: CollisionWorld, x: number, z: number, radius: number, post: number, thickness: number, low: boolean, vehicles = low): boolean {
  const nearby = world.get(cellKey(toCell(x), toCell(z)))
  if (!nearby) return false

  for (const footprint of nearby) {
    const box = (footprint as Boxed).box
    if (box && (x < box[0] - radius || x > box[1] + radius || z < box[2] - radius || z > box[3] + radius)) continue
    const size = measure(footprint)
    if (size.span < post) continue
    // A parked vehicle: thicker than a wall, shorter than a row of them.
    const vehicle = size.thickness >= VEHICLE_SIZE.thick && size.thickness < thickness && size.span < VEHICLE_SIZE.long
    if (vehicle ? !vehicles : size.thickness < thickness && !low) continue
    if (isNearFootprint(footprint, x, z, radius)) return true
  }
  return false
}

/**
 * Whether a point is inside a footprint or within `radius` of its outline: the same answer as
 * `measureFootprint`, without making an object for every check, and stopping at the first wall
 * that's close enough. Loading runs this hundreds of thousands of times.
 */
function isNearFootprint(footprint: Footprint, x: number, z: number, radius: number): boolean {
  const limit = radius * radius
  let inside = false
  for (let i = 0, previous = footprint.length - 1; i < footprint.length; previous = i++) {
    const [ax, az] = footprint[previous]
    const [bx, bz] = footprint[i]
    const edgeX = bx - ax
    const edgeZ = bz - az
    const lengthSquared = edgeX * edgeX + edgeZ * edgeZ
    const along = lengthSquared === 0 ? 0 : ((x - ax) * edgeX + (z - az) * edgeZ) / lengthSquared
    const clamped = along < 0 ? 0 : along > 1 ? 1 : along
    const dx = x - (ax + edgeX * clamped)
    const dz = z - (az + edgeZ * clamped)
    if (dx * dx + dz * dz < limit) return true
    if (az > z !== bz > z && x < ax + ((z - az) / edgeZ) * edgeX) inside = !inside
  }
  return inside
}

/** True when a circle could slide in a straight line from one point to another. */
export function hasClearLine(
  world: CollisionWorld,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius: number,
): boolean {
  const length = Math.hypot(toX - fromX, toZ - fromZ)
  const steps = Math.max(1, Math.ceil(length))

  for (let step = 1; step <= steps; step++) {
    const along = step / steps
    if (isNearBuilding(world, fromX + (toX - fromX) * along, fromZ + (toZ - fromZ) * along, radius)) {
      return false
    }
  }
  return true
}

/**
 * Takes away the small solid thing a point is inside (a parked car's wall, a parked bike's post), from
 * every cell it's in: the vehicle has been driven off. Never a building: only a footprint whose box is
 * under `largest` metres either way. False if there's none there.
 */
export function removeSmallSolidAt(world: CollisionWorld, x: number, z: number, largest: number): boolean {
  const cell = world.get(cellKey(toCell(x), toCell(z)))
  if (!cell) return false
  for (const footprint of cell) {
    const box = (footprint as Boxed).box
    if (!box || box[1] - box[0] > largest || box[3] - box[2] > largest) continue
    if (x < box[0] || x > box[1] || z < box[2] || z > box[3]) continue
    if (!isNearFootprint(footprint, x, z, 0.02)) continue
    removeFootprint(world, footprint)
    return true
  }
  return false
}
