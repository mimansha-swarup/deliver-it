import { keyFor } from '../game/keyBindings'
import { isKey } from '../game/keyBindings'
import { Suspense, use, useEffect, useMemo, useRef, useState } from 'react'
import { useGameStore } from '../game/gameStore'
import { MISSION_RULES } from '../game/missionConfig'
import { livePlayer, liveRoute } from '../game/livePlayer'
import { loadMapData } from '../world/mapData'
import { findNearestNode } from '../world/roadGraph'
import { PLAY_AREA, PLAY_AREA_DEPTH, PLAY_AREA_WIDTH } from '../world/worldUtils'
import { createMapLabels, drawMapLabels } from './mapLabels'
import { useRoomStore } from '../net/room'
import { createMapImage, currentTarget, drawFriendDot, drawPin, fitCanvas, GROUND_COLOR, IMAGE_SCALE, PLAYER_COLOR, drawLandmarkDot } from './mapDrawing'
import { mapMarkers, mapPlaces, type MapFuelStop } from '../game/mapMarkers'
import { setMapOpen, useUi } from './uiState'

/*
 * The full map: all of HSR, north up, over the game (which keeps running). The rider's arrow, the
 * route, the stop, home and the dark stores, the petrol bunks, and street names. Wheel to zoom,
 * drag to move. With no order on, a click sets a waypoint the minimap and route lead to. Tab, Esc or
 * the button closes it. Petrol (the button, or P) lists the nearest bunks: one picked is shown on
 * the map and, with no order on, made the waypoint.
 */

/** How many bunks the Petrol list shows, nearest first. */
const FUEL_LISTED = 6
/** The zoom a bunk picked from the list is shown at. */
const FUEL_ZOOM = 4

/** Metres as the list says them: "350 m", "1.4 km". */
function distanceText(metres: number): string {
  return metres < 950 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`
}

/** A petrol bunk on the map: a dark disc ringed in its brand's colour, with a fuel pump in it. */
function drawFuelPin(context: CanvasRenderingContext2D, x: number, y: number, color: string, chosen: boolean) {
  const radius = chosen ? 11 : 8
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fillStyle = '#0f1115'
  context.fill()
  context.lineWidth = chosen ? 3 : 2
  context.strokeStyle = color
  context.stroke()
  // The pump: a body, its window, and the hose out to one side.
  const s = radius / 8
  context.fillStyle = '#f4f1e8'
  context.fillRect(x - 3.5 * s, y - 4.5 * s, 5 * s, 9 * s)
  context.fillStyle = '#0f1115'
  context.fillRect(x - 2.5 * s, y - 3.5 * s, 3 * s, 2.5 * s)
  context.strokeStyle = '#f4f1e8'
  context.lineWidth = 1.2 * s
  context.beginPath()
  context.moveTo(x + 1.5 * s, y - 2 * s)
  context.lineTo(x + 3.5 * s, y)
  context.lineTo(x + 3.5 * s, y + 3 * s)
  context.stroke()
}

const FRAME_MS = 32
const MIN_ZOOM = 1
const MAX_ZOOM = 8
/** A press that moves less than this, in pixels, is a click rather than a drag. */
const CLICK_SLOP = 5
const HOME_COLOR = '#7fb2ff'
/** The key that opens the Petrol list while the map is open (the phone's own key, P, is held off meanwhile). */
const FUEL_KEY = 'KeyP'

type Camera = { zoom: number; centreX: number; centreZ: number }

/**
 * Pixels per metre at a zoom: zoom 1 is the furthest out, where HSR just covers the panel (no
 * empty margin beyond the map), and it zooms in from there.
 */
function scaleOf(camera: Camera, width: number, height: number): number {
  return Math.max(width / PLAY_AREA_WIDTH, height / PLAY_AREA_DEPTH) * camera.zoom
}

/** Keeps the view on the map: centred on its point where it can be, never so near an edge that beyond shows. */
function clampCamera(camera: Camera, width: number, height: number) {
  const scale = scaleOf(camera, width, height)
  const halfX = width / 2 / scale
  const halfZ = height / 2 / scale
  const clamp = (value: number, low: number, high: number) => (low > high ? (low + high) / 2 : Math.min(high, Math.max(low, value)))
  camera.centreX = clamp(camera.centreX, PLAY_AREA.minX + halfX, PLAY_AREA.minX + PLAY_AREA_WIDTH - halfX)
  camera.centreZ = clamp(camera.centreZ, PLAY_AREA.minZ + halfZ, PLAY_AREA.minZ + PLAY_AREA_DEPTH - halfZ)
}

function MapCanvas() {
  const data = use(loadMapData())
  const canvas = useRef<HTMLCanvasElement>(null)
  const mapImage = useMemo(() => createMapImage(data), [data])
  const labels = useMemo(() => {
    const mapLabels = createMapLabels(data)
    for (const marker of mapMarkers.list) mapLabels.shops.unshift({ x: marker.x, z: marker.z, text: marker.text, color: marker.color })
    return mapLabels
  }, [data])
  // Starts centred on the rider, zoomed to see the neighbourhood.
  const camera = useRef<Camera>({ zoom: 2, centreX: livePlayer.x, centreZ: livePlayer.z })
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const hasOrder = useGameStore((state) => state.mission !== null)
  const waypoint = useGameStore((state) => state.waypoint)
  const setWaypoint = useGameStore((state) => state.setWaypoint)
  // The Petrol list: open or not, and the bunk last picked from it (drawn larger).
  const [fuelOpen, setFuelOpen] = useState(false)
  const chosenFuel = useRef<MapFuelStop | null>(null)
  const nearestFuel = useMemo(
    () => (fuelOpen ? [...mapPlaces.fuel].map((stop) => ({ stop, away: Math.hypot(stop.x - livePlayer.x, stop.z - livePlayer.z) })).sort((a, b) => a.away - b.away).slice(0, FUEL_LISTED) : []),
    [fuelOpen],
  )
  /** Shows a bunk on the map, and leads to it (the road in front of it) when there's no order to follow. */
  const goToFuel = (stop: MapFuelStop) => {
    chosenFuel.current = stop
    camera.current.zoom = Math.max(camera.current.zoom, FUEL_ZOOM)
    camera.current.centreX = stop.x
    camera.current.centreZ = stop.z
    const { planner, mission } = useGameStore.getState()
    if (planner && !mission) {
      const node = findNearestNode(planner.graph, stop.roadX, stop.roadZ)
      setWaypoint({ x: planner.graph.xs[node], z: planner.graph.zs[node], node })
    }
    setFuelOpen(false)
  }
  // P toggles the list while the map is open.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.code !== FUEL_KEY || event.repeat) return
      event.preventDefault()
      event.stopPropagation()
      setFuelOpen((open) => !open)
    }
    window.addEventListener('keydown', handleKey, true)
    return () => window.removeEventListener('keydown', handleKey, true)
  }, [])

  const scaleFor = (width: number, height: number) => scaleOf(camera.current, width, height)

  const toWorld = (element: HTMLCanvasElement, clientX: number, clientY: number): [number, number] => {
    const rect = element.getBoundingClientRect()
    const scale = scaleFor(rect.width, rect.height)
    const { centreX, centreZ } = camera.current
    return [centreX + (clientX - rect.left - rect.width / 2) / scale, centreZ + (clientY - rect.top - rect.height / 2) / scale]
  }

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return
    let frame = 0
    let last = 0

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw)
      if (time - last < FRAME_MS) return
      last = time
      const [width, height] = fitCanvas(element)
      const pixelRatio = window.devicePixelRatio || 1
      clampCamera(camera.current, width, height)
      const scale = scaleFor(width, height)
      const { centreX, centreZ } = camera.current
      const project = (x: number, z: number): [number, number] => [width / 2 + (x - centreX) * scale, height / 2 + (z - centreZ) * scale]

      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      context.fillStyle = GROUND_COLOR
      context.fillRect(0, 0, width, height)
      const [originX, originY] = project(PLAY_AREA.minX, PLAY_AREA.minZ)
      context.drawImage(mapImage, originX, originY, mapImage.width * (scale / IMAGE_SCALE), mapImage.height * (scale / IMAGE_SCALE))

      // The route, under the names.
      const target = currentTarget()
      const points = liveRoute.points
      if (target && liveRoute.active && points.length >= 4) {
        context.beginPath()
        for (let i = 0; i < points.length; i += 2) {
          const [x, y] = project(points[i], points[i + 1])
          if (i === 0) context.moveTo(x, y)
          else context.lineTo(x, y)
        }
        context.lineCap = 'round'
        context.lineJoin = 'round'
        context.strokeStyle = '#0f1115'
        context.lineWidth = 7
        context.stroke()
        context.strokeStyle = target.color
        context.lineWidth = 4
        context.stroke()
      }

      drawMapLabels(context, labels, {
        pixelsPerMetre: scale,
        centre: [centreX, centreZ],
        reach: Math.hypot(width, height) / scale,
        project,
        bounds: [4, 4, width - 4, height - 4],
      })

      // Landmarks, petrol bunks, dark stores, home, the stop, and the rider on top.
      for (const marker of mapMarkers.list) {
        const [x, y] = project(marker.x, marker.z)
        drawLandmarkDot(context, x, y, marker.color)
      }
      for (const stop of mapPlaces.fuel) {
        const [x, y] = project(stop.x, stop.z)
        drawFuelPin(context, x, y, stop.color, stop === chosenFuel.current)
      }
      const { planner, home } = useGameStore.getState()
      for (const store of planner?.stores ?? []) {
        const [x, y] = project(store.x, store.z)
        drawPin(context, x, y, MISSION_RULES.pickupColor, true)
      }
      if (home) {
        const [x, y] = project(home.x, home.z)
        context.fillStyle = HOME_COLOR
        context.strokeStyle = '#000'
        context.lineWidth = 2
        context.beginPath()
        context.arc(x, y, 6, 0, Math.PI * 2)
        context.fill()
        context.stroke()
      }
      if (target) {
        const [x, y] = project(target.x, target.z)
        drawPin(context, x, y, target.color, target.pickup)
      }
      // Friends in the room, each with their name.
      const room = useRoomStore.getState()
      if (room.status === 'on') {
        for (const rider of Object.values(room.riders)) {
          const [x, y] = project(rider.x, rider.z)
          drawFriendDot(context, x, y, rider.colour, rider.name, true)
        }
      }
      const [riderX, riderY] = project(livePlayer.x, livePlayer.z)
      context.save()
      context.translate(riderX, riderY)
      // Ahead is (sin h, cos h) on the map, with +Z down; the arrow is drawn pointing up.
      context.rotate(Math.PI - livePlayer.heading)
      context.fillStyle = PLAYER_COLOR
      context.strokeStyle = '#000'
      context.lineWidth = 1.5
      context.beginPath()
      context.moveTo(0, -11)
      context.lineTo(8, 9)
      context.lineTo(0, 4)
      context.lineTo(-8, 9)
      context.closePath()
      context.fill()
      context.stroke()
      context.restore()
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [mapImage, labels])

  return (
    <>
      <canvas
        ref={canvas}
        className="full-map-canvas"
        aria-label="Map of HSR Layout"
        onWheel={(event) => {
          const element = canvas.current
          if (!element) return
          // Zoom about the pointer: the point under it stays put.
          const [beforeX, beforeZ] = toWorld(element, event.clientX, event.clientY)
          const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.current.zoom * Math.exp(-event.deltaY * 0.0015)))
          camera.current.zoom = zoom
          const [afterX, afterZ] = toWorld(element, event.clientX, event.clientY)
          camera.current.centreX += beforeX - afterX
          camera.current.centreZ += beforeZ - afterZ
        }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, y: event.clientY, moved: false }
        }}
        onPointerMove={(event) => {
          const start = drag.current
          const element = canvas.current
          if (!start || !element) return
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP) start.moved = true
          if (!start.moved) return
          const rect = element.getBoundingClientRect()
          const scale = scaleFor(rect.width, rect.height)
          camera.current.centreX -= (event.clientX - start.x) / scale
          camera.current.centreZ -= (event.clientY - start.y) / scale
          start.x = event.clientX
          start.y = event.clientY
        }}
        onPointerUp={(event) => {
          const start = drag.current
          drag.current = null
          const element = canvas.current
          const { planner, mission } = useGameStore.getState()
          if (!start || start.moved || !element || !planner || mission) return
          // A click: a waypoint at the nearest road point to where it landed.
          const [x, z] = toWorld(element, event.clientX, event.clientY)
          const node = findNearestNode(planner.graph, x, z)
          setWaypoint({ x: planner.graph.xs[node], z: planner.graph.zs[node], node })
        }}
      />
      <div className="full-map-fuel">
        <button type="button" className="full-map-fuel-button" aria-expanded={fuelOpen} onClick={() => setFuelOpen((open) => !open)}>
          <kbd>P</kbd> Petrol
        </button>
        {fuelOpen && (
          <ol className="full-map-fuel-list" aria-label="Nearest petrol bunks">
            {nearestFuel.length === 0 && <li className="full-map-fuel-none">No petrol bunks on the map</li>}
            {nearestFuel.map(({ stop, away }, index) => (
              <li key={`${stop.x},${stop.z}`}>
                <button type="button" onClick={() => goToFuel(stop)} autoFocus={index === 0}>
                  <span className="full-map-fuel-swatch" style={{ background: stop.color }} aria-hidden="true" />
                  <span className="full-map-fuel-name">{stop.name}</span>
                  <span className="full-map-fuel-away">{distanceText(away)}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
      <p className="full-map-hint">
        {hasOrder ? `Following your order · ${keyFor('map')} or Esc to close` : `Click to set a waypoint · drag to move · scroll to zoom · ${keyFor('map')} or Esc to close`}
        {waypoint && !hasOrder && (
          <button type="button" onClick={() => setWaypoint(null)}>
            Clear waypoint
          </button>
        )}
      </p>
    </>
  )
}

/** Tab (or the minimap) opens the full map; Tab or Esc closes it. */
export function FullMap() {
  const open = useUi((state) => state.mapOpen)
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (isKey('map', event.code)) {
        // Tab would otherwise move the keyboard focus around the page.
        event.preventDefault()
        if (!event.repeat) setMapOpen(!useUi.getState().mapOpen)
      } else if (event.code === 'Escape' && useUi.getState().mapOpen) {
        setMapOpen(false)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  if (!open) return null
  return (
    <section className="full-map" role="dialog" aria-label="Map">
      <Suspense fallback={null}>
        <MapCanvas />
      </Suspense>
      <button type="button" className="full-map-close" onClick={() => setMapOpen(false)}>
        Close · {keyFor('map')}
      </button>
    </section>
  )
}
