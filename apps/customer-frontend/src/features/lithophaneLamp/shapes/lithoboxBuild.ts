/*
 * Giftora glue for the shapes that run Lithobox Creator's own engine (https://github.com/Joly0/lithobox-creator,
 * AGPL-3.0-or-later; see ../LICENSE-AGPL and ../THIRD_PARTY.md): cylinder.ts, flat.ts and polygon.ts call this with
 * their Lithobox shape. The geometry comes from lithobox/shapes/*, lithobox/shapes/common and lithobox/litho, unchanged.
 * This file maps Giftora's settings and photo grid onto them (as src/geometry/worker.ts and src/main.ts do) and
 * turns Lithobox's parts into Giftora's LampPart list for export, the 3D check and the cart.
 */
import type { GenerateFn, LampPart, LampPartName } from '../types'
import { sanitize } from '../lithobox/core/shape'
import type { BuildResult, Message, PartOutput } from '../lithobox/core/types'
import { loadKernel, withScope } from '../lithobox/geometry/kernel'
import { addLithophanes, pictureArea, PREVIEW_RES, QUALITY_RES, thinnest } from '../lithobox/litho/build'
import { triangleEstimate } from '../lithobox/litho/mesh'
import { pictureGrids } from '../lithobox/pictures'
import { studioShape, type StudioShapeId } from '../lithobox/studioShapes'
import { reliefView } from '../lithobox/ui/reliefview'
import en from '../lithobox/i18n/locales/en.json'
import { toLithobox } from '../lithobox/paramMap'
import { boundsOf, weldAndClean } from '../engine/meshBuilder'

// Manifold's CSG booleans can leave zero-area triangles where a cut plane passes within
// microns of a circle vertex.  Welding vertices within this distance and dropping the
// triangles they collapse to removes those hairline slivers from every exported part.
const WELD_EPSILON = 0.01 // mm
import { choice, croppedShare } from './common'

let locateWasm: (() => string) | undefined
/** The worker says where manifold.wasm is served from; node (tests) leaves it to the library. */
export function configureLithoboxWasm(fn?: () => string): void {
  locateWasm = fn
}


/** Column-major 4x4 applied to a mesh (a lithophane is built flat in panel space and moved into its slot). */
function placed(p: PartOutput): { positions: Float32Array; indices: Uint32Array } {
  const m = p.matrix
  const src = p.mesh.positions
  if (!m) return { positions: new Float32Array(src), indices: new Uint32Array(p.mesh.indices) }
  const out = new Float32Array(src.length)
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i], y = src[i + 1], z = src[i + 2]
    out[i] = m[0] * x + m[4] * y + m[8] * z + m[12]
    out[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
    out[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
  }
  return { positions: out, indices: new Uint32Array(p.mesh.indices) }
}

/** Print orientation about X of each named part, from Lithobox's own printRotation (a relief or loop built in its picture's space is placed already). */
function printRotations(r: BuildResult, parts: LampPart[], glue: LithoboxGlue): Partial<Record<LampPartName, number>> | undefined {
  const out: Partial<Record<LampPartName, number>> = {}
  for (const p of r.parts) {
    const name = glue.names[p.id]
    if (!name || p.matrix || p.printOnly || p.preview || !p.printRotation[0]) continue
    if (parts.some((x) => x.name === name)) out[name] = p.printRotation[0]
  }
  return Object.keys(out).length ? out : undefined
}

const DRAFT_TRIANGLES = 560_000
// 'compact': the file an order falls back to when even Draft is too big (a phone, or a very large lamp), about 10 MB
const COMPACT_TRIANGLES = 200_000
const COLORS: Record<string, string> = { lithophane: '#f3ede2', base: '#c9ccd3', lid: '#e9a23b', lamp: '#8fb7ff' }

/** What one Lithobox shape needs on top of the shared build: its id and how its parts are named in Giftora's files. */
export interface LithoboxGlue {
  shapeId: StudioShapeId
  /** Lithobox part id -> Giftora part name; a part not named here is left out (print-only extras, text, battery tray). */
  names: Record<string, LampPartName>
  /** Order of the parts in the result (the rest follow in Lithobox's order, lithophanes first). */
  order?: string[]
}

const isRelief = (id: string) => id.startsWith('litho-') && !/-(fins|cyan|magenta|yellow)$/.test(id)

export const generateLithobox = (glue: LithoboxGlue): GenerateFn => async (ctx) => {
  // the build is synchronous; look for a cancel between its stages
  const checkCancel = () => {
    if (ctx.isCancelled()) throw new Error('Cancelled.')
  }
  checkCancel()
  const k = await loadKernel(locateWasm)
  const shape = studioShape(glue.shapeId)
  const params = sanitize(shape, toLithobox(ctx.params))
  // Giftora text (dated 2026-11-30, see MODIFICATIONS): a shape with a font to embed (base/lid
  // text) loads it here; shape.build() is synchronous and assumes its font is already in hand.
  await shape.prepare?.(params)
  checkCancel()
  const fit = choice(ctx.params, 'photoFit') === 'cover' ? 'cover' : 'contain'
  const quality = choice(ctx.params, 'quality')
  let res = quality === 'preview' ? PREVIEW_RES : (QUALITY_RES[String(params.lithoQuality)] ?? QUALITY_RES.normal)

  ctx.onProgress(0.05, 'Building the lamp')
  let result: BuildResult | null = null
  let lowered = false
  withScope(() => {
    const r = shape.build(k, params)
    ctx.onProgress(0.3, 'Building the lamp')
    checkCancel()
    // Giftora: the last file detail ('draft') is also the one an order has to fit the 30 MB panel limit with, so it
    // coarsens the grid (in 0.02 mm steps) until the reliefs stay under about 560 000 triangles. Fine and Normal are Lithobox's own.
    if (quality === 'draft' || quality === 'compact') {
      const budget = quality === 'compact' ? COMPACT_TRIANGLES : DRAFT_TRIANGLES
      const est = (resolution: number) => r.slots.reduce((n, s) => n + triangleEstimate({ width: s.width, height: s.height, thickness: s.thickness, margin: params.lithoMargin as number, minThickness: thinnest(s, params), resolution, wrapRadius: s.wrap?.radius, wrapOpen: s.wrap?.open }), 0)
      const wanted = res
      while (est(res) > budget && res < 3) res = Math.round((res + 0.02) * 1000) / 1000
      if (res > wanted) lowered = true
    }
    const out = pictureGrids(r.slots, params, ctx.thickness, fit, res)
    ctx.onProgress(0.5, 'Wrapping the picture')
    checkCancel()
    addLithophanes(k, r, params, out, res)
    ctx.onProgress(0.9, 'Wrapping the picture')
    checkCancel()
    result = r
  })
  const r = result as unknown as BuildResult
  // what the 3D view draws of each relief, worked out here so the page does not stall on it (as src/geometry/worker.ts)
  if (quality === 'preview') for (const p of r.parts) if (p.relief) p.view = reliefView(p)

  const parts: LampPart[] = []
  const previewParts: LampPart[] = []
  const order = glue.order ?? []
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length + (isRelief(id) ? 0 : 1))
  for (const p of [...r.parts].sort((a, b) => rank(a.id) - rank(b.id))) {
    if (p.printOnly) continue
    const g = placed(p)
    if (p.id === 'lamp') {
      previewParts.push({ name: 'lamp', ...g, colorHint: COLORS.lamp })
      continue
    }
    const name = isRelief(p.id) ? 'lithophane' : glue.names[p.id]
    if (!name || p.preview) continue
    // Remove degenerate triangles left by Manifold CSG before they reach the mesh validator.
    const clean = weldAndClean(g.positions, g.indices, WELD_EPSILON)
    parts.push({ name, ...clean, colorHint: COLORS[name] ?? p.color, ...(p.id === 'litho-top' ? { tag: 'top' } : {}) })
  }
  // Giftora: the photo wraps all the way round, so with 'Fill the picture' only a band of a tall photo shows
  const msg = (m: Message) => String((en as Record<string, string>)[m.key] ?? m.key).replace(/\{(\w+)\}/g, (_, v) => String(m.vars?.[v] ?? ''))
  const warnings = r.warnings.map(msg)
  if (lowered) warnings.push('The detail was lowered a little so the file stays within the order size limit.')
  const wrap = r.slots.find((s) => s.wrap)
  if (wrap && fit === 'cover') {
    const area = pictureArea(wrap, params)
    if (croppedShare(ctx.thickness.width / ctx.thickness.height, area.width / Math.max(1, wrap.pictures ?? 1) / area.height) > 0.4)
      warnings.push('The picture wraps all the way round, so only a band of your photo is shown. Use a wide crop, or choose "Whole photo".')
  }
  const b = boundsOf(parts)
  const round1 = (n: number) => Math.round(n * 10) / 10
  ctx.onProgress(1, 'Done')
  return {
    shapeId: glue.shapeId,
    parts,
    previewParts,
    printRotationXDeg: printRotations(r, parts, glue),
    dimensionsMm: { widthMm: round1(b.max[0] - b.min[0]), depthMm: round1(b.max[1] - b.min[1]), heightMm: round1(b.max[2] - b.min[2]) },
    triangleCount: parts.reduce((n, p) => n + p.indices.length / 3, 0),
    warnings,
    // everything the Lithobox viewer needs (live preview only; a file build does not carry it)
    ...(quality === 'preview' ? { lithobox: { parts: r.parts, slots: r.slots, warnings: r.warnings, info: r.info, params } } : {}),
  }
}
