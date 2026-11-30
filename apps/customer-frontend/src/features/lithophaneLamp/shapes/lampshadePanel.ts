import { MeshBuilder } from '../engine/meshBuilder'
import { thicknessFromDarkness, type Sampler, type ThicknessCurve } from '../engine/thickness'

// A lithophane wrapped once round a cone (or a cylinder when both radii are equal), built straight
// from the height grid with no boolean operations. The shade stands on its wide or narrow end with
// the axis through the origin; the viewer is at -Y and angle 0 faces the viewer, like the cylinder.
//
// Maths (radii are horizontal, z is up, `slope` = change of outer radius per mm of height):
//   outer radius at height z   Ro(z) = bottomR + slope * (z - zBottom)
//   slant factor               s = sqrt(1 + slope^2)
//   inner (plain) radius       Ri(z) = Ro(z) - T * s      (the wall is T thick at right angles)
//   relief at thickness t      r = Ri(z) + t * s          (same height, so the picture's rows stay
//                              evenly spaced; the distance to the inner wall is exactly t)
// Rows are evenly spaced in height, so along the slanted surface they are `s` times further apart.

const EPS = 1e-6
const CHECK_EVERY_ROWS = 32

class Cancelled extends Error {}

export interface ConePanelInput {
  topRadiusMm: number // outer radius at the top edge
  bottomRadiusMm: number // outer radius at the bottom edge
  heightMm: number
  zTopMm: number
  thicknessMm: number // T, measured at right angles to the wall; also the thickness of the border
  minThicknessMm: number
  marginMm: number // solid border (along the slant) at the top and bottom edge
  pitchMm: number
  curve: ThicknessCurve
  sampler: Sampler
  isCancelled: () => boolean
  // Optional inward flange at the top edge, for hanging the shade from a spider.
  rim?: { widthMm: number; thicknessMm: number }
}

export interface ConeGeometry {
  slope: number
  s: number
  outerRadiusAt(z: number): number
  innerRadiusAt(z: number): number
}

export function coneGeometry(
  topRadiusMm: number,
  bottomRadiusMm: number,
  heightMm: number,
  zBottomMm: number,
  thicknessMm: number
): ConeGeometry {
  const slope = (topRadiusMm - bottomRadiusMm) / heightMm
  const s = Math.sqrt(1 + slope * slope)
  const outerRadiusAt = (z: number) => bottomRadiusMm + slope * (z - zBottomMm)
  return { slope, s, outerRadiusAt, innerRadiusAt: (z: number) => outerRadiusAt(z) - thicknessMm * s }
}

export interface ConePanelResult {
  positions: Float32Array
  indices: Uint32Array
  columns: number
  rows: number
  slantMm: number
  pictureWidthMm: number // circumference at the middle of the wall, half way up
  pitchAroundMm: number // arc length between two columns at mid-wall, half way up
  pitchSlantMm: number // distance between two rows along the slanted surface
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

export function buildConePanel(input: ConePanelInput): ConePanelResult {
  const { topRadiusMm: Rt, bottomRadiusMm: Rb, heightMm: H, zTopMm: zTop, thicknessMm: T } = input
  const zBot = zTop - H
  const cone = coneGeometry(Rt, Rb, H, zBot, T)
  const { slope, s } = cone
  const zMid = zTop - H / 2
  const midWallRadius = cone.outerRadiusAt(zMid) - (T * s) / 2
  const pictureWidth = 2 * Math.PI * midWallRadius
  const slant = H * s

  const cols = Math.max(12, Math.round(pictureWidth / input.pitchMm))
  const rows = Math.max(2, Math.round(slant / input.pitchMm) + 1)
  const dTheta = (2 * Math.PI) / cols
  const dz = H / (rows - 1)
  const areaH = Math.max(1, slant - 2 * input.marginMm)

  const mesh = new MeshBuilder(cols * rows + 6 * cols + 8, 2 * cols * rows + 10 * cols + 16)

  // Relief vertices, row by row (index = j * cols + i). The first and last column are the same
  // column, so the picture closes on itself with no duplicated seam vertices.
  for (let j = 0; j < rows; j++) {
    if (j % CHECK_EVERY_ROWS === 0 && input.isCancelled()) throw new Cancelled('cancelled')
    const z = zTop - j * dz
    const along = j * dz * s // distance from the top edge along the slanted surface
    const inside = along >= input.marginMm - EPS && along <= slant - input.marginMm + EPS
    const v = clamp01((along - input.marginMm) / areaH)
    const inner = cone.innerRadiusAt(z)
    for (let i = 0; i < cols; i++) {
      const theta = -Math.PI + i * dTheta
      let t = T
      if (inside) t = thicknessFromDarkness(input.sampler.at(i / cols, v), input.minThicknessMm, T, input.curve)
      const r = inner + t * s
      mesh.vertex(r * Math.sin(theta), -r * Math.cos(theta), z)
    }
  }
  const R = (i: number, j: number) => j * cols + i

  const ring = (radius: number, z: number): number[] => {
    const out: number[] = []
    for (let i = 0; i < cols; i++) {
      const theta = -Math.PI + i * dTheta
      out.push(mesh.vertex(radius * Math.sin(theta), -radius * Math.cos(theta), z))
    }
    return out
  }

  const rim = input.rim
  const innerBottom = ring(cone.innerRadiusAt(zBot), zBot)
  let innerTop: number[]
  let rimTopInner: number[] | null = null
  let rimBottomInner: number[] | null = null
  if (rim) {
    const zRim = zTop - rim.thicknessMm
    const rimRadius = cone.innerRadiusAt(zTop) - rim.widthMm
    rimTopInner = ring(rimRadius, zTop)
    rimBottomInner = ring(rimRadius, zRim)
    innerTop = ring(cone.innerRadiusAt(zRim), zRim)
  } else {
    innerTop = ring(cone.innerRadiusAt(zTop), zTop)
  }

  for (let i = 0; i < cols; i++) {
    const ip = (i + 1) % cols
    const thetaC = -Math.PI + (i + 0.5) * dTheta
    const hx = Math.sin(thetaC)
    const hy = -Math.cos(thetaC)

    // Relief cells face outwards (and slightly down on a cone that narrows upwards).
    for (let j = 0; j < rows - 1; j++) {
      const a = R(i, j)
      const b = R(ip, j)
      const c = R(i, j + 1)
      const d = R(ip, j + 1)
      mesh.tri(a, c, b, hx, hy, 0)
      mesh.tri(b, c, d, hx, hy, 0)
    }

    // Flat ring closing the bottom edge.
    mesh.quad(R(i, rows - 1), R(ip, rows - 1), innerBottom[ip], innerBottom[i], 0, 0, -1)

    if (rimTopInner && rimBottomInner) {
      // Top face of the rim, the rim's inner wall (facing the axis) and its underside.
      mesh.quad(R(i, 0), R(ip, 0), rimTopInner[ip], rimTopInner[i], 0, 0, 1)
      mesh.quad(rimTopInner[i], rimTopInner[ip], rimBottomInner[ip], rimBottomInner[i], -hx, -hy, 0)
      mesh.quad(rimBottomInner[i], rimBottomInner[ip], innerTop[ip], innerTop[i], 0, 0, -1)
    } else {
      mesh.quad(R(i, 0), R(ip, 0), innerTop[ip], innerTop[i], 0, 0, 1)
    }

    // Plain inner wall, facing the axis.
    mesh.quad(innerTop[i], innerTop[ip], innerBottom[ip], innerBottom[i], -hx, -hy, 0)
  }

  const built = mesh.build()
  return {
    ...built,
    columns: cols,
    rows,
    slantMm: slant,
    pictureWidthMm: pictureWidth,
    pitchAroundMm: pictureWidth / cols,
    pitchSlantMm: slant / (rows - 1),
  }
}
