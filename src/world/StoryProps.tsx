import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { PropInstances } from './RoadsideProps'
import { box, colored, merge } from './simpleShapes'
import { createSleepingDog } from './dogShape'
import { useGLTF } from '@react-three/drei'
import { getModel, PEOPLE_MODELS_URL } from '../traffic/modelFiles'
import type { StoryKind, StoryProps as Story } from './storyPlacement'

/*
 * Draws the story props (storyPlacement.ts): each kind one instanced shape (the cow from a model, the
 * sleeping dog from rounded parts, the rest from a few boxes),
 * coloured in its vertices, some tinted per copy (a dog's coat, a chair's plastic). Small things
 * are drawn only close to the rider, on every quality: they cost little, and at riding speed
 * they only read close up anyway. Only the cow and the transformer cast shadows: the rest are too
 * small for theirs to read, and each would be another draw in the shadow map.
 */

const tube = (radius: number, length: number, position: [number, number, number], rotation: [number, number, number], color: string) => {
  const geometry = new THREE.CylinderGeometry(radius, radius, length, 6).toNonIndexed()
  geometry.rotateX(rotation[0])
  geometry.rotateZ(rotation[2])
  geometry.translate(...position)
  return colored(geometry, color)
}

const ring = (radius: number, thickness: number, position: [number, number, number], color: string, upright = true) => {
  const geometry = new THREE.TorusGeometry(radius, thickness, 4, 14).toNonIndexed()
  if (!upright) geometry.rotateX(Math.PI / 2)
  geometry.translate(...position)
  return colored(geometry, color)
}

/**
 * A cow from the bull model the city events use (models/people.glb, "Bull" by stealth86: a humped
 * zebu), repainted as Bengaluru's street cows are, pale (the bull is black and white): the hide
 * drawn white keeping a little of the model's own shading, the horns and hooves dark and the muzzle
 * grey, told apart by where they are on it (`COW_PARTS`); the copy's tint makes it white, cream,
 * grey or fawn. It was a few boxes.
 */
function createCow(bull: THREE.BufferGeometry): THREE.BufferGeometry {
  const cow = bull.index ? bull.toNonIndexed() : bull.clone()
  for (const name of Object.keys(cow.attributes)) if (!['position', 'normal', 'color'].includes(name)) cow.deleteAttribute(name)
  const position = cow.getAttribute('position')
  const count = position.count
  const original = cow.getAttribute('color') as THREE.BufferAttribute | undefined
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const y = position.getY(i)
    const z = position.getZ(i)
    const light = original ? 0.3 * original.getX(i) + 0.59 * original.getY(i) + 0.11 * original.getZ(i) : 0.5
    let shade: [number, number, number]
    if (y < COW_PARTS.hoof) shade = [0.16, 0.14, 0.13]
    else if (y > COW_PARTS.hornAbove && z > COW_PARTS.hornAhead) shade = [0.22, 0.2, 0.18]
    else if (z > COW_PARTS.muzzleAhead && y < COW_PARTS.muzzleBelow) shade = [0.45, 0.42, 0.4]
    else {
      // The hide: white, a little darker where the model was (its folds and shadowed parts).
      const kept = 0.82 + 0.18 * Math.min(1, light / 0.5)
      shade = [kept, kept * 0.97, kept * 0.93]
    }
    colors.set(shade, i * 3)
  }
  cow.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return cow
}
/** Where on the bull model (1.55 m tall, 1.94 m long, nose along +z) its parts are, in metres: hooves below, horns above and ahead, the muzzle ahead and below. */
const COW_PARTS = { hoof: 0.07, hornAbove: 1.38, hornAhead: 0.55, muzzleAhead: 0.86, muzzleBelow: 1.2 }

/** Two plastic chairs stacked, white, tinted by copy. */
function createChairs() {
  const plastic = '#ffffff'
  const chair = (y: number) => [
    box([0.46, 0.05, 0.44], [0, y + 0.44, 0], plastic),
    box([0.46, 0.42, 0.05], [0, y + 0.68, -0.21], plastic),
    ...[[-0.2, 0.19], [0.2, 0.19], [-0.2, -0.19], [0.2, -0.19]].map(([x, z]) => box([0.04, 0.44, 0.04], [x, y + 0.22, z], plastic)),
  ]
  return merge([...chair(0), ...chair(0.1)])
}

/**
 * Pots outside a shop: a big terracotta pot, a weathered cement one and a small one, with their
 * soil. The plants in them are leafy bushes, drawn with the hedges in the tree style
 * (`potPlants` and `POT_SPOTS` in storyPlacement.ts, RoadsideProps.tsx), so they're not faceted shapes.
 */
function createPots() {
  const terracotta = '#9c5232'
  const cement = '#8e8a82'
  const soil = '#4a3324'
  return merge([
    tube(0.21, 0.42, [0, 0.21, 0], [0, 0, 0], terracotta),
    tube(0.23, 0.05, [0, 0.42, 0], [0, 0, 0], '#8a4a2d'),
    tube(0.19, 0.02, [0, 0.43, 0], [0, 0, 0], soil),
    tube(0.17, 0.32, [0.48, 0.16, 0.12], [0, 0, 0], cement),
    tube(0.15, 0.02, [0.48, 0.32, 0.12], [0, 0, 0], soil),
    tube(0.11, 0.22, [0.22, 0.11, 0.38], [0, 0, 0], terracotta),
    tube(0.09, 0.02, [0.22, 0.22, 0.38], [0, 0, 0], soil),
  ])
}

/** A garbage pile: a low dark mound with bags on it. */
function createGarbage() {
  const mound = new THREE.IcosahedronGeometry(0.75, 0).toNonIndexed()
  mound.scale(1, 0.38, 0.85)
  mound.translate(0, 0.1, 0)
  return merge([
    colored(mound, '#4a3f33'),
    box([0.34, 0.3, 0.3], [0.25, 0.36, 0.1], '#e8e4da'),
    box([0.3, 0.26, 0.28], [-0.3, 0.3, -0.12], '#2f5fa8'),
    box([0.32, 0.28, 0.3], [0, 0.42, -0.3], '#1c1c1e'),
    box([0.2, 0.16, 0.2], [-0.05, 0.5, 0.3], '#c23b2b'),
  ])
}

/** A cycle, lengthways along x, black with a dull red frame. */
function createCycle() {
  const tyre = '#1d1d1f'
  const frame = '#7a2620'
  return merge([
    ring(0.33, 0.025, [-0.52, 0.34, 0], tyre),
    ring(0.33, 0.025, [0.52, 0.34, 0], tyre),
    tube(0.02, 0.62, [0, 0.52, 0], [0, 0, Math.PI / 2], frame),
    tube(0.02, 0.6, [-0.2, 0.46, 0], [0, 0, 0.9], frame),
    tube(0.02, 0.5, [0.32, 0.5, 0], [0, 0, -0.5], frame),
    box([0.22, 0.05, 0.1], [-0.22, 0.86, 0], '#111111'),
    box([0.05, 0.05, 0.5], [0.45, 0.92, 0], '#2a2a2a'),
  ])
}

/** The morning's newspapers, rolled, by the gate. */
function createNewspapers() {
  return merge([tube(0.045, 0.32, [0, 0.05, 0], [Math.PI / 2, 0, 0], '#e3dfd2'), tube(0.04, 0.3, [0.1, 0.045, 0.03], [Math.PI / 2, 0, 0.4], '#d6d0bf')])
}

/** A transformer on a platform between two concrete poles, with its fins and bushings. */
function createTransformer() {
  const concrete = '#9d988f'
  return merge([
    box([0.2, 6, 0.2], [-0.7, 3, 0], concrete),
    box([0.2, 6, 0.2], [0.7, 3, 0], concrete),
    box([1.8, 0.1, 0.9], [0, 3.1, 0], '#5d5d5d'),
    box([0.9, 1.1, 0.7], [0, 3.7, 0], '#7e8a86'),
    box([1.05, 0.9, 0.06], [0, 3.65, 0.38], '#6c7774'),
    box([1.05, 0.9, 0.06], [0, 3.65, -0.38], '#6c7774'),
    ...[-0.3, 0, 0.3].map((x) => tube(0.05, 0.3, [x, 4.4, 0], [0, 0, 0], '#c9c2b0')),
    box([1.2, 0.5, 0.25], [0, 1.6, 0.18], '#c9b98f'),
  ])
}

/** A coil of spare cable hung on a lamp post. */
function createCable() {
  return merge([ring(0.32, 0.035, [0.16, 3.3, 0], '#151515'), ring(0.28, 0.03, [0.15, 3.25, 0.03], '#1b1b1b')])
}

const BUILDERS: Record<Exclude<StoryKind, 'cow'>, () => THREE.BufferGeometry> = {
  dog: createSleepingDog,
  chairs: createChairs,
  pots: createPots,
  garbage: createGarbage,
  cycle: createCycle,
  newspapers: createNewspapers,
  transformer: createTransformer,
  cable: createCable,
}

/** How far each is drawn, in metres. */
const REACH: Record<StoryKind, number> = { dog: 110, cow: 160, chairs: 70, pots: 70, garbage: 110, cycle: 70, newspapers: 35, transformer: 220, cable: 120 }

/** Coats and plastics, tinted per copy. */
const TINTS: Partial<Record<StoryKind, THREE.Color[]>> = {
  dog: ['#b08550', '#c79a62', '#2b2622', '#d8cfc0', '#8a5a2b', '#9c7a52'].map((hex) => new THREE.Color(hex)),
  cow: ['#f2eee6', '#e2dccf', '#c9c3b8', '#d9c4a4'].map((hex) => new THREE.Color(hex)),
  chairs: ['#c8302c', '#2d5fa8', '#e8e6df', '#3d8a45', '#e2a12a'].map((hex) => new THREE.Color(hex)),
}

export function StoryProps({ story }: { story: Story }) {
  const { scene: people } = useGLTF(PEOPLE_MODELS_URL)
  const shapes = useMemo(
    () => ({ ...Object.fromEntries(Object.entries(BUILDERS).map(([kind, build]) => [kind, build()])), cow: createCow(getModel(people, 'bull')) }) as Record<StoryKind, THREE.BufferGeometry>,
    [people],
  )
  useEffect(() => () => Object.values(shapes).forEach((shape) => shape.dispose()), [shapes])
  return (
    <>
      {(Object.keys(shapes) as StoryKind[]).map((kind) => (
        <PropInstances key={kind} props={story[kind]} geometry={shapes[kind]} colors={TINTS[kind]} sizeRange={kind === 'dog' ? 0.3 : 0.1} vertexColors to={REACH[kind]} shadow={kind === 'cow' || kind === 'transformer'} />
      ))}
    </>
  )
}
