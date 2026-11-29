import { useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import type { Group } from 'three'
import { UPKEEP, useUpkeep } from '../game/upkeep'
import { getModel, TRAFFIC_MODELS_URL } from '../traffic/modelFiles'
import { STRIDE_PER_METRE } from '../traffic/gait'
import { createPerson } from '../traffic/person'
import { People } from '../traffic/Traffic'
import { isNearBuilding, type CollisionWorld } from '../world/collision'
import { ROAD_HEIGHT } from '../world/surface'
import type { ScooterState } from './ScooterController'
import { tuning } from './tuning'

/** Half a two-wheeler's width, in metres (the handling's radius for one is its turning room, not its width). */
const SCOOTER_HALF_WIDTH = 0.35

/*
 * The roadside mechanic, seen (game/upkeep.ts calls him; ui/BreakdownCard.tsx is the card): called to
 * a breakdown, he walks up the road to the vehicle with his toolbox in `UPKEEP.mechanic.arrive`
 * seconds, sets it down at its side and works at the engine, one arm busy, until it runs again; then
 * picks up the box and walks off, and is gone a little way down the road. Before, the mechanic was
 * only a message, and the vehicle mended itself where it stood.
 */

/** How far down the road he comes from, behind the vehicle, how far out from its side he works, and how far he walks off, in metres. */
const COMES = { from: 8, beside: 0.45, leaves: 12 }
/** His overalls (the clothes' colour), and the box. */
const OVERALLS = ['#2f4a73']
const TOOLBOX = '#b3261e'

/** The one mechanic (there's only ever one breakdown at a time), and the list People draws him from. */
const person = createPerson(0, 0, 0, 0, 0.72)
person.hidden = true
const items = [person]

type Visit = { phase: 'coming' | 'working' | 'going' | 'gone'; spotX: number; spotZ: number; faceX: number; faceZ: number; awayX: number; awayZ: number; speed: number }

export function RoadsideMechanic({ scooter, collisions }: { scooter: RefObject<ScooterState>; collisions: CollisionWorld }) {
  const { scene } = useGLTF(TRAFFIC_MODELS_URL)
  const body = getModel(scene, 'man')
  const box = useRef<Group>(null)
  const visit = useRef<Visit | null>(null)

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1)
    const broken = useUpkeep.getState().broken
    const state = scooter.current
    let current = visit.current
    // Called: he sets off from down the road behind it, towards whichever side of it is clear.
    if (broken?.mending && (!current || current.phase === 'gone')) {
      const forwardX = Math.sin(state.heading)
      const forwardZ = Math.cos(state.heading)
      let spot: [number, number] | null = null
      // Just out from its side: a scooter's or a car's (its half width, as the handling has it: tuning.ts).
      const out = (tuning.cab ? tuning.radius : SCOOTER_HALF_WIDTH) + COMES.beside
      for (const side of [1, -1]) {
        const x = state.x + forwardZ * side * out
        const z = state.z - forwardX * side * out
        if (!spot && !isNearBuilding(collisions, x, z, 0.3)) spot = [x, z]
      }
      spot ??= [state.x - forwardX * 1.4, state.z - forwardZ * 1.4]
      const fromX = spot[0] - forwardX * COMES.from
      const fromZ = spot[1] - forwardZ * COMES.from
      person.x = fromX
      person.z = fromZ
      person.heading = Math.atan2(spot[0] - fromX, spot[1] - fromZ)
      person.hidden = false
      current = visit.current = { phase: 'coming', spotX: spot[0], spotZ: spot[1], faceX: state.x, faceZ: state.z, awayX: spot[0] + forwardX * COMES.leaves, awayZ: spot[1] + forwardZ * COMES.leaves, speed: COMES.from / UPKEEP.mechanic.arrive }
    }
    if (!current || current.phase === 'gone') {
      if (box.current) box.current.visible = false
      return
    }
    // It runs again: he picks up his box and goes.
    if (current.phase !== 'going' && !broken?.mending) current.phase = 'going'

    const walkTo = (x: number, z: number) => {
      const toX = x - person.x
      const toZ = z - person.z
      const left = Math.hypot(toX, toZ)
      const move = Math.min(left, current.speed * step)
      if (left > 0.01) {
        person.x += (toX / left) * move
        person.z += (toZ / left) * move
        person.heading = Math.atan2(toX, toZ)
      }
      person.walking = 1
      person.stride += move * STRIDE_PER_METRE
      return left - move < 0.02
    }
    if (current.phase === 'coming' && walkTo(current.spotX, current.spotZ)) current.phase = 'working'
    if (current.phase === 'working') {
      // At the engine: facing it, standing, one arm busy with a spanner.
      person.walking = 0
      person.heading = Math.atan2(current.faceX - person.x, current.faceZ - person.z)
      person.wave = 0.6 + 0.4 * Math.sin(performance.now() / 260)
    } else person.wave = 0
    if (current.phase === 'going' && walkTo(current.awayX, current.awayZ)) {
      current.phase = 'gone'
      person.hidden = true
    }
    // The toolbox: in his hand on the way, on the road beside him while he works.
    if (box.current) {
      const working = current.phase === 'working'
      const sideX = Math.cos(person.heading)
      const sideZ = -Math.sin(person.heading)
      box.current.visible = true
      box.current.position.set(person.x + sideX * (working ? 0.55 : 0.32), ROAD_HEIGHT + (working ? 0.12 : 0.42), person.z + sideZ * (working ? 0.55 : 0.32))
      box.current.rotation.y = person.heading
    }
  })

  return (
    <>
      <People items={items} body={body} palette={OVERALLS} ground={ROAD_HEIGHT} />
      <group ref={box} visible={false}>
        <mesh castShadow>
          <boxGeometry args={[0.42, 0.22, 0.2]} />
          <meshStandardMaterial color={TOOLBOX} roughness={0.55} metalness={0.2} />
        </mesh>
        <mesh position={[0, 0.14, 0]}>
          <boxGeometry args={[0.2, 0.04, 0.03]} />
          <meshStandardMaterial color="#26282c" roughness={0.6} />
        </mesh>
      </group>
    </>
  )
}
