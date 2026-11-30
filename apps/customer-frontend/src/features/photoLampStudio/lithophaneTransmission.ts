// Pure helpers for the lithophane PREVIEW look. The printed geometry never depends on this file.

// Light absorption of the translucent plastic, per millimetre of thickness (Beer-Lambert: T = exp(-k * d)).
// ESTIMATE ONLY: NOT calibrated on a physical print of the real filament - see roadmap item 2.3.
export const LITHO_ABSORPTION_PER_MM = 1.5;

// Default relief range, matching the print settings defaults (brightest pixel / darkest pixel).
export const DEFAULT_MIN_THICKNESS_MM = 0.8;
export const DEFAULT_MAX_THICKNESS_MM = 3.2;

export const PREVIEW_TEXTURE_MAX_SIDE = 1024;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// The processed photo canvas stores the tone-adjusted brightness ("norm"). imageProcessor builds the
// thickness map as t = invertTones ? norm : 1 - norm, so brightness for light transmission (bright =
// thin = glows) is norm normally, and 1 - norm when tones are inverted.
export function brightnessFromSample(norm: number, invertTones: boolean): number {
  return clamp01(invertTones ? 1 - norm : norm);
}

// Plastic thickness in mm for a given transmission brightness (1 = brightest = thinnest).
export function thicknessFromBrightness(brightness: number, minMm: number, maxMm: number): number {
  return minMm + (1 - clamp01(brightness)) * (maxMm - minMm);
}

// Fraction of the LED light that gets through, normalised so the thinnest plastic transmits 1.
export function transmission(thicknessMm: number, minMm: number, k: number = LITHO_ABSORPTION_PER_MM): number {
  return Math.exp(-k * Math.max(0, thicknessMm - minMm));
}

export function transmissionForBrightness(
  brightness: number,
  minMm: number,
  maxMm: number,
  k: number = LITHO_ABSORPTION_PER_MM,
): number {
  return transmission(thicknessFromBrightness(brightness, minMm, maxMm), minMm, k);
}

interface AspectSettings {
  rotation?: number;
  cropAspect?: string;
}

// Mirrors the output aspect ratio logic of processImageForLithophane so the preview canvas has exactly
// the same shape as the thickness-map canvas, with the long side capped at maxSide pixels.
export function previewTextureSize(
  naturalWidth: number,
  naturalHeight: number,
  settings: AspectSettings,
  maxSide: number = PREVIEW_TEXTURE_MAX_SIDE,
): { width: number; height: number } {
  const rotated = settings.rotation === 90 || settings.rotation === 270;
  const sourceW = rotated ? naturalHeight : naturalWidth;
  const sourceH = rotated ? naturalWidth : naturalHeight;
  let aspect = sourceW / sourceH;
  switch (settings.cropAspect) {
    case '1:1':
      aspect = 1;
      break;
    case '4:3':
      aspect = 4 / 3;
      break;
    case '3:4':
      aspect = 3 / 4;
      break;
    case '16:9':
      aspect = 16 / 9;
      break;
    case '9:16':
      aspect = 9 / 16;
      break;
    default:
      break;
  }
  if (!Number.isFinite(aspect) || aspect <= 0) aspect = 1;
  if (aspect >= 1) {
    return { width: maxSide, height: Math.max(1, Math.round(maxSide / aspect)) };
  }
  return { width: Math.max(1, Math.round(maxSide * aspect)), height: maxSide };
}
