import type { ThicknessGrid } from '../types'

// Absorption of white PLA, per millimetre (natural-log units). An estimate, not calibrated on a
// physical print of the shop's filament: tune it against a real test print before promising looks.
export const ABSORPTION_PER_MM = 1.55

export type ThicknessCurve = 'light' | 'linear'
export type PhotoFit = 'cover' | 'contain'
export type Quality = 'preview' | 'draft' | 'normal' | 'fine'

export const QUALITY_PITCH_MM: Record<Quality, number> = {
  preview: 1.0,
  draft: 0.6,
  normal: 0.4,
  fine: 0.25,
}

export function pitchForQuality(quality: string): number {
  return QUALITY_PITCH_MM[quality as Quality] ?? QUALITY_PITCH_MM.normal
}

export function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

// Plastic thickness (mm) for one photo pixel.
//   darkness: 0 = brightest pixel (thin), 1 = darkest pixel (thick), as stored in ThicknessGrid.
// 'light' makes the light that gets through the plastic match the photo's own light using
// exponential absorption; 'linear' is a plain ramp between the two thicknesses.
export function thicknessFromDarkness(
  darkness: number,
  minMm: number,
  maxMm: number,
  curve: ThicknessCurve = 'light'
): number {
  if (!(maxMm > minMm)) return minMm
  const d = darkness < 0 ? 0 : darkness > 1 ? 1 : darkness
  if (curve === 'linear') return minMm + d * (maxMm - minMm)
  const brightness = 1 - d
  const y = srgbToLinear(brightness)
  const floor = Math.exp(-ABSORPTION_PER_MM * (maxMm - minMm))
  const t = minMm - Math.log(floor + (1 - floor) * y) / ABSORPTION_PER_MM
  return t < minMm ? minMm : t > maxMm ? maxMm : t
}

export interface Sampler {
  // u, v in 0..1 over the picture area (u left to right, v top to bottom); returns darkness 0..1.
  at(u: number, v: number): number
}

// Maps the photo onto a picture area with square samples, so the photo is never stretched.
//   cover:   the photo fills the area; the overflow is cropped away (centred).
//   contain: the whole photo fits inside the area; uncovered area counts as white (thin).
export function makeSampler(grid: ThicknessGrid, areaWidthMm: number, areaHeightMm: number, fit: PhotoFit): Sampler {
  const gw = grid.width
  const gh = grid.height
  const data = grid.data
  const areaAspect = areaWidthMm / areaHeightMm
  const gridAspect = gw / gh

  // Visible window in source pixel units: (x0, y0) top-left corner, (cw, ch) size.
  let cw: number
  let ch: number
  if (fit === 'cover') {
    if (gridAspect >= areaAspect) {
      ch = gh
      cw = gh * areaAspect
    } else {
      cw = gw
      ch = gw / areaAspect
    }
  } else if (gridAspect >= areaAspect) {
    cw = gw
    ch = gw / areaAspect
  } else {
    ch = gh
    cw = gh * areaAspect
  }
  const x0 = (gw - cw) / 2
  const y0 = (gh - ch) / 2

  const lookup = (x: number, y: number) => data[y * gw + x]

  return {
    at(u, v) {
      // Source position in pixel-centre coordinates.
      const sx = x0 + u * cw - 0.5
      const sy = y0 + v * ch - 0.5
      if (fit === 'contain' && (sx < -0.5 || sy < -0.5 || sx > gw - 0.5 || sy > gh - 0.5)) return 0
      const fx = sx < 0 ? 0 : sx > gw - 1 ? gw - 1 : sx
      const fy = sy < 0 ? 0 : sy > gh - 1 ? gh - 1 : sy
      const ix = Math.floor(fx)
      const iy = Math.floor(fy)
      const ix1 = ix + 1 < gw ? ix + 1 : ix
      const iy1 = iy + 1 < gh ? iy + 1 : iy
      const tx = fx - ix
      const ty = fy - iy
      const a = lookup(ix, iy) * (1 - tx) + lookup(ix1, iy) * tx
      const b = lookup(ix, iy1) * (1 - tx) + lookup(ix1, iy1) * tx
      return a * (1 - ty) + b * ty
    },
  }
}

export interface PitchPlan {
  pitchMm: number
  lowered: boolean
}

// Keeps the relief grid inside a triangle budget so the browser stays responsive.
// `cells` is the number of grid cells at the requested pitch for a pitch of 1 mm.
export function planPitch(requestedPitchMm: number, areaMm2: number, maxTriangles: number): PitchPlan {
  const estimate = (pitch: number) => (2 * areaMm2) / (pitch * pitch)
  if (estimate(requestedPitchMm) <= maxTriangles) return { pitchMm: requestedPitchMm, lowered: false }
  const pitch = Math.sqrt((2 * areaMm2) / maxTriangles)
  return { pitchMm: Number(pitch.toFixed(3)), lowered: true }
}
