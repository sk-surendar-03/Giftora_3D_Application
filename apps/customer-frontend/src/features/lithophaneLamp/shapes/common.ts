import type { GenerateContext, LampPart, LampPartName, LampResult, LampShapeId, ParamValue } from '../types'
import { boundsOf } from '../engine/meshBuilder'
import type { RawMesh } from '../engine/manifold'
import { pitchForQuality, type PhotoFit, type ThicknessCurve } from '../engine/thickness'
import type { CableMode, LampBaseSettings } from '../engine/lampBase'

export function num(params: Record<string, ParamValue>, key: string): number {
  const v = params[key]
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Missing number: ${key}`)
  return v
}

export function flag(params: Record<string, ParamValue>, key: string): boolean {
  return params[key] === true
}

export function choice(params: Record<string, ParamValue>, key: string): string {
  const v = params[key]
  return typeof v === 'string' ? v : ''
}

export interface ThicknessSettings {
  maxMm: number // T
  minMm: number
  marginMm: number
  curve: ThicknessCurve
  fit: PhotoFit
  pitchMm: number
}

// Thickness limits shared by every shape. The thinnest area is kept at least 0.2 mm below the
// thickest so the relief always has some depth.
export function thicknessSettings(ctx: GenerateContext): ThicknessSettings {
  const p = ctx.params
  const maxMm = num(p, 'maxThicknessMm')
  const minMm = Math.min(num(p, 'minThicknessMm'), maxMm - 0.2)
  return {
    maxMm,
    minMm,
    marginMm: num(p, 'marginMm'),
    curve: choice(p, 'curve') === 'linear' ? 'linear' : 'light',
    fit: choice(p, 'photoFit') === 'contain' ? 'contain' : 'cover',
    pitchMm: pitchForQuality(choice(p, 'quality')),
  }
}

export function baseSettings(params: Record<string, ParamValue>): LampBaseSettings {
  return {
    baseHeightMm: num(params, 'baseHeightMm'),
    lampDiameterMm: num(params, 'lampDiameterMm'),
    lampSeatDepthMm: num(params, 'lampSeatDepthMm'),
    grooveDepthMm: num(params, 'grooveDepthMm'),
    baseRimMm: num(params, 'baseRimMm'),
    cableMode: (['bottom', 'side', 'none'].includes(choice(params, 'cableMode')) ? choice(params, 'cableMode') : 'bottom') as CableMode,
    cableChannel: flag(params, 'cableChannel'),
  }
}

const COLORS: Record<LampPartName, string> = {
  lithophane: '#f3ede2',
  base: '#4a4a52',
  lid: '#4a4a52',
  frame: '#3d3d44',
  shade: '#f3ede2',
  loop: '#f3ede2',
  holder: '#4a4a52',
  back: '#3d3d44',
  lamp: '#8fb7ff',
}

export function part(name: LampPartName, mesh: RawMesh): LampPart {
  return { name, positions: mesh.positions, indices: mesh.indices, colorHint: COLORS[name] }
}

export function finish(
  shapeId: LampShapeId,
  parts: LampPart[],
  warnings: string[],
  printRotationXDeg?: LampResult['printRotationXDeg'],
  extra?: Pick<LampResult, 'previewParts' | 'lit'>
): LampResult {
  const b = boundsOf(parts)
  return {
    shapeId,
    parts,
    ...(printRotationXDeg ? { printRotationXDeg } : {}),
    ...(extra ?? {}),
    dimensionsMm: {
      widthMm: round1(b.max[0] - b.min[0]),
      depthMm: round1(b.max[1] - b.min[1]),
      heightMm: round1(b.max[2] - b.min[2]),
    },
    triangleCount: parts.reduce((sum, p) => sum + p.indices.length / 3, 0),
    warnings,
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

// Share of the photo's height or width that the picture area cannot show with "cover" fit.
export function croppedShare(gridAspect: number, areaAspect: number): number {
  return gridAspect >= areaAspect ? 1 - areaAspect / gridAspect : 1 - gridAspect / areaAspect
}
