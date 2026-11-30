/*
 * Cylinder lamp: runs Lithobox Creator's own cylinder engine (https://github.com/Joly0/lithobox-creator,
 * AGPL-3.0-or-later; see ../LICENSE-AGPL and ../THIRD_PARTY.md). The geometry comes from
 * lithobox/shapes/cylinder, lithobox/shapes/common and lithobox/litho, unchanged. This file is Giftora glue:
 * it maps Giftora's settings and photo grid onto them (as src/geometry/worker.ts and src/main.ts do) and
 * turns Lithobox's parts into Giftora's LampPart list for export, the 3D check and the cart.
 */
import type { GenerateFn, LampPart, LampPartName } from '../types'
import { sanitize } from '../lithobox/core/shape'
import type { BuildResult, Message, PartOutput } from '../lithobox/core/types'
import { loadKernel, withScope } from '../lithobox/geometry/kernel'
import { addLithophanes, pictureArea, PREVIEW_RES, QUALITY_RES, thinnest } from '../lithobox/litho/build'
import { triangleEstimate } from '../lithobox/litho/mesh'
import { pictureGrids } from '../lithobox/pictures'
import { cylinderShape } from '../lithobox/shapes/cylinder'
import { reliefView } from '../lithobox/ui/reliefview'
import en from '../lithobox/i18n/locales/en.json'
import { toLithobox } from '../lithobox/paramMap'
import { boundsOf } from '../engine/meshBuilder'
import { choice, croppedShare } from './common'

let locateWasm: (() => string) | undefined
/** The worker says where manifold.wasm is served from; node (tests) leaves it to the library. */
export function configureLithoboxWasm(fn?: () => string): void {
  locateWasm = fn
}

const NAMES: Record<string, LampPartName> = { base: 'base', ring: 'lid', 'litho-round': 'lithophane', 'litho-top': 'lithophane' }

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

const DRAFT_TRIANGLES = 560_000
const COLORS: Record<string, string> = { lithophane: '#f3ede2', base: '#c9ccd3', lid: '#e9a23b', lamp: '#8fb7ff' }

export const generateCylinder: GenerateFn = async (ctx) => {
  // the build is synchronous; look for a cancel between its stages
  const checkCancel = () => {
    if (ctx.isCancelled()) throw new Error('Cancelled.')
  }
  checkCancel()
  const k = await loadKernel(locateWasm)
  const shape = cylinderShape
  const params = sanitize(shape, toLithobox(ctx.params))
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
    if (quality === 'draft') {
      const est = (resolution: number) => r.slots.reduce((n, s) => n + triangleEstimate({ width: s.width, height: s.height, thickness: s.thickness, margin: params.lithoMargin as number, minThickness: thinnest(s, params), resolution, wrapRadius: s.wrap?.radius, wrapOpen: s.wrap?.open }), 0)
      const wanted = res
      while (est(res) > DRAFT_TRIANGLES && res < 3) res = Math.round((res + 0.02) * 1000) / 1000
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
  const order = ['litho-round', 'base', 'ring', 'litho-top']
  for (const p of [...r.parts].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) {
    if (p.printOnly) continue
    const g = placed(p)
    if (p.id === 'lamp') {
      previewParts.push({ name: 'lamp', ...g, colorHint: COLORS.lamp })
      continue
    }
    const name = NAMES[p.id]
    if (!name || p.preview) continue
    parts.push({ name, ...g, colorHint: COLORS[name], ...(p.id === 'litho-top' ? { tag: 'top' } : {}) })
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
    shapeId: 'cylinder',
    parts,
    previewParts,
    printRotationXDeg: parts.some((p) => p.name === 'lid') ? { lid: 180 } : undefined,
    dimensionsMm: { widthMm: round1(b.max[0] - b.min[0]), depthMm: round1(b.max[1] - b.min[1]), heightMm: round1(b.max[2] - b.min[2]) },
    triangleCount: parts.reduce((n, p) => n + p.indices.length / 3, 0),
    warnings,
    // everything the Lithobox viewer needs (live preview only; a file build does not carry it)
    ...(quality === 'preview' ? { lithobox: { parts: r.parts, slots: r.slots, warnings: r.warnings, info: r.info, params } } : {}),
  }
}
