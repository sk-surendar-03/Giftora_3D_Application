import { MeshBuilder } from './meshBuilder'
import { thicknessFromDarkness, type Sampler, type ThicknessCurve } from './thickness'

// Lithophane panels are built directly from the height grid with no boolean operations, so a
// panel with hundreds of thousands of triangles builds in milliseconds and is closed by
// construction: every vertex of the relief surface is shared with its neighbours, and the
// back and the side walls reuse the relief's boundary vertices.

const EPS = 1e-6
const CHECK_EVERY_ROWS = 32

export interface PanelResult {
  positions: Float32Array
  indices: Uint32Array
  columns: number
  rows: number
  pitchXMm: number
  pitchYMm: number
}

interface CommonInput {
  thicknessMm: number // T: full thickness, also the thickness of the border
  minThicknessMm: number
  marginMm: number // border around the picture area, always full thickness
  pitchMm: number
  curve: ThicknessCurve
  sampler: Sampler
  isCancelled: () => boolean
}

class Cancelled extends Error {}

function throwIfCancelled(isCancelled: () => boolean) {
  if (isCancelled()) throw new Cancelled('cancelled')
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

export interface FlatPanelInput extends CommonInput {
  widthMm: number
  heightMm: number
  // World placement: the panel stands upright facing the viewer at -Y.
  // world x = slot x, world y = centreYMm - slot z, world z = centreZMm + slot y.
  centreYMm: number
  centreZMm: number
}

export function buildFlatPanel(input: FlatPanelInput): PanelResult {
  const { widthMm: W, heightMm: H, thicknessMm: T, minThicknessMm: tMin, marginMm: margin } = input
  const cols = Math.max(2, Math.round(W / input.pitchMm) + 1)
  const rows = Math.max(2, Math.round(H / input.pitchMm) + 1)
  const dx = W / (cols - 1)
  const dy = H / (rows - 1)
  const areaW = Math.max(1, W - 2 * margin)
  const areaH = Math.max(1, H - 2 * margin)

  const mesh = new MeshBuilder(cols * rows + 8, 2 * cols * rows + 16)
  const { centreYMm: cy, centreZMm: cz } = input

  // Relief vertices, row by row: index = j * cols + i.
  for (let j = 0; j < rows; j++) {
    if (j % CHECK_EVERY_ROWS === 0) throwIfCancelled(input.isCancelled)
    const ys = H / 2 - j * dy
    const insideY = Math.abs(ys) <= areaH / 2 + EPS
    const v = clamp01((areaH / 2 - ys) / areaH)
    for (let i = 0; i < cols; i++) {
      const xs = -W / 2 + i * dx
      let t = T
      if (insideY && Math.abs(xs) <= areaW / 2 + EPS) {
        const u = clamp01((xs + areaW / 2) / areaW)
        t = thicknessFromDarkness(input.sampler.at(u, v), tMin, T, input.curve)
      }
      const zs = -T / 2 + t
      mesh.vertex(xs, cy - zs, cz + ys)
    }
  }
  const R = (i: number, j: number) => j * cols + i

  // Back corners (slot z = -T/2).
  const backY = cy + T / 2
  const btl = mesh.vertex(-W / 2, backY, cz + H / 2)
  const btr = mesh.vertex(W / 2, backY, cz + H / 2)
  const bbl = mesh.vertex(-W / 2, backY, cz - H / 2)
  const bbr = mesh.vertex(W / 2, backY, cz - H / 2)

  // Relief cells face the viewer (-Y).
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

  // Flat back.
  mesh.tri(btl, btr, bbr, 0, 1, 0)
  mesh.tri(btl, bbr, bbl, 0, 1, 0)

  // Side walls: each fans the relief's boundary chain across the two back corners.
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

  const built = mesh.build()
  return { ...built, columns: cols, rows, pitchXMm: dx, pitchYMm: dy }
}

export interface WrappedPanelInput extends CommonInput {
  mode: 'tube' | 'arc'
  backRadiusMm: number // Ri: radius of the plain inner face
  heightMm: number
  zTopMm: number
  // tube only: pictures side by side round the tube (the first centred on the front)
  stripCount?: number
  // arc only: half of the angle the panel spans, in radians (angle measured from the front, -Y)
  halfAngleRad?: number
}

// A panel bent round a vertical axis through the origin. The viewer is at -Y, angle 0 faces the
// viewer and angle grows towards +X. The relief faces outwards; the plain back is the inner face.
//   tube: the picture wraps once round, first and last columns coincide (no seam vertices are
//         duplicated), the top and bottom are closed by flat rings.
//   arc:  an open strip with flat end walls.
export function buildWrappedPanel(input: WrappedPanelInput): PanelResult {
  const { backRadiusMm: Ri, thicknessMm: T, heightMm: H, zTopMm: zTop, minThicknessMm: tMin, marginMm: margin } = input
  const Rm = Ri + T / 2
  const tube = input.mode === 'tube'

  let cols: number
  let angle0: number
  let dTheta: number
  let areaW: number
  if (tube) {
    cols = Math.max(12, Math.round((2 * Math.PI * Rm) / input.pitchMm))
    angle0 = -Math.PI
    dTheta = (2 * Math.PI) / cols
    areaW = 2 * Math.PI * Rm
  } else {
    const half = input.halfAngleRad ?? Math.PI / 4
    const arcWidth = 2 * half * Rm
    cols = Math.max(2, Math.round(arcWidth / input.pitchMm) + 1)
    angle0 = -half
    dTheta = (2 * half) / (cols - 1)
    areaW = Math.max(1, arcWidth - 2 * margin)
  }
  const rows = Math.max(2, Math.round(H / input.pitchMm) + 1)
  const dz = H / (rows - 1)
  const areaH = Math.max(1, H - 2 * margin)
  const zMid = zTop - H / 2

  const mesh = new MeshBuilder(cols * rows + 2 * cols + 8, 2 * cols * rows + 4 * cols + 16)

  for (let j = 0; j < rows; j++) {
    if (j % CHECK_EVERY_ROWS === 0) throwIfCancelled(input.isCancelled)
    const z = zTop - j * dz
    const insideY = Math.abs(z - zMid) <= areaH / 2 + EPS
    const v = clamp01((zTop - margin - z) / areaH)
    for (let i = 0; i < cols; i++) {
      const theta = angle0 + i * dTheta
      let t = T
      if (insideY) {
        if (tube) {
          const n = input.stripCount ?? 1
          const us = (((i / cols - 0.5) * n + 0.5) % 1 + 1) % 1
          t = thicknessFromDarkness(input.sampler.at(us, v), tMin, T, input.curve)
        } else {
          const s = Rm * theta
          if (Math.abs(s) <= areaW / 2 + EPS) {
            t = thicknessFromDarkness(input.sampler.at(clamp01((s + areaW / 2) / areaW), v), tMin, T, input.curve)
          }
        }
      }
      const r = Ri + t
      mesh.vertex(r * Math.sin(theta), -r * Math.cos(theta), z)
    }
  }
  const R = (i: number, j: number) => j * cols + i

  // Inner (plain) face: only its top and bottom rows exist, it is a ruled surface.
  const innerTop: number[] = []
  const innerBottom: number[] = []
  for (let i = 0; i < cols; i++) {
    const theta = angle0 + i * dTheta
    innerTop.push(mesh.vertex(Ri * Math.sin(theta), -Ri * Math.cos(theta), zTop))
  }
  for (let i = 0; i < cols; i++) {
    const theta = angle0 + i * dTheta
    innerBottom.push(mesh.vertex(Ri * Math.sin(theta), -Ri * Math.cos(theta), zTop - H))
  }

  const lastCell = tube ? cols : cols - 1
  for (let i = 0; i < lastCell; i++) {
    const ip = tube ? (i + 1) % cols : i + 1
    const thetaC = angle0 + (i + 0.5) * dTheta
    const hx = Math.sin(thetaC)
    const hy = -Math.cos(thetaC)

    for (let j = 0; j < rows - 1; j++) {
      const a = R(i, j)
      const b = R(ip, j)
      const c = R(i, j + 1)
      const d = R(ip, j + 1)
      mesh.tri(a, c, b, hx, hy, 0)
      mesh.tri(b, c, d, hx, hy, 0)
    }

    // Flat rings (tube) or strips (arc) closing the top and bottom edge.
    mesh.quad(R(i, 0), R(ip, 0), innerTop[ip], innerTop[i], 0, 0, 1)
    mesh.quad(R(i, rows - 1), R(ip, rows - 1), innerBottom[ip], innerBottom[i], 0, 0, -1)

    // Inner face faces the axis.
    mesh.quad(innerTop[i], innerTop[ip], innerBottom[ip], innerBottom[i], -hx, -hy, 0)
  }

  if (!tube) {
    const left: number[] = []
    const right: number[] = []
    for (let j = 0; j < rows; j++) {
      left.push(R(0, j))
      right.push(R(cols - 1, j))
    }
    const t0 = angle0
    const t1 = angle0 + (cols - 1) * dTheta
    mesh.strip(left, [innerTop[0], innerBottom[0]], -Math.cos(t0), -Math.sin(t0), 0)
    mesh.strip(right, [innerTop[cols - 1], innerBottom[cols - 1]], Math.cos(t1), Math.sin(t1), 0)
  }

  const built = mesh.build()
  return { ...built, columns: cols, rows, pitchXMm: Rm * dTheta, pitchYMm: dz }
}

export interface DiscPanelInput extends CommonInput {
  radiusMm: number
  zBackMm: number // the flat back; the relief faces up (+Z), the picture's top towards +Y
}

// A round lithophane lying flat: polar grid (one centre vertex, rings of equal angular steps),
// built without booleans like the other panels, so it is closed by construction. The outer
// `marginMm` band is full thickness.
export function buildDiscPanel(input: DiscPanelInput): PanelResult {
  const R = input.radiusMm
  const { thicknessMm: T, minThicknessMm: tMin, marginMm: margin, zBackMm: z0 } = input
  const rings = Math.max(4, Math.round(R / input.pitchMm))
  const dr = R / rings
  // Angular steps per ring: 6 at the centre, doubling as the rings grow, so no triangle gets thin.
  const counts: number[] = []
  for (let k = 1; k <= rings; k++) {
    const want = (2 * Math.PI * k * dr) / input.pitchMm
    let c = counts.length ? counts[counts.length - 1] : 6
    while (c < want) c *= 2
    counts.push(c)
  }
  const segs = counts[rings - 1]
  const mesh = new MeshBuilder(counts.reduce((x, c) => x + c, 0) * 2 + 8, 4 * counts.reduce((x, c) => x + c, 0) + 4 * segs + 16)
  const cell = (x: number, y: number, r: number) => {
    if (r > R - margin) return T
    const d = input.sampler.at(clamp01(x / (2 * R) + 0.5), clamp01(0.5 - y / (2 * R)))
    return thicknessFromDarkness(d, tMin, T, input.curve)
  }
  const centre = mesh.vertex(0, 0, z0 + cell(0, 0, 0))
  const ring: number[][] = []
  for (let k = 1; k <= rings; k++) {
    if (k % CHECK_EVERY_ROWS === 0) throwIfCancelled(input.isCancelled)
    const r = k * dr
    const n = counts[k - 1]
    const row: number[] = []
    for (let j = 0; j < n; j++) {
      const a = (2 * Math.PI * j) / n
      const x = r * Math.cos(a)
      const y = r * Math.sin(a)
      row.push(mesh.vertex(x, y, z0 + cell(x, y, r)))
    }
    ring.push(row)
  }
  for (let j = 0; j < counts[0]; j++) mesh.tri(centre, ring[0][j], ring[0][(j + 1) % counts[0]], 0, 0, 1)
  for (let k = 0; k < rings - 1; k++) {
    const na = counts[k]
    const nb = counts[k + 1]
    for (let j = 0; j < na; j++) {
      const i0 = ring[k][j]
      const i1 = ring[k][(j + 1) % na]
      if (nb === na) {
        const c = ring[k + 1][j]
        const d = ring[k + 1][(j + 1) % nb]
        mesh.tri(i0, c, i1, 0, 0, 1)
        mesh.tri(i1, c, d, 0, 0, 1)
      } else {
        const o0 = ring[k + 1][2 * j]
        const o1 = ring[k + 1][2 * j + 1]
        const o2 = ring[k + 1][(2 * j + 2) % nb]
        mesh.tri(i0, o0, o1, 0, 0, 1)
        mesh.tri(i0, o1, i1, 0, 0, 1)
        mesh.tri(i1, o1, o2, 0, 0, 1)
      }
    }
  }
  // Flat back: its own ring of vertices (shares nothing with the relief but the wall).
  const back: number[] = []
  const backCentre = mesh.vertex(0, 0, z0)
  for (let j = 0; j < segs; j++) {
    const a = (2 * Math.PI * j) / segs
    back.push(mesh.vertex(R * Math.cos(a), R * Math.sin(a), z0))
  }
  const edge = ring[rings - 1]
  for (let j = 0; j < segs; j++) {
    const j1 = (j + 1) % segs
    mesh.tri(backCentre, back[j], back[j1], 0, 0, -1)
    // outer wall, outward
    const mx = Math.cos((2 * Math.PI * (j + 0.5)) / segs)
    const my = Math.sin((2 * Math.PI * (j + 0.5)) / segs)
    mesh.tri(edge[j], back[j], back[j1], mx, my, 0)
    mesh.tri(edge[j], back[j1], edge[j1], mx, my, 0)
  }
  const built = mesh.build()
  return { ...built, columns: segs, rows: rings, pitchXMm: dr, pitchYMm: dr }
}
