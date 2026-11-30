import type { CrossSection, Manifold } from 'manifold-3d'
import type { GenerateFn, ShapeDefinition } from '../types'
import { MeshBuilder } from '../engine/meshBuilder'
import { circleSegments, getManifold, manifoldToMesh, Scope } from '../engine/manifold'
import { makeSampler, planPitch, thicknessFromDarkness, type Sampler, type ThicknessCurve } from '../engine/thickness'
import { choice, croppedShare, finish, flag, num, part, thicknessSettings } from './common'
import { boundsOf2, insideLoops, outlineFor, topEdgeSpan, type OutlineKind, type Pt } from './ornamentOutline'
import { lithophaneParams, num as numParam, sel as selParam, tog as togParam } from './shadeOrnamentKit'
import { removeSlivers } from './sliverCleanup'

// The boolean cut grows faster than the triangle count, so the ornament is kept lighter than the
// shapes that need no booleans on their picture.
const MAX_TRIANGLES = 250_000
const LOOP_GAP_MM = 1 // free space between the top of the outline and the loop's ring
const MIN_LOOP_EDGE_MM = 2.5
const CHECK_EVERY_ROWS = 32
// The slab is a little larger than the outline, so the outline never touches the slab's edge (a
// cut that grazes an edge leaves hairline triangles).
// The odd extra bit keeps the slab's rows and columns from landing exactly on round numbers (such
// as the loop's edges), where coincident faces would leave a non-manifold seam.
const SLAB_PAD_MM = 1.071
// Same reason: the loop's tab reaches slightly further down than the border needs. The part of it that
// is inside the picture area is cut away again, so this changes nothing visible.
const TAB_EXTRA_MM = 0.3137

class Cancelled extends Error {}

export const definition: ShapeDefinition = {
  id: 'ornament',
  label: 'Ornament',
  description: 'A small hanging keepsake with a loop at the top.',
  implemented: true,
  params: [
    numParam('diameterMm', 'Size', 'size', 'mm', 40, 120, 1, 70),
    selParam(
      'outline',
      'Outline',
      'shape',
      [
        ['round', 'Round'],
        ['hexagon', 'Hexagon'],
        ['star', 'Star'],
        ['heart', 'Heart'],
      ],
      'round'
    ),
    togParam('hangLoop', 'Hanging loop', 'shape', true, 'A loop at the top to hang it by'),
    numParam('hangHoleMm', 'Loop hole', 'shape', 'mm', 2, 10, 0.5, 4, 'Diameter of the hole for the string'),
    ...lithophaneParams(),
  ],
}

interface SlabInput {
  widthMm: number
  heightMm: number
  centreZMm: number
  thicknessMm: number
  minThicknessMm: number
  pitchMm: number
  curve: ThicknessCurve
  sampler: Sampler
  areaWidthMm: number
  areaHeightMm: number
  inPicture: (x: number, y: number) => boolean
  isCancelled: () => boolean
}

// A flat rectangular slab standing upright and facing the viewer (-Y): relief where `inPicture` is
// true, full thickness everywhere else. Closed by construction (shared vertices, no booleans); the
// outline is cut out of it afterwards. Slab space: x right, y up; world: (x, T/2 - t, centreZ + y).
function buildSlab(input: SlabInput): { positions: Float32Array; indices: Uint32Array } {
  const { widthMm: W, heightMm: H, thicknessMm: T } = input
  const cols = Math.max(2, Math.round(W / input.pitchMm) + 1)
  const rows = Math.max(2, Math.round(H / input.pitchMm) + 1)
  const dx = W / (cols - 1)
  const dy = H / (rows - 1)
  const cz = input.centreZMm
  const mesh = new MeshBuilder(cols * rows + 8, 2 * cols * rows + 16)
  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

  for (let j = 0; j < rows; j++) {
    if (j % CHECK_EVERY_ROWS === 0 && input.isCancelled()) throw new Cancelled('cancelled')
    const ys = H / 2 - j * dy
    for (let i = 0; i < cols; i++) {
      const xs = -W / 2 + i * dx
      let t = T
      if (input.inPicture(xs, ys)) {
        const u = clamp01((xs + input.areaWidthMm / 2) / input.areaWidthMm)
        const v = clamp01((input.areaHeightMm / 2 - ys) / input.areaHeightMm)
        t = thicknessFromDarkness(input.sampler.at(u, v), input.minThicknessMm, T, input.curve)
      }
      mesh.vertex(xs, T / 2 - t, cz + ys)
    }
  }
  const R = (i: number, j: number) => j * cols + i

  const backY = T / 2
  const btl = mesh.vertex(-W / 2, backY, cz + H / 2)
  const btr = mesh.vertex(W / 2, backY, cz + H / 2)
  const bbl = mesh.vertex(-W / 2, backY, cz - H / 2)
  const bbr = mesh.vertex(W / 2, backY, cz - H / 2)

  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = R(i, j)
      const b = R(i + 1, j)
      const c = R(i, j + 1)
      const d = R(i + 1, j + 1)
      mesh.tri(a, c, b, 0, -1, 0)
      mesh.tri(b, c, d, 0, -1, 0)
    }
  }
  mesh.tri(btl, btr, bbr, 0, 1, 0)
  mesh.tri(btl, bbr, bbl, 0, 1, 0)

  const top: number[] = []
  const bottom: number[] = []
  const left: number[] = []
  const right: number[] = []
  for (let i = 0; i < cols; i++) {
    top.push(R(i, 0))
    bottom.push(R(i, rows - 1))
  }
  for (let j = 0; j < rows; j++) {
    left.push(R(0, j))
    right.push(R(cols - 1, j))
  }
  mesh.strip(top, [btl, btr], 0, 0, 1)
  mesh.strip(bottom, [bbl, bbr], 0, 0, -1)
  mesh.strip(left, [btl, bbl], -1, 0, 0)
  mesh.strip(right, [btr, bbr], 1, 0, 0)
  return mesh.build()
}

// A 2D shape turned into a solid that fills the slab's depth and sits where the slab does:
// polygon x stays x, polygon y becomes the world height, and the depth runs along Y.
function extrudeAlongY(cs: CrossSection, scope: Scope, yBack: number, depth: number): Manifold {
  const up = scope.track(cs.extrude(depth))
  const turned = scope.track(up.rotate([90, 0, 0]))
  return scope.track(turned.translate([0, yBack, 0]))
}

// Ornament: a flat picture cut to an outline (round, hexagon, star or heart), with an optional
// hanging loop merged into the same solid. It prints lying flat, picture up.
export const generate: GenerateFn = async (ctx) => {
  const p = ctx.params
  const th = thicknessSettings(ctx)
  const warnings: string[] = []

  const size = num(p, 'diameterMm')
  const kind = (['round', 'hexagon', 'star', 'heart'].includes(choice(p, 'outline')) ? choice(p, 'outline') : 'round') as OutlineKind
  const withLoop = flag(p, 'hangLoop')
  const hole = num(p, 'hangHoleMm')

  const T = th.maxMm
  const tMin = Math.min(th.minMm, T - 0.2)
  const margin = th.marginMm

  const outline = outlineFor(kind, size)
  const bounds = boundsOf2(outline)
  const W = bounds.maxX - bounds.minX
  const H = bounds.maxY - bounds.minY
  const cz = H / 2 // the ornament's lowest point rests on z = 0

  // The picture fills the outline's bounding box, less the border; the outline then crops it.
  const areaW = Math.max(1, W - 2 * margin)
  const areaH = Math.max(1, H - 2 * margin)
  if (th.fit === 'cover' && croppedShare(ctx.thickness.width / ctx.thickness.height, areaW / areaH) > 0.4) {
    warnings.push('Your photo is much wider or taller than the ornament, so part of it is cropped. Crop it to a squarer shape to show more.')
  }
  const plan = planPitch(th.pitchMm, W * H, MAX_TRIANGLES)
  if (plan.lowered) warnings.push('The detail was lowered a little to keep this ornament quick to build.')

  ctx.onProgress(0.05, 'Shaping the outline')
  const wasm = await getManifold()
  const scope = new Scope()
  try {
    const shift = (poly: Pt[]) => poly.map(([x, y]) => [x, y + cz] as Pt)
    const outlineCs = scope.track(wasm.CrossSection.ofPolygons([shift(outline)]))

    // Picture area: the outline shrunk inwards by the border (round joins).
    const pictureCs = scope.track(outlineCs.offset(-margin, 'Round'))
    const pictureLoops = pictureCs.toPolygons().map((loop) => loop.map(([x, y]) => [x, y - cz] as Pt))
    if (pictureLoops.length === 0) warnings.push('The border covers the whole ornament, so no picture is shown. Make the border thinner.')

    ctx.onProgress(0.15, 'Building the picture')
    const slab = buildSlab({
      widthMm: W + 2 * SLAB_PAD_MM,
      heightMm: H + 2 * SLAB_PAD_MM,
      centreZMm: cz,
      thicknessMm: T,
      minThicknessMm: tMin,
      pitchMm: plan.pitchMm,
      curve: th.curve,
      sampler: makeSampler(ctx.thickness, areaW, areaH, th.fit),
      areaWidthMm: areaW,
      areaHeightMm: areaH,
      inPicture: (x, y) => insideLoops(x, y, pictureLoops),
      isCancelled: ctx.isCancelled,
    })

    ctx.onProgress(0.5, 'Cutting the outline')
    const slabSolid = scope.track(new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: slab.positions, triVerts: slab.indices })))
    if (slabSolid.status() !== 'NoError') throw new Error('The picture could not be made into a solid.')
    if (ctx.isCancelled()) throw new Cancelled('cancelled')

    // The cutter is much deeper than the slab, so its faces never touch the slab's.
    const cutter = extrudeAlongY(outlineCs, scope, 2 * T, 4 * T)
    let body = scope.track(slabSolid.intersect(cutter))

    if (withLoop) {
      ctx.onProgress(0.75, 'Adding the hanging loop')
      const loopWidth = hole + 2 * Math.max(MIN_LOOP_EDGE_MM, hole / 2)
      const span = topEdgeSpan(outline, loopWidth / 2)
      const ringY = span.highest + LOOP_GAP_MM + hole / 2
      const segments = circleSegments(loopWidth / 2)
      const tabBottom = span.lowest - margin - TAB_EXTRA_MM

      const ringDisc = scope.track(wasm.CrossSection.circle(loopWidth / 2, segments).translate([0, ringY + cz]))
      const tab = scope.track(
        scope.track(wasm.CrossSection.square([loopWidth, ringY - tabBottom], false)).translate([-loopWidth / 2, tabBottom + cz])
      )
      const holeCs = scope.track(wasm.CrossSection.circle(hole / 2, circleSegments(hole / 2)).translate([0, ringY + cz]))
      // The loop only adds material in the border band: the picture area is cut out of it.
      let loop2d: CrossSection = scope.track(ringDisc.add(tab))
      loop2d = scope.track(loop2d.subtract(holeCs))
      loop2d = scope.track(loop2d.subtract(pictureCs))
      const loopSolid = extrudeAlongY(loop2d, scope, T / 2, T)
      body = scope.track(body.add(loopSolid))
    }

    const raw = manifoldToMesh(body)
    const mesh = { positions: raw.positions, indices: removeSlivers(raw.positions, raw.indices) }
    if (mesh.indices.length === 0) throw new Error('The ornament came out empty. Try a larger size or a thinner border.')

    ctx.onProgress(1, 'Done')
    // Printed lying flat with the picture face up.
    return finish('ornament', [part('lithophane', mesh)], warnings, { lithophane: -90 })
  } finally {
    scope.dispose()
  }
}
