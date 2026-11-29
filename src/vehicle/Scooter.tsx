import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useGLTF } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { timedFrame } from '../dev/frameTimes'
import * as THREE from 'three'
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
  type Group,
} from 'three'
import { findColour, PAINTS } from '../game/garage'
import { useGameStore } from '../game/gameStore'
import { liveSky } from '../game/livePlayer'
import { getStreetReflection } from '../traffic/carModel'
import { splitDeliveryBox } from '../traffic/vehicleShapes'
import {
  getModel,
  paintModel,
  FLEET_MODELS_URL,
  TRIPO_MODELS_URL,
  TRAFFIC_MODELS_URL,
} from '../traffic/modelFiles'
import type { CollisionWorld } from '../world/collision'
import { water } from '../world/roadFeatures'
import type { Surface } from '../world/surface'
import { BRAND_DYE, createBoxLogoTexture } from './brandPrint'
import { Rider } from './Rider'
import { createRiderProbes, HIP, type Probe } from './riderShape'
import { tuning } from './tuning'
import { liveSeat } from './riderSeat'
import { createBuiltVehicle, disposeBuilt, isModelled, setFleetModels } from './vehicleBodies'
import { liveVehicle, VEHICLES } from './vehicleCatalog'
import { borrow } from '../game/borrow'
import { HOLD_INPUT, putBoxBack, scooterLevel, stepScooter, type ScooterState } from './ScooterController'
import { UP_ON_DECK } from '../world/transitPlacement'
import { useDriveInput } from './useDriveInput'
import { NitroFlame } from './NitroFlame'
import { useLaunch } from '../game/launch'
import { liveCrash, liveTime, stepSlowMotion } from '../game/slowMotion'

/** `useFrame`, timed under its step for `?debug=2` (dev/frameTimes.ts). */
const useFrame = timedFrame('rider and vehicle')

/** Longest a single frame may count for, so a paused tab can't cause a huge jump. */
const MAX_FRAME_TIME = 0.05

/** How far the front wheel visibly turns at full lock, in radians. */
const MAX_FRONT_WHEEL_ANGLE = 0.45

const BLOB_WIDTH = 0.65
const BLOB_LENGTH = 1.45
const BLOB_HEIGHT = 0.08
const BLOB_SIDES = 20
/** [distance out from the middle, darkness] for each ring of the shape. */
const BLOB_RINGS = [
  [0, 0.6],
  [0.55, 0.45],
  [1, 0],
]

/** A dark oval that fades out at its edge. The fade is stored on its corners. */
function createBlobGeometry(): BufferGeometry {
  const positions: number[] = []
  const colors: number[] = []

  const add = (ring: number, side: number) => {
    const [distance, darkness] = BLOB_RINGS[ring]
    const angle = (side / BLOB_SIDES) * Math.PI * 2
    positions.push(
      Math.cos(angle) * distance * BLOB_WIDTH,
      BLOB_HEIGHT,
      Math.sin(angle) * distance * BLOB_LENGTH,
    )
    colors.push(0, 0, 0, darkness)
  }

  for (let ring = 0; ring < BLOB_RINGS.length - 1; ring++) {
    for (let side = 0; side < BLOB_SIDES; side++) {
      add(ring, side)
      add(ring + 1, side)
      add(ring, side + 1)
      add(ring, side + 1)
      add(ring + 1, side)
      add(ring + 1, side + 1)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4))
  return geometry
}

/**
 * A soft dark shape on the road. The sun's shadow map is far too coarse for an
 * object this small, so the scooter fakes its own shadow instead of casting one.
 */
function BlobShadow() {
  const geometry = useMemo(() => createBlobGeometry(), [])

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial
        vertexColors
        transparent
        depthWrite={false}
        side={DoubleSide}
        polygonOffset
        polygonOffsetFactor={-6}
        polygonOffsetUnits={-6}
      />
    </mesh>
  )
}

/** The logo panels sit this far off the box, so the two never flicker, and cover this share of each face. */
const LOGO_LIFT = 0.004
const LOGO_COVER = 0.82

/**
 * The Deliver It logo on the back and both sides of the delivery box: three
 * see-through quads sharing one picture and one material, three small draws
 * for the one scooter there is.
 */
function BoxLogos({ bounds }: { bounds: THREE.Box3 }) {
  const texture = useMemo(() => createBoxLogoTexture(), [])
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.55, depthWrite: false }),
    [texture],
  )
  useEffect(
    () => () => {
      texture.dispose()
      material.dispose()
    },
    [texture, material],
  )
  if (bounds.isEmpty()) return null
  const centre = bounds.getCenter(new Vector3())
  const size = bounds.getSize(new Vector3())
  const height = size.y * LOGO_COVER
  return (
    <>
      {/* The back, facing behind the scooter. */}
      <mesh position={[centre.x, centre.y, bounds.min.z - LOGO_LIFT]} rotation={[0, Math.PI, 0]} material={material}>
        <planeGeometry args={[size.x * LOGO_COVER, height]} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[centre.x + side * (size.x / 2 + LOGO_LIFT), centre.y, centre.z]}
          rotation={[0, (side * Math.PI) / 2, 0]}
          material={material}
        >
          <planeGeometry args={[size.z * LOGO_COVER, height]} />
        </mesh>
      ))}
    </>
  )
}

type Materials = ReturnType<typeof createMaterials>

function createMaterials(reflection: THREE.Texture) {
  return {
    bike: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.32,
      metalness: 0.35,
      envMap: reflection,
    }),
    wheel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }),
    // The box's own shading is in its vertex colours (it's white in the model), and the colour dyes it.
    box: new THREE.MeshStandardMaterial({ vertexColors: true, color: BRAND_DYE, roughness: 0.6 }),
    headlight: new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#ffe9a8', emissiveIntensity: 0.7 }),
    tail: new THREE.MeshStandardMaterial({ color: '#a51d16', emissive: '#ff2a1a', emissiveIntensity: 0 }),
  }
}

/** Night lifts the brake light and headlight, and dims what the shiny parts reflect. */
function updateLights(materials: Materials, braking: boolean) {
  const { look } = liveSky
  materials.tail.emissiveIntensity = (braking ? 2.2 : 0.3) + look.night * 0.9
  materials.headlight.emissiveIntensity = 0.7 + look.night * 1.6
  materials.bike.envMapIntensity = look.ambientIntensity * 0.9
}


type WheelData = { wheelPositions: [number, number, number][] }

/** Shapes are sorted into slices this tall and this long, in metres, and each slice's widest points kept. */
const PROBE_SLICE_HEIGHT = 0.08
const PROBE_SLICE_LENGTH = 0.25
/** The tyre's cross-section is round, about this radius, in metres. */
const TYRE_CROWN = 0.05

/**
 * The scooter's outline, as points, for finding what touches the ground when it
 * leans or lies on its side. The body is cut into slices by height and
 * length, and only the furthest point out on each side of each slice is kept:
 * a couple of hundred points instead of thousands of corners, and the only
 * ones that can ever be lowest. Each tyre is a row of balls round its bottom
 * half, the size of its rounded tread.
 */
function createScooterProbes(
  shapes: THREE.BufferGeometry[],
  axles: [number, number, number][],
  wheelRadius: number,
): Probe[] {
  const widest = new Map<string, Probe>()
  for (const shape of shapes) {
    const position = shape.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i)
      const y = position.getY(i)
      const z = position.getZ(i)
      const key = `${Math.round(y / PROBE_SLICE_HEIGHT)},${Math.round(z / PROBE_SLICE_LENGTH)},${Math.sign(x)}`
      const kept = widest.get(key)
      if (!kept || Math.abs(x) > Math.abs(kept.point.x)) widest.set(key, { point: new Vector3(x, y, z), radius: 0 })
    }
  }
  const probes = [...widest.values()]
  for (const [x, y, z] of axles) {
    for (const angle of [-0.9, -0.45, 0, 0.45, 0.9]) {
      const out = wheelRadius - TYRE_CROWN
      probes.push({ point: new Vector3(x, y - out * Math.cos(angle), z + out * Math.sin(angle)), radius: TYRE_CROWN })
    }
  }
  return probes
}

/** The lowest any probe reaches, in the space `matrix` takes them to. Only the height is worked out. */
function lowestProbe(probes: Probe[], matrix: Matrix4): number {
  const m = matrix.elements
  let lowest = Infinity
  for (const { point, radius } of probes) {
    lowest = Math.min(lowest, m[1] * point.x + m[5] * point.y + m[9] * point.z + m[13] - radius)
  }
  return lowest
}

const seatHip = new Vector3()
const seatTurn = new Quaternion()
const thrownHip = new Vector3()
const thrownTurn = new Quaternion()
const roll = new Quaternion()
const rollAxis = new Vector3()
const unscaled = new Vector3(1, 1, 1)
const riderWorld = new Matrix4()
const hipOffset = new Matrix4()
const toParent = new Matrix4()
const riderInLean = new Matrix4()
const UP = new Vector3(0, 1, 0)

/**
 * Puts the rider where they are. On the scooter, that's simply the seat. Once
 * thrown, they have their own place and turn in the world, from
 * `stepThrownRider`. The rider is still inside the scooter's body group, so
 * their world pose is turned into one relative to that group. While they're
 * getting back on, the two poses blend by `rider.off`.
 *
 * Off the scooter, the body is lifted if any part of it would be in the
 * ground. The hips are where `stepThrownRider` says, but a helmet or an elbow
 * reaches further, and lying face down, the helmet would be in the road.
 */
function placeRider(root: Group, parent: Group, scooter: Group, state: ScooterState, probes: Probe[]) {
  const rider = state.rider
  if (rider.off === 0) {
    root.matrix.identity()
    root.matrixWorldNeedsUpdate = true
    return
  }

  scooter.updateMatrixWorld(true)
  seatHip.copy(HIP).applyMatrix4(parent.matrixWorld)
  parent.matrixWorld.decompose(thrownHip, seatTurn, unscaled)

  thrownHip.set(rider.x, rider.y, rider.z)
  rollAxis.set(rider.rollAxisX, 0, rider.rollAxisZ)
  roll.setFromAxisAngle(rollAxis, rider.roll)
  thrownTurn.setFromAxisAngle(UP, rider.heading).premultiply(roll)

  thrownHip.lerp(seatHip, 1 - rider.off)
  thrownTurn.slerp(seatTurn, 1 - rider.off)

  // The rider's own space has its origin at the scooter's middle, so the hips are moved to the origin first.
  hipOffset.makeTranslation(-HIP.x, -HIP.y, -HIP.z)
  riderWorld.compose(thrownHip, thrownTurn, unscaled.set(1, 1, 1)).multiply(hipOffset)
  const sunk = rider.ground - lowestProbe(probes, riderWorld)
  if (sunk > 0) riderWorld.elements[13] += sunk * rider.off
  toParent.copy(parent.matrixWorld).invert()
  root.matrix.multiplyMatrices(toParent, riderWorld)
  root.matrixWorldNeedsUpdate = true
}

/**
 * The bike's nesting matches how it moves. The outer group carries position and
 * direction, the lean group tilts everything, and the steering group turns only
 * the front end. Each part inherits the movement of the groups around it.
 */
export function Scooter({
  ref,
  scooterState,
  collisions,
  deckCollisions,
  surface,
}: {
  ref: RefObject<Group | null>
  scooterState: RefObject<ScooterState>
  collisions: CollisionWorld
  /** Up on a flyover, only its edges are solid. */
  deckCollisions?: (height: number) => CollisionWorld
  surface: Surface
}) {
  const input = useDriveInput()
  const gl = useThree((state) => state.gl)
  const reflection = getStreetReflection(gl)
  const materials = useMemo(() => createMaterials(reflection), [reflection])
  const { scene } = useGLTF(TRAFFIC_MODELS_URL)

  // The paint bought at the Garage. Changing it repaints a fresh copy of the model.
  const paintId = useGameStore((state) => state.paintId)
  // The vehicle in use (vehicleCatalog.ts): the scooter's own rig, or another body in its place.
  const spec = VEHICLES[useGameStore((state) => state.vehicleId)] ?? VEHICLES.scooter
  const paint = spec.paint ?? findColour(PAINTS, paintId).color
  // Every vehicle is built in pieces (vehicleBodies.ts): its wheels spin, the front ones steer, the
  // bars turn about the column, and a bicycle's cranks go round.
  // The rider's vehicles are models (models/fleet.glb): handed to the builder before anything is built.
  const { scene: fleetScene } = useGLTF(FLEET_MODELS_URL)
  const { scene: tripoScene } = useGLTF(TRIPO_MODELS_URL)
  const built = useMemo(() => {
    setFleetModels(fleetScene)
    setFleetModels(tripoScene)
    return createBuiltVehicle(spec.body, paint)
  }, [spec, paint, fleetScene, tripoScene])
  useEffect(() => () => disposeBuilt(built), [built])
  const builtWheels = useRef<(Group | null)[]>([])
  const steered = useRef<(Group | null)[]>([])
  const column = useRef<Group>(null)
  const crank = useRef<Group>(null)
  const dents = useRef<(THREE.Mesh | null)[]>([])
  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#31454f', transparent: true, opacity: 0.4, roughness: 0.06, metalness: 0.3, envMap: reflection, envMapIntensity: 1.2, depthWrite: false }), [reflection])
  useEffect(() => () => glass.dispose(), [glass])
  // Where dents show on a cab: the front corners, the nose, the sides, in the order they come.
  const dentSpots = useMemo((): [number, number, number][] => {
    const { width, length } = spec.size
    const w = width / 2
    const l = length / 2
    return [[w * 0.7, 0.62, l - 0.04], [-w * 0.75, 0.6, l - 0.04], [0.1, 0.7, l - 0.02], [w - 0.02, 0.7, l * 0.35], [-w + 0.02, 0.66, l * 0.2], [w * 0.5, 0.56, -l + 0.04]]
  }, [spec])
  // Only the rider's own scooter carries the Deliver It box (and has the nitro's flame).
  const ownScooter = spec.id === 'scooter'
  // The box is split off the model: it's Deliver It marigold plastic, with the logo on its back and sides.
  const { parts, boxBounds } = useMemo(() => {
    const painted = paintModel(getModel(scene, 'delivery'), paint)
    const { scooter, box, bounds } = splitDeliveryBox(painted)
    painted.dispose()
    // The model's box is off-white with its shading baked in. Brightened so its lightest part is pure
    // white, the material's colour comes through as the logo's marigold rather than a duller tan.
    const colors = box.getAttribute('color')
    let lightest = 0
    for (let i = 0; i < colors.count; i++) lightest = Math.max(lightest, colors.getX(i), colors.getY(i), colors.getZ(i))
    if (lightest > 0) for (let i = 0; i < colors.count; i++) colors.setXYZ(i, colors.getX(i) / lightest, colors.getY(i) / lightest, colors.getZ(i) / lightest)
    return { parts: { body: scooter, box, front: paintModel(getModel(scene, 'delivery-front'), paint) }, boxBounds: bounds }
  }, [scene, paint])
  const [frontAxle, rearAxle] = useMemo(() => {
    const { wheelPositions } = scene.getObjectByName('delivery')?.userData as WheelData
    return [...wheelPositions].sort((a, b) => b[2] - a[2])
  }, [scene])

  useEffect(
    () => () => {
      Object.values(materials).forEach((material) => material.dispose())
      Object.values(parts).forEach((geometry) => geometry.dispose())
    },
    [materials, parts],
  )

  // What touches the ground when it's on its side after a crash: this vehicle's own shape, so a bicycle
  // lies as a bicycle does and the Vega on its tank and bars.
  const scooterProbes = useMemo(() => {
    const front = built.wheels.find(({ steers }) => steers)?.at ?? frontAxle
    const rear = built.wheels.find(({ steers }) => !steers)?.at ?? rearAxle
    return createScooterProbes([built.body, ...(built.column ? [built.column.geometry] : [])], [front, rear], front[1])
  }, [built, frontAxle, rearAxle])
  const riderProbes = useMemo(() => createRiderProbes(), [])
  // Where the axles are, from the model, for tilting the scooter as its wheels ride over a kerb.
  const wheelbase = frontAxle[2] - rearAxle[2]
  const axleMiddle = (frontAxle[2] + rearAxle[2]) / 2

  const terrain = useRef<Group>(null)
  const lean = useRef<Group>(null)
  const body = useRef<Group>(null)
  const riderRoot = useRef<Group>(null)
  // On a vehicle off the street (game/borrow.ts), the traffic draws what the rider drives: their own
  // vehicle isn't drawn here under them, but standing where they left it.
  const ownOuter = useRef<Group>(null)
  const ownInner = useRef<Group>(null)
  const parked = useRef<Group>(null)
  const restLift = useRef(0)
  const rackBox = useRef<Group>(null)
  const looseBox = useRef<Group>(null)
  // Another vehicle (the Garage, GaadiGo, a recovery): a box knocked off the last one doesn't lie in the road beside this one.
  useEffect(() => putBoxBack(scooterState.current), [spec, scooterState])
  // The box's middle, in the scooter's own space: the loose box turns about it.
  const boxCentre = useMemo(() => (boxBounds.isEmpty() ? new Vector3() : boxBounds.getCenter(new Vector3())), [boxBounds])

  useFrame((_, delta) => {
    const state = scooterState.current
    updateLights(materials, input.current.backward && state.speed > 0.5)
    tuning.wetness = liveSky.rain
    const { started, phase } = useGameStore.getState()
    if (started) {
      const handingOver = phase === 'collecting' || phase === 'handingOver'
      // Held too while the loading screen is still up over the first moments of the ride (game/launch.ts).
      const controls = handingOver || useLaunch.getState().covered ? HOLD_INPUT : input.current
      const level = scooterLevel(state)
      const solid = deckCollisions && level > UP_ON_DECK ? deckCollisions(level) : collisions
      // A crash plays slowly for a moment (game/slowMotion.ts): the vehicle, the rider and the box all step by the slowed time.
      stepSlowMotion(delta)
      stepScooter(state, controls, solid, surface, Math.min(delta, MAX_FRAME_TIME) * liveTime.scale, water.level)
    }
    liveCrash.dark = state.recoverDark
    // The box: on its rack, or loose in the road after a crash, where the controller has thrown it.
    const bag = state.bag
    // Never from a vehicle off the street: the box is on the rider's own scooter, standing where they left it.
    const bagLoose = bag.loose && ownScooter && borrow.vehicle === null
    if (rackBox.current) rackBox.current.visible = !bagLoose
    if (looseBox.current) {
      looseBox.current.visible = bagLoose
      if (bagLoose) {
        looseBox.current.position.set(bag.x, bag.y, bag.z)
        looseBox.current.rotation.set(bag.tumble, bag.heading, bag.roll, 'YXZ')
      }
    }

    if (!ref.current || !terrain.current || !lean.current || !body.current || !riderRoot.current) return
    ref.current.position.set(state.x, 0, state.z)
    ref.current.rotation.y = state.heading

    // Sits on the ground under its wheels, nose up while the front is on a kerb and the back isn't.
    const front = state.frontWheel.height
    const rear = state.rearWheel.height
    terrain.current.position.set(0, (front + rear) / 2, axleMiddle)
    terrain.current.rotation.x = -Math.atan2(front - rear, wheelbase)

    // Braking dips the nose and the throttle lifts it, but only the body moves: the tyres stay on the road.
    body.current.rotation.x = state.pitch
    body.current.updateMatrix()

    // Leans about its middle, then lifts by however far the lowest point went into the ground. Riding,
    // that's the edge of a tyre's rounded tread. On its side after a crash, it's the side of the body,
    // and the rider too if they came down with it.
    lean.current.rotation.z = -state.lean * tuning.lean
    lean.current.position.y = 0
    lean.current.updateMatrix()
    let lowest = lowestProbe(scooterProbes, lean.current.matrix)
    if (state.rider.off === 0) {
      riderInLean.multiplyMatrices(lean.current.matrix, body.current.matrix)
      lowest = Math.min(lowest, lowestProbe(riderProbes, riderInLean))
    }
    lean.current.position.y = -lowest

    placeRider(riderRoot.current, body.current, ref.current, state, riderProbes)
    // The bars and the front wheel (or a car's two front wheels) turn with the steering; every wheel spins.
    const turned = state.steer * built.lock
    if (column.current) column.current.rotation.y = turned
    for (const wheel of steered.current) if (wheel) wheel.rotation.y = turned
    for (const wheel of builtWheels.current) if (wheel) wheel.rotation.x = state.wheelSpin
    // Pedalled round with the throttle, a turn of the cranks to about three of the wheels; still when coasting.
    if (crank.current) {
      if (input.current.forward && state.speed > 0.2) crank.current.rotation.x += (state.speed / 0.34 / 2.8) * Math.min(delta, 0.05)
      liveSeat.crank = crank.current.rotation.x
    }
    // Knocks it has taken show: a dent for each, up to all of them.
    dents.current.forEach((dent, index) => {
      if (dent) dent.visible = index < tuning.dents
    })
    // From the driver's seat the driver themself isn't drawn: the camera is where their head is.
    const borrowing = borrow.vehicle !== null
    // Inside a borrowed car, auto or bus, the driver isn't seen; on a borrowed two-wheeler they ride it.
    // Nor in a modelled cab of their own: it has a roof and doors, and they sit inside it.
    const inOwnCab = spec.size.cab && isModelled(spec.body) && !built.openCab && state.rider.off === 0
    riderRoot.current.visible = !(liveVehicle.cockpit && spec.cockpit !== null) && !(borrowing && state.rider.phase === 'on' && liveVehicle.spec.size.cab) && !inOwnCab
    if (ownOuter.current) ownOuter.current.visible = !borrowing
    if (ownInner.current) ownInner.current.visible = !borrowing
    if (!borrowing && Math.abs(state.lean) < 0.02 && state.crashLeft === 0) restLift.current = lean.current.position.y
    if (parked.current) {
      parked.current.visible = borrowing && borrow.own !== null
      if (borrow.own) {
        parked.current.position.set(borrow.own.x, restLift.current, borrow.own.z)
        parked.current.rotation.y = borrow.own.heading
      }
    }
  })

  return (
    <>
    {/* The rider's own vehicle, standing where they left it, while they drive one off the street. */}
    <group ref={parked} visible={false}>
      {built.wheels.map(({ geometry, at }, index) => (
        <mesh key={index} position={at} geometry={geometry} material={materials.bike} />
      ))}
      {built.crank && <mesh position={built.crank.at} geometry={built.crank.geometry} material={materials.bike} />}
      <mesh geometry={built.body} material={materials.bike} />
      {built.glass && <mesh geometry={built.glass} material={glass} renderOrder={2} />}
      {built.column && <mesh geometry={built.column.geometry} material={materials.bike} />}
      {built.logoBox && <BoxLogos bounds={new THREE.Box3(new Vector3(...built.logoBox.min), new Vector3(...built.logoBox.max))} />}
      {ownScooter && (
        <>
          <mesh geometry={parts.box} material={materials.box} />
          <BoxLogos bounds={boxBounds} />
        </>
      )}
    </group>
    {/* The delivery box knocked off its rack by a crash, tumbling in the road until the rider is back up. */}
    {ownScooter && (
      <group ref={looseBox} name="loose-delivery-box" visible={false}>
        <group position={[-boxCentre.x, -boxCentre.y, -boxCentre.z]}>
          <mesh geometry={parts.box} material={materials.box} />
          <BoxLogos bounds={boxBounds} />
        </group>
      </group>
    )}
    <group ref={ref}>
      {/* Tilts with the ground under the wheels, about the point between the axles. */}
      <group ref={terrain}>
        <group position={[0, 0, -axleMiddle]}>
          <BlobShadow />
          <group ref={lean}>
            <group ref={ownOuter}>
            {built.wheels.map(({ geometry, at, steers }, index) =>
              steers && built.column ? null : (
                // A wheel on its axle: one that steers (a car's) turns about its own middle first.
                <group key={index} position={at} ref={(group) => { steered.current[index] = steers ? group : null }}>
                  <group ref={(group) => { builtWheels.current[index] = group }}>
                    <mesh geometry={geometry} material={materials.bike} />
                  </group>
                </group>
              ),
            )}
            {built.crank && (
              <group ref={crank} position={built.crank.at}>
                <mesh geometry={built.crank.geometry} material={materials.bike} />
              </group>
            )}
            </group>

            {/* Everything the suspension carries, which pitches under braking and power. */}
            <group ref={body}>
              <group ref={ownInner}>
              <mesh geometry={built.body} material={materials.bike} />
              {built.glass && <mesh geometry={built.glass} material={glass} renderOrder={2} />}
              {/* Its lamps, where the model has them: they glow, the tail lamp brighter under braking (updateLights). */}
              {built.lamps?.tail && <mesh geometry={built.lamps.tail} material={materials.tail} />}
              {built.lamps?.head && !built.lamps.headTurns && <mesh geometry={built.lamps.head} material={materials.headlight} />}
              {spec.size.cab &&
                dentSpots.map((at, index) => (
                  // A dent: a dark, crumpled scuff on the panel.
                  <mesh key={index} ref={(mesh) => { dents.current[index] = mesh }} position={at} rotation={[index * 0.7, index * 1.3, index * 0.4]} scale={[1, 0.7, 0.35]} visible={false}>
                    <icosahedronGeometry args={[0.16, 0]} />
                    <meshStandardMaterial color="#2a2a2c" roughness={0.9} flatShading />
                  </mesh>
                ))}
              {/* What turns with the bars, about the column: the fork, the bars, and the front wheel on it. */}
              {built.column && (
                <group ref={column} position={[built.column.pivot[0], 0, built.column.pivot[1]]}>
                  <group position={[-built.column.pivot[0], 0, -built.column.pivot[1]]}>
                    <mesh geometry={built.column.geometry} material={materials.bike} />
                    {built.lamps?.head && built.lamps.headTurns && <mesh geometry={built.lamps.head} material={materials.headlight} />}
                    {built.wheels.map(({ geometry, at, steers }, index) =>
                      steers ? (
                        <group key={index} position={at} ref={(group) => { builtWheels.current[index] = group }}>
                          <mesh geometry={geometry} material={materials.bike} />
                        </group>
                      ) : null,
                    )}
                  </group>
                </group>
              )}
              {built.logoBox && <BoxLogos bounds={new THREE.Box3(new Vector3(...built.logoBox.min), new Vector3(...built.logoBox.max))} />}
              {ownScooter && (
                <>
                  <group ref={rackBox}>
                    <mesh geometry={parts.box} material={materials.box} />
                    <BoxLogos bounds={boxBounds} />
                  </group>
                  <NitroFlame scooter={scooterState} />
                </>
              )}
              </group>
              <group ref={riderRoot} matrixAutoUpdate={false}>
                <Rider
                  scooter={scooterState}
                  steerAngle={MAX_FRONT_WHEEL_ANGLE}
                  reflection={reflection}
                  probes={riderProbes}
                />
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
    </>
  )
}
