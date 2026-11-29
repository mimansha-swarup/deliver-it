import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { DoubleSide, type Group, type Mesh } from 'three'
import { borrow } from '../game/borrow'

/** The brand's yellow (ART_DIRECTION.md), as the order's markers are their stop's colour. */
const COLOR = '#f6b32b'
/** The pointer hangs this far over the vehicle's roof, in metres, and bobs this much. */
const ABOVE = 1.1
const BOB = 0.18

/**
 * The vehicle the rider has waved down ("Use any vehicle", game/borrow.ts), marked until they get in
 * or give up on it: a pointer over its roof, seen through whatever is in front, and a ring on the
 * road round it, so it's clear which one is pulling up for them and where it stopped.
 */
export function HailMarker() {
  const group = useRef<Group>(null)
  const pointer = useRef<Mesh>(null)
  const ring = useRef<Mesh>(null)

  useFrame(({ clock }) => {
    const wanted = borrow.wanted
    const shown = wanted !== null && wanted.lane !== -1
    if (group.current) group.current.visible = shown
    if (!shown || !group.current || !wanted) return
    group.current.position.set(wanted.x, wanted.lift ?? 0, wanted.z)
    if (pointer.current) {
      // Over its roof: the top of its crash box.
      pointer.current.position.y = wanted.crash.centre + wanted.crash.halfSize[1] + ABOVE + Math.sin(clock.elapsedTime * 3) * BOB
      pointer.current.rotation.y = clock.elapsedTime * 1.5
    }
    if (ring.current) ring.current.scale.setScalar(wanted.halfLength + 0.6)
  })

  return (
    <group ref={group} visible={false} name="hail-marker">
      <mesh ref={ring} position={[0, 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.9, 1, 40]} />
        <meshBasicMaterial color={COLOR} transparent opacity={0.85} side={DoubleSide} depthWrite={false} fog={false} />
      </mesh>
      {/* Drawn last, through whatever stands in front: other traffic, a pillar. */}
      <mesh ref={pointer} rotation={[Math.PI, 0, 0]} renderOrder={11}>
        <coneGeometry args={[0.34, 0.8, 4]} />
        <meshBasicMaterial color={COLOR} transparent depthTest={false} depthWrite={false} fog={false} />
      </mesh>
    </group>
  )
}
