import test from 'node:test'
import assert from 'node:assert/strict'
import type { LampParams, LampResult, LampShapeId, ThicknessGrid } from '../types'
import {
  EXPORT_QUALITY_LADDER,
  EXPORT_SAMPLE_WIDTH,
  FullGenerateError,
  PREVIEW_QUALITY,
  generateFullResult,
  livePreviewParams,
  normalizeExportQuality,
  panelTriangleCount,
  stlBytesForTriangles,
} from '../engine/exportRun'
import { defaultParams } from '../engine/params'
import { markerGrid, runShape, useNodeManifold } from './shapeTestUtils'

useNodeManifold()

const grid = markerGrid(60, 80)

function fakeResult(triangles: number): LampResult {
  return {
    shapeId: 'flat',
    parts: [{ name: 'lithophane', positions: new Float32Array(9), indices: new Uint32Array(triangles * 3), colorHint: '#fff' }],
    dimensionsMm: { widthMm: 1, depthMm: 1, heightMm: 1 },
    triangleCount: triangles,
    warnings: [],
  }
}

test('the live preview uses the lamp settings at the preview detail and nothing else changes', () => {
  const params = { ...defaultParams('cylinder'), diameterMm: 120, quality: 'fine' }
  const live = livePreviewParams(params)
  assert.equal(live.quality, PREVIEW_QUALITY)
  assert.deepEqual({ ...live, quality: 'x' }, { ...params, quality: 'x' })
  assert.equal(params.quality, 'fine', 'the original params are not mutated')
})

test('file detail is normal unless fine or draft is asked for; preview is never a file detail', () => {
  assert.equal(normalizeExportQuality('fine'), 'fine')
  assert.equal(normalizeExportQuality('draft'), 'draft')
  assert.equal(normalizeExportQuality('preview'), 'normal')
  assert.equal(normalizeExportQuality(undefined), 'normal')
  assert.ok(!(EXPORT_QUALITY_LADDER as readonly string[]).includes('preview'))
})

test('panelTriangleCount counts the lithophane, or the shade when there is no lithophane', () => {
  const part = (name: string, tris: number) => ({ name: name as never, positions: new Float32Array(9), indices: new Uint32Array(tris * 3), colorHint: '#fff' })
  assert.equal(panelTriangleCount({ parts: [part('lithophane', 10), part('base', 99)] }), 10)
  assert.equal(panelTriangleCount({ parts: [part('shade', 7), part('base', 99)] }), 7)
  assert.equal(panelTriangleCount({ parts: [part('lithophane', 4), part('shade', 7)] }), 4)
  assert.equal(stlBytesForTriangles(10), 84 + 500)
})

test('a plain download builds once at the wanted detail from the full-size grid', async () => {
  const calls: { quality: unknown; width: number }[] = []
  let gridWidth = 0
  const out = await generateFullResult(
    {
      makeGrid: (w) => {
        gridWidth = w
        return grid
      },
      generate: async (_s, params, g) => {
        calls.push({ quality: params.quality, width: g.width })
        return fakeResult(100)
      },
    },
    'flat',
    defaultParams('flat'),
    'fine'
  )
  assert.equal(gridWidth, EXPORT_SAMPLE_WIDTH)
  assert.deepEqual(calls.map((c) => c.quality), ['fine'])
  assert.equal(out.quality, 'fine')
  assert.equal(out.lowered, false)
  assert.equal(out.note, null)
  assert.equal(out.params.quality, 'fine')
})

test('an order that is too big steps the detail down one level at a time and says so', async () => {
  const sizes: Record<string, number> = { fine: 1000, normal: 600, draft: 200 }
  const asked: string[] = []
  const out = await generateFullResult(
    {
      makeGrid: () => grid,
      generate: async (_s, params) => {
        asked.push(String(params.quality))
        return fakeResult(sizes[String(params.quality)])
      },
    },
    'flat',
    defaultParams('flat'),
    'fine',
    { maxPanelBytes: stlBytesForTriangles(300) }
  )
  assert.deepEqual(asked, ['fine', 'normal', 'draft'])
  assert.equal(out.quality, 'draft')
  assert.equal(out.lowered, true)
  assert.match(out.note ?? '', /lowered/i)
})

test('when even the lowest detail is too big the order is refused with a clear reason', async () => {
  await assert.rejects(
    generateFullResult(
      { makeGrid: () => grid, generate: async () => fakeResult(100000) },
      'flat',
      defaultParams('flat'),
      'normal',
      { maxPanelBytes: 1000 }
    ),
    (err: unknown) => err instanceof FullGenerateError && err.code === 'TOO_LARGE' && /smaller/i.test(err.message)
  )
})

test('errors from the generator are passed on, not swallowed', async () => {
  await assert.rejects(
    generateFullResult(
      {
        makeGrid: () => grid,
        generate: async () => {
          throw new Error('worker failed')
        },
      },
      'flat',
      defaultParams('flat'),
      'normal'
    ),
    /worker failed/
  )
})

// The promise that matters: the file is the same lamp as the preview, only sampled more finely.
const ALL: LampShapeId[] = ['flat', 'frame', 'cylinder', 'box', 'arc', 'polygon', 'lampshade', 'ball', 'ornament', 'heart']
for (const id of ALL) {
  test(`${id}: the file build is the preview lamp at finer sampling (same size, same parts)`, async () => {
    const params: LampParams = defaultParams(id)
    const photo = markerGrid(200, 260)
    const preview = await runShape(id, photo, { params: livePreviewParams(params) })
    const file = await generateFullResult(
      {
        makeGrid: () => photo,
        generate: async (shapeId, p, g) => runShape(shapeId, g, { params: p }),
      },
      id,
      params,
      'normal'
    )
    assert.deepEqual(
      preview.parts.map((p) => p.name),
      file.result.parts.map((p) => p.name)
    )
    for (const key of ['widthMm', 'depthMm', 'heightMm'] as const) {
      assert.ok(Math.abs(preview.dimensionsMm[key] - file.result.dimensionsMm[key]) <= 1.2, `${id} ${key}`)
    }
    assert.ok(preview.triangleCount <= file.result.triangleCount)
  })
}

test('a file detail that is clearly over the order limit is skipped without being built', async () => {
  const built: string[] = []
  const deps = {
    makeGrid: () => grid,
    generate: async (_id: LampShapeId, p: LampParams) => {
      built.push(String(p.quality))
      return fakeResult(p.quality === 'draft' ? 100 : 10_000_000)
    },
  }
  const limit = 30 * 1024 * 1024
  // fine and normal are expected to be far over the limit, draft is not: only draft is ever built
  const expected = (q: string) => (q === 'draft' ? 1_000_000 : 400 * 1024 * 1024)
  const out = await generateFullResult(deps, 'cylinder', defaultParams('cylinder'), 'fine', { maxPanelBytes: limit, estimateBytes: expected })
  assert.deepEqual(built, ['draft'])
  assert.equal(out.quality, 'draft')
  assert.equal(out.lowered, true)

  // a close call is built anyway: the real size decides
  built.length = 0
  const close = (q: string) => (q === 'draft' ? 1_000_000 : limit * 1.05)
  await generateFullResult({ ...deps, generate: async (_i: LampShapeId, p: LampParams) => { built.push(String(p.quality)); return fakeResult(100) } }, 'cylinder', defaultParams('cylinder'), 'normal', { maxPanelBytes: limit, estimateBytes: close })
  assert.deepEqual(built, ['normal'])
})

test('with a small (phone) size limit only the compact file is built', async () => {
  const built: string[] = []
  const limit = 12 * 1024 * 1024
  const deps = {
    makeGrid: () => grid,
    generate: async (_id: LampShapeId, p: LampParams) => {
      built.push(String(p.quality))
      return fakeResult(p.quality === 'compact' ? 200_000 : 600_000)
    },
  }
  // fine, normal and draft would all be bigger than 12 MB; compact (200 000 triangles, 10 MB) fits
  const expected = (q: string) => (q === 'compact' ? 10_000_084 : 28_000_000)
  const out = await generateFullResult(deps, 'cylinder', defaultParams('cylinder'), 'normal', { maxPanelBytes: limit, estimateBytes: expected })
  assert.deepEqual(built, ['compact'])
  assert.equal(out.quality, 'compact')
  assert.equal(out.lowered, true)
  assert.match(out.note ?? '', /lowered/i)
})
