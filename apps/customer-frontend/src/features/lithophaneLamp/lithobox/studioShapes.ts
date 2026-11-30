// Giftora glue (not from Lithobox): the three Lithobox shapes the lamp creator launches, as the studio
// screen and the builder use them. Lithobox's definitions are used unchanged except that settings our
// files cannot carry are left out of their groups: colour pictures (their parts are print-only) and the
// support fins (print-only parts too). Everything else, ranges, defaults, presets, build, is Lithobox's.
import type { ShapeDefinition } from './core/shape'
import { COLOUR_KEYS } from './shapes/box/params'
import { cylinderShape } from './shapes/cylinder'
import { panelShape } from './shapes/panel'
import { polygonShape } from './shapes/polygon'

export type StudioShapeId = 'flat' | 'cylinder' | 'polygon'

/** Giftora shape id -> Lithobox shape. */
const SOURCE: Record<StudioShapeId, ShapeDefinition> = { flat: panelShape, cylinder: cylinderShape, polygon: polygonShape }

/** Settings left out of every shape: the export carries neither colour stacks nor support fins. */
export const HIDDEN_KEYS = [...COLOUR_KEYS, 'lithoSupports', 'lithoSupportSize']

/** Labels of the shape picker (Lithobox's own: shape.<id>.name of its locale, panel = 'Flat picture'). */
export const STUDIO_LABELS: Record<StudioShapeId, string> = { flat: 'Flat picture', cylinder: 'Cylinder lamp', polygon: 'Polygon lamp' }

const cache = new Map<StudioShapeId, ShapeDefinition>()

export function isStudioShape(id: unknown): id is StudioShapeId {
  return id === 'flat' || id === 'cylinder' || id === 'polygon'
}

export function studioShape(id: StudioShapeId): ShapeDefinition {
  let s = cache.get(id)
  if (!s) {
    const src = SOURCE[id]
    s = { ...src, groups: src.groups.map((g) => ({ ...g, params: g.params.filter((d) => !HIDDEN_KEYS.includes(d.key)) })) }
    cache.set(id, s)
  }
  return s
}
