/**
 * Landmarks marked on the minimap and the full map: a dot and a name each. The world fills this in as
 * it's built (World.tsx), before the maps are first drawn.
 */
export type MapMarker = { x: number; z: number; text: string; color: string }

export const mapMarkers: { list: MapMarker[] } = { list: [] }

/**
 * The petrol bunks, for the full map's Petrol list (ui/FullMap.tsx): where each is, its brand's name
 * and colour, and the road point in front of its forecourt that a waypoint leads to. Set by the bunks
 * as they're drawn (world/FuelStations.tsx).
 */
export type MapFuelStop = { x: number; z: number; name: string; color: string; roadX: number; roadZ: number }

export const mapPlaces: { fuel: MapFuelStop[] } = { fuel: [] }
