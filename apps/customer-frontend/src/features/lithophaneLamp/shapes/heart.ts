import type { CrossSection, Manifold } from 'manifold-3d'
import type { GenerateFn, LampPart, ShapeDefinition } from '../types'
import { buildFlatPanel } from '../engine/panels'
import { getManifold, manifoldToMesh, roundedRectPoints, Scope, Solids } from '../engine/manifold'
import { fitBaseSettings, GROOVE_HALF_PLAY_MM, lampCutters } from '../engine/lampBase'
import { makeSampler, planPitch, type Sampler } from '../engine/thickness'
import { baseSettings, choice, finish, flag, num, part, thicknessSettings } from './common'
import { lampBaseParams, lithophaneParams, num as numberParam, sel, tog } from './ballHeartKit'

// Heart lamp: a flat lithophane cut to a heart outline with a solid border all the way round, and
// optionally a foot with a heart-shaped groove and a recess for a light.

export const definition: ShapeDefinition = {
  id: 'heart',
  label: 'Heart lamp',
  description: 'A heart-shaped lithophane with a solid edge, standing in a base with a light.',
  implemented: true,
  params: [
    numberParam('widthMm', 'Width', 'size', 'mm', 40, 300, 1, 120),
    numberParam('heightMm', 'Height', 'size', 'mm', 40, 300, 1, 110),
    numberParam('flatBottomMm', 'Flat bottom width', 'shape', 'mm', 0, 80, 1, 25, 'The point is cut flat so the heart can stand'),
    sel(
      'lighting',
      'Lighting',
      'base',
      [
        ['base', 'Base with a light'],
        ['plain', 'Picture only'],
      ],
      'base'
    ),
    tog('hangLoop', 'Hanging loop', 'shape', true, 'Only with "Picture only"'),
    numberParam('loopHoleMm', 'Loop hole', 'shape', 'mm', 2, 12, 0.5, 5),
    ...lampBaseParams(4),
    ...lithophaneParams(),
  ],
}

const MAX_TRIANGLES = 1_200_000
const OUTLINE_STEPS = 240
const UNIT_WIDTH = 32 // the classic heart curve is 32 units wide
const UNIT_WIDEST_Y = 4 // and widest at this height
const PANEL_OVERSIZE_MM = 0.6 // the relief is built a little larger than the outline, then cut to it
const FOOT_CORNER_MM = 4
const LAMP_WALL_MM = 2
const CIRCLE_SEGMENTS = 48

type Pt = [number, number]

interface Outline {
  points: Pt[] // counter-clockwise, centred on the middle of its bounding box (millimetres)
  bottomY: number
  topY: number
  widthAt(y: number): number
  topEdgeAt(x: number): number
}

function widthOfPolygon(poly: Pt[], y: number): number {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (a[1] === b[1]) continue
    if ((a[1] - y) * (b[1] - y) > 0) continue
    const x = a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])
    if (x < lo) lo = x
    if (x > hi) hi = x
  }
  return hi > lo ? hi - lo : 0
}

function topOfPolygon(poly: Pt[], x: number): number {
  let top = -Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (a[0] === b[0]) continue
    if ((a[0] - x) * (b[0] - x) > 0) continue
    const y = a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1])
    if (y > top) top = y
  }
  return top
}

// Keeps the part of the polygon at or above y = cut.
function clipAbove(poly: Pt[], cut: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const aIn = a[1] >= cut
    const bIn = b[1] >= cut
    if (aIn) out.push(a)
    if (aIn !== bIn) {
      const k = (cut - a[1]) / (b[1] - a[1])
      out.push([a[0] + k * (b[0] - a[0]), cut])
    }
  }
  return out
}

// The outline of the heart, built from the classic parametric heart curve, scaled to exactly
// widthMm by heightMm and with the bottom point cut flat to flatMm.
export function heartOutline(widthMm: number, heightMm: number, flatMm: number): Outline {
  const raw: Pt[] = []
  for (let k = 0; k < OUTLINE_STEPS; k++) {
    const t = (2 * Math.PI * k) / OUTLINE_STEPS
    raw.push([
      16 * Math.pow(Math.sin(t), 3),
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
    ])
  }
  const minY = Math.min(...raw.map((q) => q[1]))

  let poly = raw
  const wanted = Math.min((flatMm * UNIT_WIDTH) / widthMm, 0.85 * UNIT_WIDTH)
  if (flatMm > 0.05 && wanted > 0.05) {
    let lo = minY
    let hi = UNIT_WIDEST_Y
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2
      if (widthOfPolygon(raw, mid) < wanted) lo = mid
      else hi = mid
    }
    poly = clipAbove(raw, hi)
  }

  const yLo = Math.min(...poly.map((q) => q[1]))
  const yHi = Math.max(...poly.map((q) => q[1]))
  const xLo = Math.min(...poly.map((q) => q[0]))
  const xHi = Math.max(...poly.map((q) => q[0]))
  const sx = widthMm / (xHi - xLo)
  const sy = heightMm / (yHi - yLo)
  const cx = (xHi + xLo) / 2
  const cy = (yHi + yLo) / 2
  let pts: Pt[] = poly.map((q) => [(q[0] - cx) * sx, (q[1] - cy) * sy])

  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    area += a[0] * b[1] - b[0] * a[1]
  }
  if (area < 0) pts = pts.reverse()

  return {
    points: pts,
    bottomY: -heightMm / 2,
    topY: heightMm / 2,
    widthAt: (y) => widthOfPolygon(pts, y),
    topEdgeAt: (x) => topOfPolygon(pts, x),
  }
}

// Inside test and distance to the outline, used to keep the border band at full thickness.
function makeOutlineProbe(points: Pt[]) {
  const n = points.length
  const x0 = new Float64Array(n)
  const y0 = new Float64Array(n)
  const x1 = new Float64Array(n)
  const y1 = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    x0[i] = points[i][0]
    y0[i] = points[i][1]
    x1[i] = points[(i + 1) % n][0]
    y1[i] = points[(i + 1) % n][1]
  }
  return {
    inside(x: number, y: number): boolean {
      let crossings = 0
      for (let i = 0; i < n; i++) {
        if (y0[i] > y !== y1[i] > y) {
          const xi = x0[i] + ((y - y0[i]) / (y1[i] - y0[i])) * (x1[i] - x0[i])
          if (xi > x) crossings++
        }
      }
      return (crossings & 1) === 1
    },
    distance(x: number, y: number): number {
      let best = Infinity
      for (let i = 0; i < n; i++) {
        const dx = x1[i] - x0[i]
        const dy = y1[i] - y0[i]
        const len2 = dx * dx + dy * dy
        let k = len2 > 0 ? ((x - x0[i]) * dx + (y - y0[i]) * dy) / len2 : 0
        k = k < 0 ? 0 : k > 1 ? 1 : k
        const px = x0[i] + k * dx - x
        const py = y0[i] + k * dy - y
        const d2 = px * px + py * py
        if (d2 < best) best = d2
      }
      return Math.sqrt(best)
    },
  }
}

// Darkness 1 (full thickness) anywhere outside the heart's inner area, so the border band follows
// the outline; inside it the photo is used with square samples, so it is never stretched.
// (u, v) address the panel's picture area (panelW x panelH, centred panelCentreY above the heart's
// middle); the photo is placed on the heart's own picture area (photoW x photoH).
function borderedSampler(
  photo: Sampler,
  points: Pt[],
  photoW: number,
  photoH: number,
  marginMm: number,
  panelW: number,
  panelH: number,
  panelCentreY: number
): Sampler {
  const probe = makeOutlineProbe(points)
  return {
    at(u, v) {
      const x = (u - 0.5) * panelW
      const y = panelCentreY + (0.5 - v) * panelH
      if (!probe.inside(x, y) || probe.distance(x, y) < marginMm) return 1
      const pu = x / photoW + 0.5
      const pv = 0.5 - y / photoH
      if (pu < 0 || pu > 1 || pv < 0 || pv > 1) return 1
      return photo.at(pu, pv)
    },
  }
}

class Cancelled extends Error {}

export const generate: GenerateFn = async (ctx) => {
  const p = ctx.params
  const th = thicknessSettings(ctx)
  const warnings: string[] = []
  const g = GROOVE_HALF_PLAY_MM

  const W = num(p, 'widthMm')
  const H = num(p, 'heightMm')
  const T = th.maxMm
  const tMin = Math.min(th.minMm, T - 0.2)
  const margin = th.marginMm
  const outline = heartOutline(W, H, num(p, 'flatBottomMm'))

  const withBase = choice(p, 'lighting') !== 'plain'
  const withLoop = !withBase && flag(p, 'hangLoop')
  const baseFit = withBase ? fitBaseSettings(baseSettings(p), 100) : null
  if (baseFit) warnings.push(...baseFit.warnings)
  const standing = baseFit ? baseFit.settings.baseHeightMm - baseFit.settings.grooveDepthMm : 0
  const centreZ = standing - outline.bottomY

  // Hanging loop (flat shape, same thickness as the picture): a ring above the dip joined to the
  // heart by a tab. It is added to the outline the relief is cut to, so it is part of the same solid.
  const hole = num(p, 'loopHoleMm')
  const loopWidth = hole + 2 * Math.max(2.5, hole / 2)
  let loopLow = 0
  let loopRingY = 0
  let loopTop = outline.topY
  if (withLoop) {
    let hi = -Infinity
    let lo = Infinity
    for (let s = 0; s <= 40; s++) {
      const y = outline.topEdgeAt(-loopWidth / 2 + (loopWidth * s) / 40)
      if (y > hi) hi = y
      if (y < lo) lo = y
    }
    loopRingY = hi + 1 + hole / 2
    loopLow = lo - margin
    loopTop = loopRingY + loopWidth / 2
  }

  // The relief is built on a rectangle a little larger than everything it is cut to.
  const rectTop = Math.max(outline.topY, loopTop) + PANEL_OVERSIZE_MM
  const rectBottom = outline.bottomY - PANEL_OVERSIZE_MM
  const panelHeight = rectTop - rectBottom
  const panelCentreY = (rectTop + rectBottom) / 2
  const photoW = Math.max(1, W - 2 * margin)
  const photoH = Math.max(1, H - 2 * margin)
  const plan = planPitch(th.pitchMm, W * panelHeight, MAX_TRIANGLES)
  if (plan.lowered) warnings.push('The detail was lowered a little to keep this lamp quick to build.')

  ctx.onProgress(0.1, 'Building the picture')
  const photo = makeSampler(ctx.thickness, photoW, photoH, th.fit)
  const panel = buildFlatPanel({
    widthMm: W + 2 * PANEL_OVERSIZE_MM,
    heightMm: panelHeight,
    thicknessMm: T,
    minThicknessMm: tMin,
    marginMm: PANEL_OVERSIZE_MM,
    pitchMm: plan.pitchMm,
    curve: th.curve,
    sampler: borderedSampler(photo, outline.points, photoW, photoH, margin, W, panelHeight - 2 * PANEL_OVERSIZE_MM, panelCentreY),
    isCancelled: () => {
      if (ctx.isCancelled()) throw new Cancelled('cancelled')
      return false
    },
    centreYMm: 0,
    centreZMm: centreZ + panelCentreY,
  })

  ctx.onProgress(0.5, 'Cutting the heart')
  const wasm = await getManifold()
  const scope = new Scope()
  const parts: LampPart[] = []
  try {
    const solids = new Solids(wasm, scope)
    const track = <X extends { delete(): void }>(item: X): X => scope.track(item)

    // A flat outline extruded through the thickness of the lamp, standing in the XZ plane.
    const upright = (cs: CrossSection, thickness: number): Manifold => {
      const ext = track(wasm.Manifold.extrude(cs, thickness))
      const rot = track(ext.rotate([90, 0, 0]))
      return track(rot.translate([0, thickness / 2, centreZ]))
    }

    const relief = track(
      new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: panel.positions, triVerts: panel.indices }))
    )
    if (relief.status() !== 'NoError') throw new Error('The picture could not be prepared for cutting.')

    let cutShape = track(wasm.CrossSection.ofPolygons([outline.points]))
    if (withLoop) {
      ctx.onProgress(0.7, 'Adding the hanging loop')
      const disc = track(track(wasm.CrossSection.circle(loopWidth / 2, CIRCLE_SEGMENTS)).translate([0, loopRingY]))
      const tab = track(
        track(wasm.CrossSection.square([loopWidth, loopRingY - loopLow], false)).translate([-loopWidth / 2, loopLow])
      )
      const holeCs = track(track(wasm.CrossSection.circle(hole / 2, CIRCLE_SEGMENTS)).translate([0, loopRingY]))
      cutShape = track(track(track(cutShape.add(disc)).add(tab)).subtract(holeCs))
    }
    const lithophane: Manifold = solids.intersect(relief, upright(cutShape, T + 2))
    parts.push(part('lithophane', manifoldToMesh(lithophane)))

    if (baseFit) {
      ctx.onProgress(0.85, 'Building the base')
      const s = baseFit.settings
      const lampR = s.lampDiameterMm / 2
      const yFront = -(T / 2 + g + s.baseRimMm)
      const yLamp = T / 2 + g + LAMP_WALL_MM + lampR
      const yBack = yLamp + lampR + s.baseRimMm
      const grooveHalf = outline.widthAt(outline.bottomY + s.grooveDepthMm) / 2 + g
      const halfX = Math.max(grooveHalf, lampR) + s.baseRimMm
      const block = solids.prism(roundedRectPoints(-halfX, halfX, yFront, yBack, FOOT_CORNER_MM, 8), 0, s.baseHeightMm)
      const grooveOutline = track(
        track(wasm.CrossSection.ofPolygons([outline.points])).offset(g, 'Round', 2, CIRCLE_SEGMENTS)
      )
      const groove = upright(grooveOutline, T + 2 * g)
      const foot = solids.cut(block, [groove, ...lampCutters(solids, s, 0, yLamp, yBack)])
      parts.push(part('base', manifoldToMesh(foot)))
    }
  } finally {
    scope.dispose()
  }

  ctx.onProgress(1, 'Done')
  // The heart prints lying on its back with the picture facing up; the base prints as built.
  return finish('heart', parts, warnings, { lithophane: -90 })
}
