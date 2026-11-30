import type { GenerateContext, LampResult, LampShapeId, ParamDef, ThicknessGrid } from '../types'
import { MeshBuilder } from '../engine/meshBuilder'
import { getManifold, manifoldToMesh, Scope, Solids, type RawMesh } from '../engine/manifold'
import { fitBaseSettings, GROOVE_HALF_PLAY_MM, lampCutters, type LampBaseSettings } from '../engine/lampBase'
import { makeSampler, planPitch, thicknessFromDarkness, type PhotoFit, type Sampler, type ThicknessCurve } from '../engine/thickness'
import { baseSettings, choice, croppedShare, finish, num, part, thicknessSettings } from './common'

// Shared builder for the lamps that are a hollow prism standing on a base: the box lamp (four
// sides, a rectangle) and the polygon lamp (three or more equal sides).
//
// The picture part is ONE closed shell. Every side is a flat picture, and neighbouring sides meet
// at a mitred corner that is shared, vertex for vertex, so the whole lamp prints as one solid
// instead of loose panels. Each side shows the photo with square samples (never stretched).
//
// Coordinates: millimetres, Z up, the viewer is at -Y and side 0 faces the viewer. Corners run
// counter-clockwise seen from above; a side's picture reads left to right as the viewer walks
// round it, which is the direction the corners run.

export type Pt = [number, number]

export interface Edge {
  start: Pt
  end: Pt
  length: number
  tx: number // unit direction from start to end
  ty: number
  nx: number // unit outward normal
  ny: number
}

export function edgesOf(poly: Pt[]): Edge[] {
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const length = Math.hypot(dx, dy)
    const tx = dx / length
    const ty = dy / length
    return { start: a, end: b, length, tx, ty, nx: ty, ny: -tx }
  })
}

// Moves every side of a convex counter-clockwise polygon outwards by `d` (inwards when negative)
// and returns the new corners. The shape keeps its angles.
export function offsetPolygon(poly: Pt[], d: number): Pt[] {
  const edges = edgesOf(poly)
  const n = poly.length
  const out: Pt[] = []
  for (let k = 0; k < n; k++) {
    const e0 = edges[(k - 1 + n) % n]
    const e1 = edges[k]
    const c0 = e0.nx * e0.start[0] + e0.ny * e0.start[1] + d
    const c1 = e1.nx * e1.start[0] + e1.ny * e1.start[1] + d
    const det = e0.nx * e1.ny - e0.ny * e1.nx
    if (Math.abs(det) < 1e-9) throw new Error('A corner of the lamp is too flat to build.')
    out.push([(c0 * e1.ny - e0.ny * c1) / det, (e0.nx * c1 - c0 * e1.nx) / det])
  }
  return out
}

// Distance from the middle to the nearest side.
export function minApothem(poly: Pt[]): number {
  let best = Infinity
  for (const e of edgesOf(poly)) best = Math.min(best, e.nx * e.start[0] + e.ny * e.start[1])
  return best
}

// Regular polygon whose every outer side is `faceLengthMm` long; side 0 faces the viewer (-Y).
export function regularPolygon(sides: number, faceLengthMm: number): Pt[] {
  const radius = faceLengthMm / (2 * Math.sin(Math.PI / sides))
  const out: Pt[] = []
  for (let k = 0; k < sides; k++) {
    const angle = ((-90 - 180 / sides + (k * 360) / sides) * Math.PI) / 180
    out.push([radius * Math.cos(angle), radius * Math.sin(angle)])
  }
  return out
}

export function rectanglePolygon(widthMm: number, depthMm: number): Pt[] {
  return [
    [-widthMm / 2, -depthMm / 2],
    [widthMm / 2, -depthMm / 2],
    [widthMm / 2, depthMm / 2],
    [-widthMm / 2, depthMm / 2],
  ]
}

// ---------- the picture shell (no booleans, closed by construction) ---------------------------

const EPS = 1e-6
const CHECK_EVERY_ROWS = 32
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

export interface ShellInput {
  outer: Pt[] // outer corners at full thickness, counter-clockwise
  thicknessMm: number // T: wall thickness at the border and the thickest relief
  minThicknessMm: number
  marginMm: number // solid border round every picture
  pitchMm: number
  curve: ThicknessCurve
  fit: PhotoFit
  grid: ThicknessGrid
  zBottomMm: number
  heightMm: number
  photoFaces: boolean[] // per side: true shows the photo, false is a plain thin wall
  isCancelled: () => boolean
}

export interface ShellResult extends RawMesh {
  rows: number
  edges: Edge[]
  inner: Pt[]
}

export function buildPrismShell(input: ShellInput): ShellResult {
  const { outer, thicknessMm: T, minThicknessMm: tMin, marginMm: margin, heightMm: H } = input
  const n = outer.length
  const edges = edgesOf(outer)
  const inner = offsetPolygon(outer, -T)
  const rows = Math.max(2, Math.round(H / input.pitchMm) + 1)
  const dz = H / (rows - 1)
  const areaH = Math.max(1, H - 2 * margin)
  const zAt = (j: number) => input.zBottomMm + H - j * dz
  const cols = edges.map((e) => Math.max(2, Math.round(e.length / input.pitchMm) + 1))
  const samplers: (Sampler | null)[] = edges.map((e, i) =>
    input.photoFaces[i] ? makeSampler(input.grid, Math.max(1, e.length - 2 * margin), areaH, input.fit) : null
  )

  let vertexEstimate = n * rows + 2 * n
  let triangleEstimate = 4 * n
  for (let i = 0; i < n; i++) {
    vertexEstimate += (cols[i] - 2) * rows
    triangleEstimate += 2 * (cols[i] - 1) * (rows - 1) + 2 * cols[i] + 2
  }
  const mesh = new MeshBuilder(vertexEstimate, triangleEstimate)

  // Corner columns first: both sides that meet at a corner use these very vertices.
  const cornerBase: number[] = []
  for (let k = 0; k < n; k++) {
    cornerBase.push(mesh.vertices)
    for (let j = 0; j < rows; j++) mesh.vertex(outer[k][0], outer[k][1], zAt(j))
  }

  // Interior columns of each side. A vertex sits on the side's outer plane, pushed inwards by
  // (T - thickness) along the side's normal.
  const faceBase: number[] = []
  for (let i = 0; i < n; i++) {
    const e = edges[i]
    const sampler = samplers[i]
    const dx = e.length / (cols[i] - 1)
    const areaW = Math.max(1, e.length - 2 * margin)
    faceBase.push(mesh.vertices)
    for (let k = 1; k < cols[i] - 1; k++) {
      if (k % CHECK_EVERY_ROWS === 0 && input.isCancelled()) throw new Error('cancelled')
      const xs = k * dx
      const insideX = xs >= margin - EPS && xs <= e.length - margin + EPS
      const u = clamp01((xs - margin) / areaW)
      for (let j = 0; j < rows; j++) {
        const ys = H / 2 - j * dz
        let t = T
        if (insideX && Math.abs(ys) <= areaH / 2 + EPS) {
          const v = clamp01((areaH / 2 - ys) / areaH)
          t = thicknessFromDarkness(sampler ? sampler.at(u, v) : 0, tMin, T, input.curve)
        }
        const back = T - t
        mesh.vertex(e.start[0] + xs * e.tx - back * e.nx, e.start[1] + xs * e.ty - back * e.ny, zAt(j))
      }
    }
  }

  const col = (i: number, k: number, j: number): number => {
    if (k === 0) return cornerBase[i] + j
    if (k === cols[i] - 1) return cornerBase[(i + 1) % n] + j
    return faceBase[i] + (k - 1) * rows + j
  }

  // Inner wall: one flat side per outer side, standing on the back polygon.
  const innerTop: number[] = []
  const innerBottom: number[] = []
  for (let k = 0; k < n; k++) {
    innerTop.push(mesh.vertex(inner[k][0], inner[k][1], zAt(0)))
    innerBottom.push(mesh.vertex(inner[k][0], inner[k][1], zAt(rows - 1)))
  }

  for (let i = 0; i < n; i++) {
    const e = edges[i]
    // Relief cells face outwards.
    for (let k = 0; k < cols[i] - 1; k++) {
      if (k % CHECK_EVERY_ROWS === 0 && input.isCancelled()) throw new Error('cancelled')
      for (let j = 0; j < rows - 1; j++) {
        const a = col(i, k, j)
        const b = col(i, k + 1, j)
        const c = col(i, k, j + 1)
        const d = col(i, k + 1, j + 1)
        mesh.tri(a, c, b, e.nx, e.ny, 0)
        mesh.tri(b, c, d, e.nx, e.ny, 0)
      }
    }

    // Top and bottom rims: the border ring between the relief's edge and the inner polygon.
    const topChain: number[] = []
    const bottomChain: number[] = []
    for (let k = 0; k < cols[i]; k++) {
      topChain.push(col(i, k, 0))
      bottomChain.push(col(i, k, rows - 1))
    }
    const k2 = (i + 1) % n
    mesh.strip(topChain, [innerTop[i], innerTop[k2]], 0, 0, 1)
    mesh.strip(bottomChain, [innerBottom[i], innerBottom[k2]], 0, 0, -1)

    // Inner face looks into the hollow, which is away from the solid.
    mesh.quad(innerTop[i], innerTop[k2], innerBottom[k2], innerBottom[i], -e.nx, -e.ny, 0)
  }

  const built = mesh.build()
  return { ...built, rows, edges, inner }
}

// ---------- base and lid (boolean solids) ---------------------------------------------------------

const LID_GROOVE_MM = 2.5
const LID_PLATE_MM = 2
const LID_WALL_MM = 2.5
const LID_LIP_MM = 2

// A base the shell stands in: a polygon plate with a ring groove, the light recess and the cable.
export function buildShellBase(s: Solids, outer: Pt[], inner: Pt[], cfg: LampBaseSettings): RawMesh {
  const g = GROOVE_HALF_PLAY_MM
  const top = cfg.baseHeightMm
  const footprint = offsetPolygon(outer, g + cfg.baseRimMm)
  const plate = s.prism(footprint, 0, top)
  const grooveOuter = s.prism(offsetPolygon(outer, g), top - cfg.grooveDepthMm, top + 1)
  const grooveInner = s.prism(offsetPolygon(inner, -g), top - cfg.grooveDepthMm - 1, top + 2)
  const groove = s.subtract(grooveOuter, grooveInner)
  let backY = -Infinity
  for (const p of footprint) backY = Math.max(backY, p[1])
  return manifoldToMesh(s.cut(plate, [groove, ...lampCutters(s, cfg, 0, 0, backY)]))
}

// A cap for the top edge: a plate with a groove underneath that the shell's top edge sits in, and
// (when `open`) an opening in the middle so the light and heat can leave.
export function buildShellLid(s: Solids, outer: Pt[], inner: Pt[], zTop: number, open: boolean): RawMesh {
  const g = GROOVE_HALF_PLAY_MM
  const zRing = zTop - LID_GROOVE_MM
  const plate = s.prism(offsetPolygon(outer, g + LID_WALL_MM), zRing, zRing + LID_GROOVE_MM + LID_PLATE_MM)
  const grooveOuter = s.prism(offsetPolygon(outer, g), zRing - 1, zRing + LID_GROOVE_MM)
  const grooveInner = s.prism(offsetPolygon(inner, -g), zRing - 2, zRing + LID_GROOVE_MM + 1)
  const cutters = [s.subtract(grooveOuter, grooveInner)]
  if (open) {
    cutters.push(s.prism(offsetPolygon(inner, -LID_LIP_MM), zRing - 1, zRing + LID_GROOVE_MM + LID_PLATE_MM + 1))
  }
  return manifoldToMesh(s.cut(plate, cutters))
}

// ---------- the generator both lamps share ----------------------------------------------------------

const MAX_TRIANGLES = 900_000
// The smallest inner apothem is 6 mm, which always leaves room for the lid's opening (its lip takes 2 mm).
const MIN_INNER_APOTHEM_MM = 6

export async function generatePrismLamp(
  ctx: GenerateContext,
  shapeId: LampShapeId,
  outer: Pt[],
  warnings: string[]
): Promise<LampResult> {
  const p = ctx.params
  const th = thicknessSettings(ctx)
  const g = GROOVE_HALF_PLAY_MM
  const H = num(p, 'heightMm')

  const apothem = minApothem(outer)
  let T = th.maxMm
  if (apothem - T < MIN_INNER_APOTHEM_MM) {
    T = Math.max(1, apothem - MIN_INNER_APOTHEM_MM)
    warnings.push('The wall was made thinner so the lamp has room inside.')
  }
  const tMin = Math.min(th.minMm, T - 0.2)
  const innerApothem = apothem - T

  const withBase = choice(p, 'lighting') === 'base'
  const baseFit = withBase ? fitBaseSettings(baseSettings(p), innerApothem - g - 2) : null
  if (baseFit) warnings.push(...baseFit.warnings)
  const zBottom = baseFit ? baseFit.settings.baseHeightMm - baseFit.settings.grooveDepthMm : 0
  const zTop = zBottom + H

  const edges = edgesOf(outer)
  const photoFaces = edges.map((_, i) => (choice(p, 'photoFaces') === 'front' ? i === 0 : true))

  const areaH = Math.max(1, H - 2 * th.marginMm)
  const gridAspect = ctx.thickness.width / ctx.thickness.height
  const widest = Math.max(...edges.map((e) => e.length))
  const narrowest = Math.min(...edges.map((e) => e.length))
  const worstCrop = Math.max(
    croppedShare(gridAspect, Math.max(1, widest - 2 * th.marginMm) / areaH),
    croppedShare(gridAspect, Math.max(1, narrowest - 2 * th.marginMm) / areaH)
  )
  if (th.fit === 'cover' && worstCrop > 0.4) {
    warnings.push('Your photo is cropped a lot to fit the sides. Use a crop closer to the side shape, or choose "Whole photo".')
  }

  const totalArea = edges.reduce((sum, e) => sum + e.length * H, 0)
  const plan = planPitch(th.pitchMm, totalArea, MAX_TRIANGLES)
  if (plan.lowered) warnings.push('The detail was lowered a little to keep this lamp quick to build.')

  ctx.onProgress(0.1, 'Building the sides')
  const shell = buildPrismShell({
    outer,
    thicknessMm: T,
    minThicknessMm: tMin,
    marginMm: th.marginMm,
    pitchMm: plan.pitchMm,
    curve: th.curve,
    fit: th.fit,
    grid: ctx.thickness,
    zBottomMm: zBottom,
    heightMm: H,
    photoFaces,
    isCancelled: ctx.isCancelled,
  })
  const parts = [part('lithophane', shell)]

  const lidMode = choice(p, 'lid')
  const withLid = lidMode === 'open' || lidMode === 'closed'
  const openLid = lidMode === 'open'

  if (baseFit || withLid) {
    ctx.onProgress(0.7, 'Building the base and lid')
    const wasm = await getManifold()
    const scope = new Scope()
    try {
      const solids = new Solids(wasm, scope)
      if (baseFit) parts.push(part('base', buildShellBase(solids, outer, shell.inner, baseFit.settings)))
      if (withLid) parts.push(part('lid', buildShellLid(solids, outer, shell.inner, zTop, openLid)))
    } finally {
      scope.dispose()
    }
  }

  ctx.onProgress(1, 'Done')
  // The shell prints upright with no supports; the lid prints upside down on its plate.
  return finish(shapeId, parts, warnings, withLid ? { lid: 180 } : undefined)
}

// ---------- parameter definitions both lamps share ------------------------------------------------------

export const num_ = (
  key: string,
  label: string,
  group: ParamDef['group'],
  unit: string,
  min: number,
  max: number,
  step: number,
  def: number,
  help?: string
): ParamDef => ({ kind: 'number', key, label, group, unit, min, max, step, default: def, help })

export const sel_ = (
  key: string,
  label: string,
  group: ParamDef['group'],
  options: [string, string][],
  def: string,
  help?: string
): ParamDef => ({
  kind: 'select',
  key,
  label,
  group,
  options: options.map(([value, text]) => ({ value, label: text })),
  default: def,
  help,
})

export const tog_ = (key: string, label: string, group: ParamDef['group'], def: boolean, help?: string): ParamDef => ({
  kind: 'toggle',
  key,
  label,
  group,
  default: def,
  help,
})

// Same keys, ranges and defaults as the shared lithophane parameters of the other shapes.
export function lithophaneParams(): ParamDef[] {
  return [
    num_('minThicknessMm', 'Thinnest area', 'lithophane', 'mm', 0.3, 3, 0.1, 1.0, 'Brightest parts of the photo'),
    num_('maxThicknessMm', 'Thickest area', 'lithophane', 'mm', 1.5, 8, 0.1, 3.2, 'Darkest parts of the photo'),
    num_('marginMm', 'Picture border', 'lithophane', 'mm', 1, 10, 0.5, 2, 'Solid edge around each picture'),
    sel_(
      'curve',
      'Brightness curve',
      'lithophane',
      [
        ['light', 'Matches the photo'],
        ['linear', 'Simple ramp'],
      ],
      'light'
    ),
    sel_(
      'photoFit',
      'Photo fit',
      'lithophane',
      [
        ['cover', 'Fill the picture'],
        ['contain', 'Whole photo'],
      ],
      'cover'
    ),
    sel_(
      'quality',
      'Detail',
      'lithophane',
      [
        ['preview', 'Quick preview'],
        ['draft', 'Draft'],
        ['normal', 'Normal'],
        ['fine', 'Fine'],
      ],
      'normal'
    ),
  ]
}

// Base with a light, same keys and ranges as the other lamps that stand on a base.
export function baseParams(): ParamDef[] {
  return [
    num_('baseHeightMm', 'Base height', 'base', 'mm', 5, 60, 1, 10),
    num_('lampDiameterMm', 'Light recess diameter', 'base', 'mm', 20, 200, 1, 64, 'Round recess for a flat LED puck'),
    num_('lampSeatDepthMm', 'Light recess depth', 'base', 'mm', 0, 20, 0.5, 1),
    num_('grooveDepthMm', 'Groove depth', 'base', 'mm', 1, 10, 0.5, 2.5, 'How deep the lamp stands in the base'),
    num_('baseRimMm', 'Base rim', 'base', 'mm', 2, 20, 1, 4, 'Solid edge of the base around the groove'),
    sel_(
      'cableMode',
      'Cable hole',
      'base',
      [
        ['bottom', 'Through the bottom'],
        ['side', 'Out the side'],
        ['none', 'None'],
      ],
      'bottom'
    ),
    tog_('cableChannel', 'Cable channel under the base', 'base', true),
  ]
}

export function lightingParam(): ParamDef {
  return sel_(
    'lighting',
    'Lighting',
    'base',
    [
      ['base', 'Base with a light'],
      ['plain', 'Lamp only'],
    ],
    'base'
  )
}

export function photoFacesParam(): ParamDef {
  return sel_(
    'photoFaces',
    'Photo on',
    'shape',
    [
      ['all', 'Every side'],
      ['front', 'Front only'],
    ],
    'all',
    'Sides without a photo are plain, thin and glow evenly'
  )
}

export function lidParam(): ParamDef {
  return sel_(
    'lid',
    'Lid',
    'opening',
    [
      ['open', 'Lid with an opening'],
      ['closed', 'Closed lid'],
      ['none', 'No lid'],
    ],
    'open',
    'Sits on the top edge'
  )
}
