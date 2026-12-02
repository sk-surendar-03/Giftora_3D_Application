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

/**
 * Groups of Lithobox's panel Giftora's export could not carry. Now empty: text and the power
 * (battery tray) base are wired into the Giftora part list by shapes/lithoboxBuild.ts (part ids
 * 'text-base' / 'text-top' / 'power'), so both groups are shown and their settings kept. Left as
 * a hook for any future group Giftora's export genuinely cannot carry.
 */
export const UNSUPPORTED_GROUPS: string[] = []

const ours = (lb: string) => BACK[lb] ?? lb
const theirs = (k: string) => ALIASES[k] ?? k

/** Giftora cylinder settings -> Lithobox ParamValues (unknown keys pass through; they are sanitised by Lithobox). */
export function toLithobox(p: Record<string, ParamValue>): ParamValues {
  const out: ParamValues = {}
  for (const [k, v] of Object.entries(p)) out[theirs(k)] = v
  // Giftora's live preview uses 'preview' detail; Lithobox has draft / normal / fine
  if (out.lithoQuality === 'preview') out.lithoQuality = 'normal'
  // 'compact' (the small file an order falls back to) is Lithobox's draft detail with a smaller triangle budget
  if (out.lithoQuality === 'compact') out.lithoQuality = 'draft'
  return out
}

/** Lithobox ParamValues -> Giftora settings (photoFit and the like are not Lithobox's: the caller keeps them). */
export function fromLithobox(v: ParamValues): LampParams {
  const out: LampParams = {}
  for (const [k, x] of Object.entries(v)) out[ours(k)] = x
  return out
}

/**
 * Lithobox group IDs whose parameters are registered but hidden from the customer UI.
 * They are still resolved by resolveParams and reach the geometry engine unchanged.
 * `lighting`, `loop` and `loopHole` are excluded from this filter even though they live in
 * the 'light' group — they are customer-facing choices that control which Flat Picture
 * variant (Light Box / Open Stand / LED Frame / Picture Alone) is built.
 */
export const HIDDEN_LITHOBOX_GROUPS = new Set(['clearances', 'light', 'base', 'cable', 'lid', 'print'])
const ALWAYS_VISIBLE_KEYS = new Set(['lighting', 'loop', 'loopHole', 'topRing', 'topPanel'])

/** Registry parameter list of a shape: Lithobox's groups under Giftora's names. */
export function lithoboxParamDefs(id: StudioShapeId): ParamDef[] {
  const defs: ParamDef[] = []
  for (const g of studioShape(id).groups) {
    if (UNSUPPORTED_GROUPS.includes(g.id)) continue
    for (const d of g.params) {
      const key = ours(d.key)
      const hidden = HIDDEN_LITHOBOX_GROUPS.has(g.id) && !ALWAYS_VISIBLE_KEYS.has(key)
      const base = { key, label: d.key, group: (hidden ? 'internal' : 'shape') as 'internal' | 'shape' }
      if (d.type === 'number') defs.push({ ...base, kind: 'number', unit: d.unit ?? '', min: d.min, max: d.max, step: d.step, default: d.default })
      else if (d.type === 'bool') defs.push({ ...base, kind: 'toggle', default: d.default })
      else if (d.type === 'select') {
        const options = (d.key === 'lithoQuality' ? ['preview', 'compact', ...d.options] : d.options).map((value) => ({ value, label: value }))
        defs.push({ ...base, kind: 'select', options, default: d.default })
      } else if (d.type === 'text') {
        defs.push({ ...base, kind: 'text', default: d.default, maxLength: d.maxLength, multiline: d.multiline })
      }
      // colour settings (lithoColour etc.) are left out: Giftora's single-extruder export cannot carry them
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
