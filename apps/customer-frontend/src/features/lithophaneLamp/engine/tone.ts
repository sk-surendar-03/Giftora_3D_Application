import type { CropAspect, ThicknessGrid, ToneSettings } from '../types'

export const DEFAULT_TONE: ToneSettings = {
  brightness: 0,
  contrast: 10,
  exposureStops: 0,
  gamma: 1,
  invert: false,
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)

// Rec. 709 luma from 0..255 channel values, returned 0..1.
export function lumaFromRgb(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

// Applies the tone controls to one luma value (0..1):
// exposure (stops, doubles or halves light) -> brightness (shift) -> contrast (about mid-grey)
// -> gamma -> optional invert. Result is clamped to 0..1.
export function applyTone(luma: number, tone: ToneSettings): number {
  let v = clamp01(luma) * Math.pow(2, tone.exposureStops)
  v += (tone.brightness / 100) * 0.5
  const c = tone.contrast * 2.55
  const factor = (259 * (c + 255)) / (255 * (259 - c))
  v = (v - 0.5) * factor + 0.5
  v = clamp01(v)
  const g = tone.gamma > 0 ? tone.gamma : 1
  v = Math.pow(v, 1 / g)
  v = clamp01(v)
  return tone.invert ? 1 - v : v
}

// Builds the thickness grid from RGBA pixels. Bright pixels become thin (0), dark pixels thick (1).
export function toThicknessGrid(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, tone: ToneSettings): ThicknessGrid {
  const data = new Float32Array(width * height)
  for (let i = 0; i < data.length; i++) {
    const o = i * 4
    const a = rgba[o + 3] / 255
    // Transparent pixels are treated as white paper (thin).
    const r = rgba[o] * a + 255 * (1 - a)
    const g = rgba[o + 1] * a + 255 * (1 - a)
    const b = rgba[o + 2] * a + 255 * (1 - a)
    data[i] = 1 - applyTone(lumaFromRgb(r, g, b), tone)
  }
  return { width, height, data }
}

// Greyscale preview pixels (RGBA) of what the lamp will show: same maths as the grid.
export function toPreviewPixels(rgba: Uint8ClampedArray | Uint8Array, tone: ToneSettings): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length)
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255
    const r = rgba[i] * a + 255 * (1 - a)
    const g = rgba[i + 1] * a + 255 * (1 - a)
    const b = rgba[i + 2] * a + 255 * (1 - a)
    const v = Math.round(applyTone(lumaFromRgb(r, g, b), tone) * 255)
    out[i] = v
    out[i + 1] = v
    out[i + 2] = v
    out[i + 3] = 255
  }
  return out
}

export function aspectValue(aspect: CropAspect, fallback: number): number {
  switch (aspect) {
    case '1:1':
      return 1
    case '4:3':
      return 4 / 3
    case '3:4':
      return 3 / 4
    case '16:9':
      return 16 / 9
    case '9:16':
      return 9 / 16
    default:
      return fallback
  }
}

// Output (width, height) of the cropped photo for a given source size, rotation and crop shape.
export function outputSize(
  srcW: number,
  srcH: number,
  rotationDeg: number,
  cropAspect: CropAspect,
  maxSide: number
): { width: number; height: number } {
  const quarter = Math.round(rotationDeg / 90) % 2 !== 0
  const w = quarter ? srcH : srcW
  const h = quarter ? srcW : srcH
  const aspect = aspectValue(cropAspect, w / h)
  const width = aspect >= 1 ? maxSide : Math.round(maxSide * aspect)
  const height = aspect >= 1 ? Math.round(maxSide / aspect) : maxSide
  return { width: Math.max(1, width), height: Math.max(1, height) }
}
