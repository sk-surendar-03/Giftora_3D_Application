import type { GenerateContext, LampParams, LampPart, LampResult, ShapeDefinition, ThicknessGrid } from '../types'
import { analyzePart, useNodeManifold } from './shapeTestUtils'
import assert from 'node:assert/strict'

useNodeManifold()

interface ShapeModule {
  definition: ShapeDefinition
  generate: (ctx: GenerateContext) => Promise<LampResult> | LampResult
}

export function defaultsOf(def: ShapeDefinition): LampParams {
  const out: LampParams = {}
  for (const p of def.params) out[p.key] = p.default
  return out
}

export async function run(
  mod: ShapeModule,
  grid: ThicknessGrid,
  over: Partial<LampParams> = {},
  options: { cancelled?: () => boolean; progress?: (f: number, l: string) => void } = {}
): Promise<LampResult> {
  const ctx: GenerateContext = {
    shapeId: mod.definition.id,
    params: { ...defaultsOf(mod.definition), ...over },
    thickness: grid,
    onProgress: options.progress ?? (() => {}),
    isCancelled: options.cancelled ?? (() => false),
  }
  return mod.generate(ctx)
}

export function partNamed(result: LampResult, name: LampPart['name']): LampPart {
  const found = result.parts.find((p) => p.name === name)
  if (!found) throw new Error(`no ${name} part`)
  return found
}

// Every part must be one clean, closed, outward-facing solid.
export function assertClean(label: string, part: Pick<LampPart, 'positions' | 'indices'>): void {
  const a = analyzePart(part)
  assert.equal(a.status, 'VALID', `${label}: ${a.status} ${JSON.stringify(a.issues.map((i) => i.code))}`)
  assert.equal(a.openEdgeCount, 0, `${label}: open edges`)
  assert.equal(a.nonManifoldEdgeCount, 0, `${label}: non-manifold edges`)
  assert.equal(a.inconsistentWindingEdgeCount, 0, `${label}: winding`)
  assert.equal(a.degenerateTriangleCount, 0, `${label}: degenerate triangles`)
  assert.equal(a.componentCount, 1, `${label}: one solid`)
  assert.ok(a.signedVolumeMm3 > 0, `${label}: outward orientation (volume ${a.signedVolumeMm3})`)
}

export function checkParamIntegrity(def: ShapeDefinition): void {
  const seen = new Set<string>()
  for (const p of def.params) {
    assert.ok(!seen.has(p.key), `duplicate key ${p.key}`)
    seen.add(p.key)
    if (p.kind === 'number') {
      assert.ok(p.min < p.max, `${p.key}: range`)
      assert.ok(p.default >= p.min && p.default <= p.max, `${p.key}: default ${p.default} inside ${p.min}..${p.max}`)
      assert.ok(p.step > 0, `${p.key}: step`)
    }
    if (p.kind === 'select') {
      assert.ok(p.options.some((o) => o.value === p.default), `${p.key}: default is one of the options`)
    }
  }
  for (const key of ['minThicknessMm', 'maxThicknessMm', 'marginMm', 'curve', 'photoFit', 'quality']) {
    assert.ok(seen.has(key), `shared parameter ${key} present`)
  }
}

export function vertexCount(part: Pick<LampPart, 'positions'>): number {
  return part.positions.length / 3
}

export function triangleArea(part: Pick<LampPart, 'positions' | 'indices'>, t: number): number {
  const P = part.positions
  const I = part.indices
  const a = I[t * 3] * 3
  const b = I[t * 3 + 1] * 3
  const c = I[t * 3 + 2] * 3
  const ux = P[b] - P[a]
  const uy = P[b + 1] - P[a + 1]
  const uz = P[b + 2] - P[a + 2]
  const vx = P[c] - P[a]
  const vy = P[c + 1] - P[a + 1]
  const vz = P[c + 2] - P[a + 2]
  const nx = uy * vz - uz * vy
  const ny = uz * vx - ux * vz
  const nz = ux * vy - uy * vx
  return 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz)
}
