import { useRef } from 'react'
import type { Mesh } from 'three'
import { timedFrame } from '../dev/frameTimes'
import { borrow } from '../game/borrow'

/** `useFrame`, timed under its step for `?debug=2` (dev/frameTimes.ts). */
const useFrame = timedFrame('missions and markers')

/** The pointer hangs this far over the vehicle's roof, in metres, and bobs by this much. */
const POINTER = { over: 1.1, bob: 0.22, colour: '#f6b32b' }
/** Roughly how tall each kind of vehicle stands, in metres: the pointer clears it. */
const ROOF = { bike: 1.5, cycle: 1.5, auto: 1.9, sedan: 1.5, hatchback: 1.6, suv: 1.9, mpv: 1.9, tempo: 2.3, bus: 3.3 }

/**
 * A pointer over the vehicle the rider has waved down (game/borrow.ts), from the wave until they're
 * in it or it's given up on: which one is theirs, among the traffic. One small unlit mesh, like the
 * pointer over home (missions/MissionMarker.tsx), and only while a wave is on, so it costs the same
 * on every quality.
 */
export function HailMarker() {
  const pointer = useRef<Mesh>(null)
  useFrame(({ clock }) => {
    if (!pointer.current) return
    const wanted = borrow.wanted
    pointer.current.visible = wanted !== null && wanted.lane !== -1
    if (!wanted) return
    pointer.current.position.set(wanted.x, wanted.lift + ROOF[wanted.kind] + POINTER.over + Math.sin(clock.elapsedTime * 3) * POINTER.bob, wanted.z)
    pointer.current.rotation.y = clock.elapsedTime * 1.5
  })
  return (
    <mesh ref={pointer} name="hail-marker" rotation={[Math.PI, 0, 0]} visible={false}>
      <coneGeometry args={[0.42, 0.95, 4]} />
      <meshBasicMaterial color={POINTER.colour} fog={false} />
    </mesh>
  )
}
