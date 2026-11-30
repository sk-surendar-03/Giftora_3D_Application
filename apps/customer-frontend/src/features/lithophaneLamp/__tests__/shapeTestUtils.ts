import Module from 'manifold-3d'
import * as THREE from 'three'
import type { GenerateContext, LampPart, LampParams, LampResult, LampShapeId, ThicknessGrid } from '../types'
import { setManifoldLoader } from '../engine/manifold'
import { defaultParams, resolveParams } from '../engine/params'
import { getGenerator } from '../shapes/generators'
import { analyzeMesh, type MeshAnalysis } from '../../photoLampStudio/geometry/meshValidator'

// Node loads manifold.wasm by itself; the browser worker passes a URL instead.
let ready = false
export function useNodeManifold(): void {
  if (ready) return
  ready = true
  setManifoldLoader(async () => {
    const wasm = await Module()
    wasm.setup()
    return wasm
  })
}

export function analyzePart(part: Pick<LampPart, 'positions' | 'indices'>): MeshAnalysis {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(part.indices, 1))
  return analyzeMesh(geometry)
}

// Darkness grid (0 = white, 1 = black). `fn` receives u, v in 0..1.
export function makeGrid(width: number, height: number, fn: (u: number, v: number) => number): ThicknessGrid {
  const data = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data[y * width + x] = fn((x + 0.5) / width, (y + 0.5) / height)
  }
  return { width, height, data }
}

// A white photo with one black block in the upper left and a soft ramp along the bottom.
export function markerGrid(width = 200, height = 260): ThicknessGrid {
  return makeGrid(width, height, (u, v) => {
    if (u >= 0.1 && u <= 0.3 && v >= 0.1 && v <= 0.2) return 1
    if (v > 0.8) return (u - 0.0) * 0.6
    return 0
  })
}

// A white photo with a black filled circle in the middle (radius is a share of the shorter side).
export function circleGrid(width: number, height: number, radiusShare = 0.25): ThicknessGrid {
  const r = radiusShare * Math.min(width, height)
  return makeGrid(width, height, (u, v) => {
    const dx = u * width - width / 2
    const dy = v * height - height / 2
    return dx * dx + dy * dy <= r * r ? 1 : 0
  })
}

export interface RunOptions {
  params?: Partial<LampParams>
  cancelled?: () => boolean
  progress?: (fraction: number, label: string) => void
}

export async function runShape(
  shapeId: LampShapeId,
  grid: ThicknessGrid,
  options: RunOptions = {}
): Promise<LampResult> {
  useNodeManifold()
  const generate = getGenerator(shapeId)
  if (!generate) throw new Error(`No generator for ${shapeId}`)
  const params = resolveParams(shapeId, { ...defaultParams(shapeId), ...options.params }).params
  const ctx: GenerateContext = {
    shapeId,
    params,
    thickness: grid,
    onProgress: options.progress ?? (() => {}),
    isCancelled: options.cancelled ?? (() => false),
  }
  return generate(ctx)
}

export function partOf(result: LampResult, name: LampPart['name']): LampPart {
  const found = result.parts.find((p) => p.name === name)
  if (!found) throw new Error(`Result has no ${name} part`)
  return found
}

export interface BoxSize {
  min: [number, number, number]
  max: [number, number, number]
}

export function boxOf(part: Pick<LampPart, 'positions'>): BoxSize {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < part.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = part.positions[i + k]
      if (v < min[k]) min[k] = v
      if (v > max[k]) max[k] = v
    }
  }
  return { min, max }
}

// Cheap fingerprint of a mesh so two runs can be compared.
export function fingerprint(part: Pick<LampPart, 'positions' | 'indices'>): string {
  let a = 0
  let b = 0
  for (let i = 0; i < part.positions.length; i++) a = (a + part.positions[i] * (1 + (i % 7))) % 1e9
  for (let i = 0; i < part.indices.length; i++) b = (b * 31 + part.indices[i]) % 2147483647
  return `${part.positions.length}:${part.indices.length}:${a.toFixed(3)}:${b}`
}
