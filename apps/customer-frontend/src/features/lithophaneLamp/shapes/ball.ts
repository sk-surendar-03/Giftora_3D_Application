import type { Manifold } from 'manifold-3d'
import type { GenerateFn, LampPart, ShapeDefinition } from '../types'
import { MeshBuilder } from '../engine/meshBuilder'
import { getManifold, manifoldToMesh, Scope, Solids, type RawMesh } from '../engine/manifold'
import { fitBaseSettings, GROOVE_HALF_PLAY_MM, lampCutters } from '../engine/lampBase'
import { makeSampler, planPitch, thicknessFromDarkness, type Sampler } from '../engine/thickness'
import { baseSettings, choice, finish, flag, num, part, thicknessSettings } from './common'
import { collapseSlivers, lampBaseParams, lithophaneParams, num as numberParam, sel, tog } from './ballHeartKit'

// Ball lamp: a hollow sphere shell standing on its flat cut rim. The photo covers a band of
// latitudes on the outside; the rest of the shell is thin and plain so it glows evenly.

export const definition: ShapeDefinition = {
  id: 'ball',
  label: 'Ball lamp',
  description: 'A round lamp with the photo on the front or wrapped round it.',
  implemented: true,
  params: [
    numberParam('diameterMm', 'Diameter', 'size', 'mm', 60, 300, 1, 200, 'Outside diameter where the plastic is thickest'),
    numberParam('heightMm', 'Height from the cut to the top', 'size', 'mm', 40, 300, 1, 185),
    sel(
      'projection',
      'Photo on the ball',
      'shape',
      [
        ['front', 'Front window'],
        ['band', 'Wrap-around band'],
        ['conformal', 'Wrap-around, shape-true'],
      ],
      'front'
    ),
    numberParam('bandBottomDeg', 'Photo band: bottom', 'shape', '°', -80, 70, 1, -40, 'Latitude, 0 is the middle of the ball'),
    numberParam('bandTopDeg', 'Photo band: top', 'shape', '°', -70, 85, 1, 55),
    numberParam('wrapDeg', 'Wrap width', 'shape', '°', 60, 360, 5, 180, 'How far round the ball the photo reaches (wrap-around modes)'),
    numberParam('frontWidthDeg', 'Front window width', 'shape', '°', 30, 160, 5, 100),
    numberParam('blendPct', 'Edge correction', 'shape', '%', 0, 100, 5, 50, 'Higher keeps shapes truer towards the edges of the photo'),
    sel(
      'mount',
      'Mount',
      'base',
      [
        ['base', 'On a base with a light'],
        ['standalone', 'Standalone (rim only)'],
      ],
      'base'
    ),
    ...lampBaseParams(4, 30, 6),
    tog('cableHole', 'Cable hole at the back', 'opening', true, 'Standalone only'),
    ...lithophaneParams(),
  ],
}

const MAX_OUTER_TRIANGLES = 520_000
const MIN_INNER_RADIUS_MM = 10
const MIN_COLUMNS = 6
const MIN_BAND_HEIGHT_MM = 10
const MAX_BAND_TOP_RAD = (89 * Math.PI) / 180
const CABLE_HOLE_RADIUS_MM = 7.5
const CABLE_HOLE_HEIGHT_MM = 12
const D2R = Math.PI / 180
const TAU = 2 * Math.PI
const CHECK_EVERY_RINGS = 8

class Cancelled extends Error {}

interface Ring {
  ids: number[]
  ang: number[] // ascending longitudes from -PI, one per vertex
}

type Facing = 'out' | 'in' | 'down'

function ringAngles(n: number): number[] {
  const a = new Array<number>(n)
  for (let i = 0; i < n; i++) a[i] = -Math.PI + (TAU * i) / n
  return a
}

function addTriangle(mesh: MeshBuilder, a: number, b: number, c: number, facing: Facing, centreZ: number): void {
  if (facing === 'down') {
    mesh.tri(a, b, c, 0, 0, -1)
    return
  }
  const cx = (mesh.px(a) + mesh.px(b) + mesh.px(c)) / 3
  const cy = (mesh.py(a) + mesh.py(b) + mesh.py(c)) / 3
  const cz = (mesh.pz(a) + mesh.pz(b) + mesh.pz(c)) / 3 - centreZ
  if (facing === 'out') mesh.tri(a, b, c, cx, cy, cz)
  else mesh.tri(a, b, c, -cx, -cy, -cz)
}

// Fills the band between two closed rings that both start at the same longitude. The rings may
// have different numbers of vertices; the triangles always advance along whichever ring is behind.
function stitch(mesh: MeshBuilder, a: Ring, b: Ring, facing: Facing, centreZ: number): void {
  const na = a.ids.length
  const nb = b.ids.length
  let i = 0
  let k = 0
  while (i < na || k < nb) {
    const nextA = i < na ? (i + 1 < na ? a.ang[i + 1] : a.ang[0] + TAU) : Infinity
    const nextB = k < nb ? (k + 1 < nb ? b.ang[k + 1] : b.ang[0] + TAU) : Infinity
    if (nextA <= nextB) {
      addTriangle(mesh, a.ids[i % na], b.ids[k % nb], a.ids[(i + 1) % na], facing, centreZ)
      i++
    } else {
      addTriangle(mesh, a.ids[i % na], b.ids[k % nb], b.ids[(k + 1) % nb], facing, centreZ)
      k++
    }
  }
}

function fanToApex(mesh: MeshBuilder, ring: Ring, apex: number, facing: Facing, centreZ: number): void {
  const n = ring.ids.length
  for (let i = 0; i < n; i++) addTriangle(mesh, ring.ids[i], ring.ids[(i + 1) % n], apex, facing, centreZ)
}

// The boolean result as a plain mesh. manifoldToMesh also simplifies the surface, which is slow on a
// shell this dense and would flatten fine relief; the kernel's own output already has one vertex per
// position, so it is used as it is.
function plainMesh(solid: Manifold): RawMesh {
  const mesh = solid.getMesh()
  const stride = mesh.numProp
  const count = mesh.vertProperties.length / stride
  const positions = new Float32Array(count * 3)
  for (let v = 0; v < count; v++) {
    positions[v * 3] = mesh.vertProperties[v * stride]
    positions[v * 3 + 1] = mesh.vertProperties[v * stride + 1]
    positions[v * 3 + 2] = mesh.vertProperties[v * stride + 2]
  }
  return { positions, indices: Uint32Array.from(mesh.triVerts) }
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

interface PhotoMapping {
  // Darkness (0..1) of the photo at a point of the ball, or null where the photo does not reach.
  darknessAt(lambda: number, phi: number): number | null
}

interface MappingInput {
  projection: string
  rm: number
  phiB: number
  phiT: number
  aroundRad: number
  frontWidthRad: number
  blend: number
  sampler: (areaW: number, areaH: number) => Sampler
}

// Maps points of the sphere (longitude from the front, latitude from the equator) to the photo.
function buildMapping(input: MappingInput): { mapping: PhotoMapping; areaWidthMm: number; areaHeightMm: number } {
  const { rm, phiB, phiT, blend: b } = input
  const phiM = (phiB + phiT) / 2

  if (input.projection === 'band') {
    const even = (a: number) => {
      const m = Math.abs(a)
      const s = a < 0 ? -1 : 1
      const sn = m <= Math.PI / 2 ? Math.sin(m) : 1 + 0.05 * (m - Math.PI / 2)
      return (1 - b) * a + b * s * sn
    }
    const half = input.aroundRad / 2
    const top = even(phiT - phiM)
    const bottom = even(phiB - phiM)
    const areaWidthMm = 2 * rm * even(half)
    const areaHeightMm = rm * (top - bottom)
    const sampler = input.sampler(areaWidthMm, areaHeightMm)
    return {
      areaWidthMm,
      areaHeightMm,
      mapping: {
        darknessAt(lambda, phi) {
          if (Math.abs(lambda) > half || phi < phiB || phi > phiT) return null
          const u = even(lambda) / even(half) / 2 + 0.5
          const v = (top - even(phi - phiM)) / (top - bottom)
          return sampler.at(clamp(u, 0, 1), clamp(v, 0, 1))
        },
      },
    }
  }

  if (input.projection === 'conformal') {
    const merc = (phi: number) => Math.log(Math.tan(Math.PI / 4 + phi / 2))
    const half = input.aroundRad / 2
    const span = merc(phiT) - merc(phiB)
    const areaWidthMm = input.aroundRad * rm
    const areaHeightMm = rm * span
    const sampler = input.sampler(areaWidthMm, areaHeightMm)
    return {
      areaWidthMm,
      areaHeightMm,
      mapping: {
        darknessAt(lambda, phi) {
          if (Math.abs(lambda) > half || phi < phiB || phi > phiT) return null
          const u = lambda / input.aroundRad + 0.5
          const v = (merc(phiT) - merc(phi)) / span
          return sampler.at(clamp(u, 0, 1), clamp(v, 0, 1))
        },
      },
    }
  }

  // Front window: the photo is seen from straight ahead, centred on the middle of the band.
  // rho(c) is the distance from the middle of the photo for a point c radians away on the ball:
  // 0 blend is a straight-on view, 1 is the shape-true (stereographic) view.
  const rho = (c: number) => (1 - b) * Math.sin(Math.min(c, Math.PI / 2)) + b * 2 * Math.tan(c / 2)
  const halfW = input.frontWidthRad / 2
  const halfBand = (phiT - phiB) / 2
  const rhoW = rho(halfW)
  const rhoB = rho(halfBand)
  const areaWidthMm = 2 * rm * rhoW
  const areaHeightMm = 2 * rm * rhoB
  const sampler = input.sampler(areaWidthMm, areaHeightMm)
  const maxC = Math.min(171 * D2R, 2 * halfW)
  const sinM = Math.sin(phiM)
  const cosM = Math.cos(phiM)
  return {
    areaWidthMm,
    areaHeightMm,
    mapping: {
      darknessAt(lambda, phi) {
        const sp = Math.sin(phi)
        const cp = Math.cos(phi)
        const cl = Math.cos(lambda)
        const c = Math.acos(clamp(sp * sinM + cp * cosM * cl, -1, 1))
        if (c > maxC) return null
        const ax = cp * Math.sin(lambda)
        const ay = cosM * sp - sinM * cp * cl
        const n = Math.hypot(ax, ay)
        const r = rho(c)
        const x = n > 1e-12 ? (r * ax) / n : 0
        const y = n > 1e-12 ? (r * ay) / n : 0
        const u = 0.5 + x / (2 * rhoW)
        const v = 0.5 - y / (2 * rhoB)
        if (u < 0 || u > 1 || v < 0 || v > 1) return null
        return sampler.at(u, v)
      },
    },
  }
}

export const generate: GenerateFn = async (ctx) => {
  const p = ctx.params
  const th = thicknessSettings(ctx)
  const warnings: string[] = []
  const g = GROOVE_HALF_PLAY_MM

  const Ro = num(p, 'diameterMm') / 2
  let T = th.maxMm
  if (Ro - T < MIN_INNER_RADIUS_MM) {
    T = Math.max(1, Ro - MIN_INNER_RADIUS_MM)
    warnings.push('The wall was made thinner so the ball has room inside.')
  }
  const tMin = Math.min(th.minMm, T - 0.2)
  const Ri = Ro - T
  const Rm = Ri + T / 2
  const margin = th.marginMm

  // Height of the ball's centre above the flat cut.
  const wantedC = num(p, 'heightMm') - Ro
  const c = clamp(wantedC, 5, Ri - 10)
  if (Math.abs(c - wantedC) > 0.01) warnings.push('The height was adjusted so the ball keeps a workable opening at the bottom.')

  const phiO0 = -Math.asin(c / Ro) // latitude where the outer sphere meets the cut plane
  const phiI0 = -Math.asin(c / Ri) // the same for the inner sphere
  const horizOuter = Math.sqrt(Ro * Ro - c * c)

  // Photo band, kept clear of the rim and the pole and at least 10 mm tall.
  const rimTop = phiO0 + (margin + 0.5) / Rm
  const minBand = MIN_BAND_HEIGHT_MM / Rm
  let phiB = Math.max(num(p, 'bandBottomDeg') * D2R, rimTop)
  let phiT = Math.min(num(p, 'bandTopDeg') * D2R, MAX_BAND_TOP_RAD)
  if (phiT - phiB < minBand) {
    phiT = Math.min(MAX_BAND_TOP_RAD, phiB + minBand)
    if (phiT - phiB < minBand) phiB = phiT - minBand
    warnings.push('The photo band was adjusted so it is tall enough and clear of the rim.')
  }

  const projection = choice(p, 'projection') || 'front'
  const { mapping } = buildMapping({
    projection,
    rm: Rm,
    phiB,
    phiT,
    aroundRad: num(p, 'wrapDeg') * D2R,
    frontWidthRad: num(p, 'frontWidthDeg') * D2R,
    blend: clamp(num(p, 'blendPct') / 100, 0, 1),
    sampler: (w, h) => makeSampler(ctx.thickness, w, h, th.fit),
  })

  // Row layout of the outer surface: rows are `pitch` apart along the wall; the last row stops half
  // a row short of the pole and a single apex vertex closes the cap.
  const zoneArea = TAU * Rm * Rm * (1 - Math.sin(phiO0))
  const plan = planPitch(th.pitchMm, zoneArea, MAX_OUTER_TRIANGLES)
  if (plan.lowered) warnings.push('The detail was lowered a little to keep this lamp quick to build.')
  const pitch = plan.pitchMm
  const span = Math.PI / 2 - phiO0
  const rows = Math.max(6, Math.round(span / (pitch / Rm)))
  const dPhi = span / (rows - 0.5)

  const mesh = new MeshBuilder(400_000, 800_000)
  const outer: Ring[] = []
  ctx.onProgress(0.05, 'Wrapping the photo round the ball')

  for (let j = 0; j < rows; j++) {
    if (j % CHECK_EVERY_RINGS === 0 && ctx.isCancelled()) throw new Cancelled('cancelled')
    const phi = j === 0 ? phiO0 : phiO0 + j * dPhi
    const circumference = j === 0 ? TAU * horizOuter : TAU * Rm * Math.cos(phi)
    const n = Math.max(MIN_COLUMNS, Math.round(circumference / pitch))
    const ang = ringAngles(n)
    const ids: number[] = []
    const rimRow = j === 0 || (phi - phiO0) * Rm <= margin
    const cp = Math.cos(phi)
    const sp = Math.sin(phi)
    for (let i = 0; i < n; i++) {
      const lambda = ang[i]
      let t = T
      if (!rimRow) {
        const dark = mapping.darknessAt(lambda, phi)
        t = dark === null ? tMin : thicknessFromDarkness(dark, tMin, T, th.curve)
      }
      if (j === 0) {
        ids.push(mesh.vertex(horizOuter * Math.sin(lambda), -horizOuter * Math.cos(lambda), 0))
      } else {
        const r = Ri + t
        ids.push(mesh.vertex(r * cp * Math.sin(lambda), -r * cp * Math.cos(lambda), c + r * sp))
      }
    }
    outer.push({ ids, ang })
  }
  for (let j = 0; j < rows - 1; j++) stitch(mesh, outer[j], outer[j + 1], 'out', c)
  const outerApex = mesh.vertex(0, 0, c + Ri + tMin)
  fanToApex(mesh, outer[rows - 1], outerApex, 'out', c)

  // Inner surface: a plain sphere, built coarser than the relief.
  ctx.onProgress(0.5, 'Closing the inside')
  const pitchIn = Math.max(2, pitch * 2.5)
  const spanIn = Math.PI / 2 - phiI0
  const rowsIn = Math.max(8, Math.round(spanIn / (pitchIn / Ri)))
  const dPhiIn = spanIn / (rowsIn - 0.5)
  const inner: Ring[] = []
  for (let j = 0; j < rowsIn; j++) {
    const phi = j === 0 ? phiI0 : phiI0 + j * dPhiIn
    const cp = Math.cos(phi)
    const sp = Math.sin(phi)
    const n = Math.max(MIN_COLUMNS, Math.round((TAU * Ri * cp) / pitchIn))
    const ang = ringAngles(n)
    const ids: number[] = []
    for (let i = 0; i < n; i++) {
      const lambda = ang[i]
      ids.push(mesh.vertex(Ri * cp * Math.sin(lambda), -Ri * cp * Math.cos(lambda), j === 0 ? 0 : c + Ri * sp))
    }
    inner.push({ ids, ang })
  }
  for (let j = 0; j < rowsIn - 1; j++) stitch(mesh, inner[j], inner[j + 1], 'in', c)
  const innerApex = mesh.vertex(0, 0, c + Ri)
  fanToApex(mesh, inner[rowsIn - 1], innerApex, 'in', c)

  // The flat rim at the cut joins the two surfaces.
  stitch(mesh, outer[0], inner[0], 'down', c)

  let shell: RawMesh = mesh.build()

  const withBase = choice(p, 'mount') !== 'standalone'
  const cableHole = !withBase && flag(p, 'cableHole')
  const parts: LampPart[] = []
  let zShift = 0
  let cfg: ReturnType<typeof fitBaseSettings> | null = null
  if (withBase) {
    cfg = fitBaseSettings(baseSettings(p), Math.sqrt(Ri * Ri - c * c) - g - 2)
    warnings.push(...cfg.warnings)
    zShift = cfg.settings.baseHeightMm - cfg.settings.grooveDepthMm
  }

  if (cableHole || withBase) {
    ctx.onProgress(0.7, withBase ? 'Building the base' : 'Cutting the cable hole')
    const wasm = await getManifold()
    const scope = new Scope()
    try {
      const solids = new Solids(wasm, scope)
      if (cableHole) {
        const meshIn = new wasm.Mesh({ numProp: 3, vertProperties: shell.positions, triVerts: shell.indices })
        const solid = scope.track(new wasm.Manifold(meshIn))
        if (solid.status() !== 'NoError') throw new Error('The ball could not be prepared for the cable hole.')
        const cutter = solids.cylinderY(0, CABLE_HOLE_HEIGHT_MM, CABLE_HOLE_RADIUS_MM, 0, Ro + 5)
        shell = collapseSlivers(plainMesh(solids.subtract(solid, cutter)))
      }
      if (cfg) {
        const rhoInner0 = Math.sqrt(Ri * Ri - c * c)
        const s = cfg.settings
        const depth = s.grooveDepthMm
        // The ball flares outwards above the cut, so the groove is sized for the widest part inside it.
        const reach = Math.sqrt(Math.max(0, Ro * Ro - (depth - c) * (depth - c)))
        const grooveOuter = reach + g
        const grooveInner = rhoInner0 - g
        const baseRadius = grooveOuter + s.baseRimMm
        const top = s.baseHeightMm
        const disc = solids.cylinder(0, 0, baseRadius, 0, top)
        const outerCut = solids.cylinder(0, 0, grooveOuter, top - depth, top + 1)
        const innerCut = solids.cylinder(0, 0, grooveInner, top - depth - 1, top + 2)
        const groove = solids.subtract(outerCut, innerCut)
        const base = solids.cut(disc, [groove, ...lampCutters(solids, s, 0, 0, baseRadius)])
        parts.push(part('base', manifoldToMesh(base)))
      }
    } finally {
      scope.dispose()
    }
  }

  if (zShift !== 0) {
    const pos = shell.positions
    for (let i = 2; i < pos.length; i += 3) pos[i] += zShift
  }
  parts.unshift(part('lithophane', shell))

  ctx.onProgress(1, 'Done')
  // The ball prints upright on its cut rim; the base prints as built.
  return finish('ball', parts, warnings)
}
