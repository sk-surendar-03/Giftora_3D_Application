// Giftora glue (not from Lithobox): the cylinder lamp (and the flat picture and polygon lamp, for the settings they share) keeps Giftora's setting names where it had them
// (diameterMm, heightMm, ...), so saved drafts, orders and tests keep working, and every other setting
// uses Lithobox's own key. This file maps between the two and builds the registry entry from
// Lithobox's own parameter groups (shapes/cylinder/params.ts), so ranges and defaults are theirs.
import type { LampParams, ParamDef, ParamValue } from '../types'
import type { ParamValues } from './core/types'
import { studioShape, type StudioShapeId } from './studioShapes'

/** Giftora key -> Lithobox key (only where the names differ). */
export const ALIASES: Record<string, string> = {
  diameterMm: 'cylDiameter',
  widthMm: 'panelWidth',
  heightMm: 'panelHeight',
  maxThicknessMm: 'panelThickness',
  slotClearanceMm: 'slotClearance',
  topLedgeMm: 'topLedge',
  baseHeightMm: 'baseHeight',
  lampDiameterMm: 'lampDiameter',
  lampSeatDepthMm: 'lampSeatDepth',
  grooveDepthMm: 'baseGroove',
  baseRimMm: 'baseRim',
  minThicknessMm: 'lithoMinThickness',
  marginMm: 'lithoMargin',
  curve: 'lithoCurve',
  quality: 'lithoQuality',
}
const BACK: Record<string, string> = Object.fromEntries(Object.entries(ALIASES).map(([a, b]) => [b, a]))

/** Groups of Lithobox's cylinder panel that Giftora's export cannot carry (text parts, battery tray). */
export const UNSUPPORTED_GROUPS = ['text', 'power']

const ours = (lb: string) => BACK[lb] ?? lb
const theirs = (k: string) => ALIASES[k] ?? k

/** Giftora cylinder settings -> Lithobox ParamValues (unknown keys pass through; they are sanitised by Lithobox). */
export function toLithobox(p: Record<string, ParamValue>): ParamValues {
  const out: ParamValues = {}
  for (const [k, v] of Object.entries(p)) out[theirs(k)] = v
  // Giftora's live preview uses 'preview' detail; Lithobox has draft / normal / fine
  if (out.lithoQuality === 'preview') out.lithoQuality = 'normal'
  return out
}

/** Lithobox ParamValues -> Giftora settings (photoFit and the like are not Lithobox's: the caller keeps them). */
export function fromLithobox(v: ParamValues): LampParams {
  const out: LampParams = {}
  for (const [k, x] of Object.entries(v)) out[ours(k)] = x
  return out
}

/** Registry parameter list of a shape: Lithobox's groups under Giftora's names. */
export function lithoboxParamDefs(id: StudioShapeId): ParamDef[] {
  const defs: ParamDef[] = []
  for (const g of studioShape(id).groups) {
    if (UNSUPPORTED_GROUPS.includes(g.id)) continue
    for (const d of g.params) {
      const key = ours(d.key)
      const base = { key, label: d.key, group: 'shape' as const }
      if (d.type === 'number') defs.push({ ...base, kind: 'number', unit: d.unit ?? '', min: d.min, max: d.max, step: d.step, default: d.default })
      else if (d.type === 'bool') defs.push({ ...base, kind: 'toggle', default: d.default })
      else if (d.type === 'select') {
        const options = (d.key === 'lithoQuality' ? ['preview', ...d.options] : d.options).map((value) => ({ value, label: value }))
        defs.push({ ...base, kind: 'select', options, default: d.default })
      }
      // text and colour settings belong to the groups left out above
    }
  }
  // Giftora's own: how a photo fits the picture area (Lithobox places photos in its picture editor)
  defs.push({
    key: 'photoFit',
    label: 'Photo fit',
    group: 'lithophane',
    kind: 'select',
    options: [
      { value: 'cover', label: 'Fill the picture' },
      { value: 'contain', label: 'Whole photo' },
    ],
    default: 'contain',
  })
  return defs
}

export const cylinderParamDefs = () => lithoboxParamDefs('cylinder')
