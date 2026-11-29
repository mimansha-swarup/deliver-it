import * as THREE from 'three'
import { colored, merge } from './simpleShapes'

/*
 * The street dogs: Bengaluru's own, the lean, short-coated pariah dog. Deep chest and tucked belly,
 * a long neck, a narrow head with pricked ears, a tail curled up over the back, long thin legs. Made
 * from smooth rounded parts (it was boxes) in the art direction's grounded stylised way. White, so the
 * coat comes from each copy's tint; the muzzle, nose and eyes are darker under any coat.
 *
 * The standing dog's legs carry `aLeg`: which pair of the trot each is in (+1 front left and hind
 * right, -1 the other two, 0 not a leg) and the hip or shoulder it swings from (height and place
 * along), for StrayDogs.tsx's walk. The sleeping dog's are all 0.
 */

/** A part, coloured, with no leg (or the leg given). */
function part(geometry: THREE.BufferGeometry, color: string, leg: [number, number, number] = [0, 0, 0]): THREE.BufferGeometry {
  const flat = colored(geometry.index ? geometry.toNonIndexed() : geometry, color)
  flat.deleteAttribute('uv')
  const count = flat.getAttribute('position').count
  const legs = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) legs.set(leg, i * 3)
  flat.setAttribute('aLeg', new THREE.BufferAttribute(legs, 3))
  return flat
}

/** An egg shape: a sphere stretched to these half sizes, turned about x by `pitch`, at a place. */
function ellipsoid([rx, ry, rz]: [number, number, number], [x, y, z]: [number, number, number], color: string, pitch = 0, leg?: [number, number, number]) {
  const geometry = new THREE.SphereGeometry(1, 12, 8).scale(rx, ry, rz).rotateX(pitch).translate(x, y, z)
  return part(geometry, color, leg)
}

/** A rounded rod of this radius between two points. */
function limb(radius: number, from: [number, number, number], to: [number, number, number], color: string, leg?: [number, number, number]) {
  const a = new THREE.Vector3(...from)
  const b = new THREE.Vector3(...to)
  const geometry = new THREE.CapsuleGeometry(radius, Math.max(0.001, a.distanceTo(b)), 3, 7)
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()))
  geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
  return part(geometry, color, leg)
}

/** A pricked ear: a narrow four-sided cone, leaning out a little. */
function ear(side: number, at: [number, number, number], color: string) {
  const geometry = new THREE.ConeGeometry(0.032, 0.085, 4).rotateY(Math.PI / 4).rotateZ(-side * 0.25).translate(...at)
  return part(geometry, color)
}

const COAT = '#ffffff'
const MUZZLE = '#9a9088'
const NOSE = '#1c1a19'
const EYE = '#191715'

/** The tail, curled up over the back as a pariah dog's is: part of a ring standing along the body. */
function curledTail(at: [number, number, number], color: string, flat = false) {
  const geometry = new THREE.TorusGeometry(0.075, 0.02, 5, 10, Math.PI * 1.35)
  geometry.rotateY(Math.PI / 2)
  geometry.rotateX(-0.5)
  if (flat) geometry.rotateZ(Math.PI / 2)
  geometry.translate(...at)
  return part(geometry, color)
}

/** A street dog standing, nose along +z, about half a metre at the shoulder. */
export function createDog(): THREE.BufferGeometry {
  // Which way each leg swings in the trot, and from where: shoulders and hips 0.44 m up.
  const front = 0.19
  const hind = -0.2
  const swing = (pair: number, z: number): [number, number, number] => [pair, 0.44, z]
  const leg = (side: number, z: number, pair: number, thigh: boolean) => [
    ...(thigh ? [ellipsoid([0.05, 0.1, 0.075], [side * 0.07, 0.4, z], COAT, 0.25, swing(pair, z))] : []),
    limb(0.024, [side * 0.07, 0.42, z], [side * 0.07, 0.05, z + (thigh ? -0.03 : 0.01)], COAT, swing(pair, z)),
    ellipsoid([0.03, 0.02, 0.042], [side * 0.07, 0.02, z + 0.02], COAT, 0, swing(pair, z)),
  ]
  return merge([
    // The deep chest, the tucked belly and the haunches.
    ellipsoid([0.12, 0.15, 0.17], [0, 0.47, 0.13], COAT, 0.15),
    ellipsoid([0.1, 0.1, 0.2], [0, 0.5, -0.05], COAT),
    ellipsoid([0.11, 0.12, 0.13], [0, 0.48, -0.19], COAT),
    // The neck, up and forward, and the head on it.
    ellipsoid([0.065, 0.12, 0.07], [0, 0.62, 0.27], COAT, -0.6),
    ellipsoid([0.075, 0.075, 0.09], [0, 0.72, 0.35], COAT),
    ellipsoid([0.04, 0.04, 0.075], [0, 0.695, 0.45], MUZZLE),
    ellipsoid([0.018, 0.016, 0.014], [0, 0.71, 0.52], NOSE),
    ellipsoid([0.012, 0.012, 0.008], [0.04, 0.745, 0.42], EYE),
    ellipsoid([0.012, 0.012, 0.008], [-0.04, 0.745, 0.42], EYE),
    ear(1, [0.04, 0.8, 0.33], COAT),
    ear(-1, [-0.04, 0.8, 0.33], COAT),
    curledTail([0, 0.62, -0.31], COAT),
    // Front left and hind right step together, then the other two.
    ...leg(1, front, 1, false),
    ...leg(-1, front, -1, false),
    ...leg(1, hind, -1, true),
    ...leg(-1, hind, 1, true),
  ])
}

/** A street dog asleep on the footpath: curled on its side, head on its front paws, tail round. Nose along +z. */
export function createSleepingDog(): THREE.BufferGeometry {
  return merge([
    // Lying curled: the body low and a little bent, the haunch up.
    ellipsoid([0.17, 0.11, 0.27], [0, 0.11, 0], COAT, 0, undefined),
    ellipsoid([0.13, 0.12, 0.13], [0.03, 0.13, -0.2], COAT),
    // The head resting low on the front paws but lifted clear of the body on its neck, so it reads as
    // a dog and not a sack: turned in a little, muzzle darker, ears up.
    ellipsoid([0.075, 0.08, 0.07], [0.04, 0.14, 0.23], COAT, -0.5),
    ellipsoid([0.07, 0.068, 0.085], [0.05, 0.15, 0.32], COAT),
    ellipsoid([0.038, 0.036, 0.07], [0.065, 0.13, 0.41], MUZZLE),
    ellipsoid([0.016, 0.014, 0.012], [0.075, 0.14, 0.475], NOSE),
    ellipsoid([0.011, 0.008, 0.006], [0.1, 0.17, 0.385], EYE),
    ellipsoid([0.011, 0.008, 0.006], [0.025, 0.17, 0.39], EYE),
    ear(1, [0.09, 0.22, 0.3], COAT),
    ear(-1, [0.01, 0.22, 0.3], COAT),
    limb(0.022, [-0.04, 0.03, 0.15], [-0.03, 0.03, 0.42], COAT),
    limb(0.022, [0.08, 0.03, 0.15], [0.12, 0.03, 0.4], COAT),
    limb(0.026, [-0.1, 0.05, -0.2], [-0.06, 0.04, 0.05], COAT),
    curledTail([-0.12, 0.06, -0.22], COAT, true),
  ])
}
