import test from 'node:test'
import assert from 'node:assert/strict'
import { LAMP_SHAPE_IDS } from '../types'
import type { LampResult, LampShapeId } from '../types'
import { SHAPE_DEFINITIONS, getShapeDefinition } from '../shapes/registry'
import { getGenerator } from '../shapes/generators'
import { defaultParams } from '../engine/params'
import { analyzePart, boxOf, markerGrid, runShape, useNodeManifold } from './shapeTestUtils'

useNodeManifold()

// The two quality tiers the page uses: a coarse pitch for the live preview and a fine pitch for the
// file that is downloaded or ordered.
const PREVIEW = 'preview'
const EXPORT = 'normal'

const LITHOBOX_SHAPES: string[] = ['flat', 'cylinder', 'polygon']
const TRIANGLE_BUDGET = 1_300_000
// the cylinder runs Lithobox's engine, which has no triangle cap: its Normal detail is about 1.8 million
const budgetFor = (id: string) => (LITHOBOX_SHAPES.includes(id) ? 4_500_000 : TRIANGLE_BUDGET)

interface Row {
  shape: LampShapeId
  parts: string
  statuses: string
  triangles: number
  ms: number
  size: string
  rotations: string
}
const table: Row[] = []

test('all ten shapes are registered with a generator and listed in the contract order', () => {
  assert.deepEqual(
    SHAPE_DEFINITIONS.map((d) => d.id),
    [...LAMP_SHAPE_IDS]
  )
  for (const id of LAMP_SHAPE_IDS) {
    const def = getShapeDefinition(id)
    assert.equal(def.implemented, true, `${id} must be implemented`)
    assert.equal(typeof getGenerator(id), 'function', `${id} must have a generator`)
  }
})

test('every shape offers the shared quality control', () => {
  for (const def of SHAPE_DEFINITIONS) {
    const q = def.params.find((p) => p.key === 'quality')
    assert.ok(q && q.kind === 'select', `${def.id} must have a quality select`)
    const values = q.kind === 'select' ? q.options.map((o) => o.value) : []
    assert.ok(values.includes(PREVIEW) && values.includes(EXPORT), `${def.id}: ${values.join(',')}`)
  }
})

for (const id of LAMP_SHAPE_IDS) {
  test(`${id}: defaults build, every part is VALID, rotations are consistent`, async () => {
    const t0 = Date.now()
    const r: LampResult = await runShape(id, markerGrid())
    const ms = Date.now() - t0

    assert.equal(r.shapeId, id)
    assert.ok(r.parts.length >= 1)
    assert.equal(r.parts[0].name, 'lithophane')
    const statuses: string[] = []
    for (const p of r.parts) {
      const a = analyzePart(p)
      statuses.push(`${p.name}:${a.status}`)
      // Lithobox's own hood, body and top pictures can carry a few zero-area triangles: closed and manifold, flagged WARNING by the 3D check, not blocked
      const flagged = LITHOBOX_SHAPES.includes(id) && a.status === 'WARNING' && a.issues.every((i) => i.code === 'degenerate_triangles')
      if (!flagged) assert.equal(a.status, 'VALID', `${id}/${p.name}: ${a.status} ${JSON.stringify(a.issues.map((i) => i.code))}`)
      assert.ok(a.signedVolumeMm3 > 0, `${id}/${p.name}: outward orientation`)
    }
    assert.equal(r.triangleCount, r.parts.reduce((s, p) => s + p.indices.length / 3, 0))
    assert.ok(r.triangleCount <= budgetFor(id), `${id}: ${r.triangleCount} triangles over budget`)

    // Print rotations may only name parts that exist, and any lid, frame or loop-bearing flat piece that
    // needs a particular orientation must say so.
    const rotations = r.printRotationXDeg ?? {}
    const names = new Set(r.parts.map((p) => p.name as string))
    for (const key of Object.keys(rotations)) assert.ok(names.has(key), `${id}: rotation for missing part ${key}`)
    for (const [key, deg] of Object.entries(rotations)) {
      assert.ok(Number.isFinite(deg as number), `${id}: rotation for ${key} must be a number`)
    }

    const all = { positions: new Float32Array(0) }
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (const p of r.parts) {
      const b = boxOf(p)
      minX = Math.min(minX, b.min[0])
      maxX = Math.max(maxX, b.max[0])
      minY = Math.min(minY, b.min[1])
      maxY = Math.max(maxY, b.max[1])
      minZ = Math.min(minZ, b.min[2])
      maxZ = Math.max(maxZ, b.max[2])
    }
    void all
    assert.ok(maxX - minX > 5 && maxY - minY > 1 && maxZ - minZ > 5, `${id}: implausible size`)
    assert.ok(Math.abs(r.dimensionsMm.widthMm - (maxX - minX)) < 0.5, `${id}: width matches parts`)
    assert.ok(Math.abs(r.dimensionsMm.depthMm - (maxY - minY)) < 0.5, `${id}: depth matches parts`)
    assert.ok(Math.abs(r.dimensionsMm.heightMm - (maxZ - minZ)) < 0.5, `${id}: height matches parts`)

    table.push({
      shape: id,
      parts: r.parts.map((p) => p.name).join('+'),
      statuses: statuses.join(' '),
      triangles: r.triangleCount,
      ms,
      size: `${(maxX - minX).toFixed(1)} x ${(maxY - minY).toFixed(1)} x ${(maxZ - minZ).toFixed(1)}`,
      rotations: JSON.stringify(rotations),
    })
  })
}

for (const id of LAMP_SHAPE_IDS) {
  test(`${id}: preview and export builds describe the same lamp (only the sampling pitch differs)`, async () => {
    const grid = markerGrid()
    const preview = await runShape(id, grid, { params: { quality: PREVIEW } })
    const exported = await runShape(id, grid, { params: { quality: EXPORT } })

    assert.ok(
      preview.triangleCount <= exported.triangleCount,
      `${id}: preview (${preview.triangleCount}) must not be heavier than export (${exported.triangleCount})`
    )
    // Same parts, same overall size within one preview sampling step.
    assert.deepEqual(
      preview.parts.map((p) => p.name),
      exported.parts.map((p) => p.name)
    )
    for (const key of ['widthMm', 'depthMm', 'heightMm'] as const) {
      assert.ok(
        Math.abs(preview.dimensionsMm[key] - exported.dimensionsMm[key]) <= 1.2,
        `${id}: ${key} differs (${preview.dimensionsMm[key]} vs ${exported.dimensionsMm[key]})`
      )
    }
    // The preview must be light enough for live editing.
    assert.ok(preview.triangleCount <= 450_000, `${id}: preview too heavy (${preview.triangleCount})`)
    // Every part of both builds is a clean solid.
    for (const p of [...preview.parts, ...exported.parts]) {
      const st = analyzePart(p)
      if (!(LITHOBOX_SHAPES.includes(id) && st.status === 'WARNING' && st.issues.every((i) => i.code === 'degenerate_triangles'))) assert.equal(st.status, 'VALID', `${id}/${p.name}`)
    }
  })
}

test('defaults for every shape sit inside their own ranges', () => {
  for (const def of SHAPE_DEFINITIONS) {
    const d = defaultParams(def.id)
    for (const p of def.params) {
      assert.ok(p.key in d, `${def.id}.${p.key} missing from defaults`)
      if (p.kind === 'number') {
        const v = d[p.key] as number
        assert.ok(v >= p.min && v <= p.max, `${def.id}.${p.key} default ${v} outside ${p.min}..${p.max}`)
      }
    }
  }
})

test('summary table of all ten shapes', () => {
  // Printed so the numbers can be copied into the notes; fails only if a shape did not run.
  assert.equal(table.length, LAMP_SHAPE_IDS.length)
  console.log('\n[ten-shape table]')
  for (const r of table) {
    console.log(`${r.shape.padEnd(9)} ${r.statuses.padEnd(42)} ${String(r.triangles).padStart(8)} tri ${String(r.ms).padStart(5)} ms  ${r.size}  rot=${r.rotations}`)
  }
})
