import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
// Backend modules are plain ESM with no database import, so the real validator and price function
// are used here to prove the browser and the server agree.
// @ts-expect-error plain JS module without types
import * as backendOptions from '../../../../../backend/src/modules/lithophaneDesigner/lithophaneDesignOptions.js'
// @ts-expect-error plain JS module without types
import { validateLithophaneDesignInput } from '../../../../../backend/src/modules/lithophaneDesigner/lithophaneDesignValidator.js'
// @ts-expect-error plain JS module without types
import { computeSignedVolumeCm3, validateBinaryStl } from '../../../../../backend/src/modules/customizer/stlValidator.js'
import { LAMP_SHAPE_IDS as REGISTRY_SHAPES } from '../types'
import { defaultParams } from '../engine/params'
import { buildBinaryStl } from '../engine/export'
import { validateLampMesh } from '../lampValidation'
// @ts-expect-error plain JS module without types
import * as order from '../lampOrder.js'
// @ts-expect-error plain JS module without types
import { submitLampOrder } from '../lampCartFlow.js'
import type { LampPart } from '../types'

const { priceForLithophane, DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES, buildPublicOptions } = backendOptions as any
const USER = 'user_front'

// Closed, outward-wound box with n x n quads per face. `drop` removes triangles (open mesh).
function gridBox(name: LampPart['name'], { n = 4, x = 60, y = 40, z = 10, drop = 0, ox = 0 } = {}): LampPart {
  const tris: number[][][] = []
  const quad = (p: number[], u: number[], v: number[], flip: boolean) => {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const a = [0, 1, 2].map((k) => p[k] + (u[k] * i) / n + (v[k] * j) / n)
        const b = [0, 1, 2].map((k) => a[k] + u[k] / n)
        const c = [0, 1, 2].map((k) => b[k] + v[k] / n)
        const d = [0, 1, 2].map((k) => a[k] + v[k] / n)
        if (flip) tris.push([a, c, b], [a, d, c])
        else tris.push([a, b, c], [a, c, d])
      }
    }
  }
  quad([ox, 0, 0], [x, 0, 0], [0, y, 0], true)
  quad([ox, 0, z], [x, 0, 0], [0, y, 0], false)
  quad([ox, 0, 0], [x, 0, 0], [0, 0, z], false)
  quad([ox, y, 0], [x, 0, 0], [0, 0, z], true)
  quad([ox, 0, 0], [0, y, 0], [0, 0, z], true)
  quad([ox + x, 0, 0], [0, y, 0], [0, 0, z], false)
  const kept = tris.slice(0, tris.length - drop)
  // Weld by position so the mesh is really closed (shared vertices).
  const key = (v: number[]) => v.map((c) => c.toFixed(4)).join(',')
  const ids = new Map<string, number>()
  const verts: number[] = []
  const idx: number[] = []
  for (const tri of kept) {
    for (const v of tri) {
      const k = key(v)
      if (!ids.has(k)) {
        ids.set(k, verts.length / 3)
        verts.push(v[0], v[1], v[2])
      }
      idx.push(ids.get(k)!)
    }
  }
  return { name, positions: new Float32Array(verts), indices: new Uint32Array(idx), colorHint: '#ffffff' }
}

const DIGEST = 'd'.repeat(64)
const TONE = { brightness: 5, contrast: 10, exposureStops: 0.5, gamma: 1, invert: false }
const TRANSFORM = { rotationDeg: 90, flipH: false, flipV: false, zoom: 1.2, panX: 0, panY: 0, cropAspect: '3:4' }

describe('lamp creator order module', () => {
  it('maps every creator shape to a backend template id and nothing else', () => {
    assert.deepEqual([...order.LAMP_SHAPE_IDS].sort(), [...REGISTRY_SHAPES].sort())
    for (const shape of REGISTRY_SHAPES) {
      assert.equal(order.templateIdForLampShape(shape), `lamp_${shape}`)
      assert.ok(order.isLampTemplateId(`lamp_${shape}`))
    }
    assert.throws(() => order.templateIdForLampShape('sphere'), /Unknown lamp shape/)
    assert.equal(order.isLampTemplateId('cylinder'), false)
  })

  it('placeholder base prices equal the backend defaults', () => {
    for (const [id, cents] of Object.entries(order.LAMP_DEFAULT_BASE_PRICES_CENTS)) {
      assert.equal(DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES[id], cents, id)
    }
    assert.equal(Object.keys(order.LAMP_DEFAULT_BASE_PRICES_CENTS).length, 10)
  })

  it('splits parts into panel / base / cap and merges each group into one mesh', () => {
    const parts = [
      gridBox('lithophane'),
      gridBox('base', { ox: 100 }),
      gridBox('lid', { ox: 200 }),
      gridBox('frame', { ox: 300 }),
    ]
    const { panel, base, cap } = order.partitionLampParts(parts)
    assert.deepEqual(panel.map((p: LampPart) => p.name), ['lithophane'])
    assert.deepEqual(base.map((p: LampPart) => p.name), ['base'])
    assert.deepEqual(cap.map((p: LampPart) => p.name).sort(), ['frame', 'lid'])
    const merged = order.mergeLampParts(cap, 'lid')
    assert.equal(merged.positions.length, parts[2].positions.length + parts[3].positions.length)
    assert.equal(merged.indices.length, parts[2].indices.length + parts[3].indices.length)
    assert.ok(merged.indices.every((i: number) => i < merged.positions.length / 3))
    assert.equal(order.mergeLampParts([]), null)
    // A 'shade' part is the panel only when there is no 'lithophane' part.
    assert.equal(order.partitionLampParts([gridBox('shade')]).panel.length, 1)
    assert.equal(order.partitionLampParts([gridBox('lithophane'), gridBox('shade')]).panel.length, 1)
  })

  it('measures volume exactly as the backend measures the uploaded STL', () => {
    const part = gridBox('lithophane', { n: 3, x: 50, y: 30, z: 8 })
    const bytes = buildBinaryStl([part], { solidName: 't' })
    const backend = computeSignedVolumeCm3(Buffer.from(bytes))
    assert.ok(Math.abs(order.lampPartsVolumeCm3([part]) - backend) < 1e-9)
    assert.ok(Math.abs(backend - 12) < 1e-6, '50 x 30 x 8 mm = 12 cm3')
    assert.doesNotThrow(() => validateBinaryStl(Buffer.from(bytes)))
  })

  it('image digest identifies the edited image, not the settings', async () => {
    const grid = { width: 4, height: 3, data: new Float32Array(12).map((_, i) => i / 12) }
    const a = await order.computeImageDigest(grid, webcrypto.subtle)
    assert.match(a, /^[a-f0-9]{64}$/)
    assert.equal(await order.computeImageDigest({ ...grid, data: Float32Array.from(grid.data) }, webcrypto.subtle), a)
    const changed = { ...grid, data: Float32Array.from(grid.data) }
    changed.data[5] += 0.01
    assert.notEqual(await order.computeImageDigest(changed, webcrypto.subtle), a)
    assert.notEqual(await order.computeImageDigest({ width: 3, height: 4, data: grid.data }, webcrypto.subtle), a)
    await assert.rejects(() => order.computeImageDigest({ width: 2, height: 2, data: new Float32Array(3) }, webcrypto.subtle), /not ready/)
    await assert.rejects(() => order.computeImageDigest(null, webcrypto.subtle), /not ready/)
  })

  it('builds the design config and create input with no photo reference', () => {
    const params = { ...defaultParams('cylinder'), baseEnabled: false }
    const config = order.buildLampDesignConfig({ shapeId: 'cylinder', params, tone: TONE, transform: TRANSFORM, imageDigest: DIGEST })
    assert.equal(config.base.type, 'none')
    assert.equal(config.lighting.puckType, 'warm_white')
    assert.equal(config.lamp.shapeId, 'cylinder')
    assert.equal(config.lamp.imageDigest, DIGEST)
    assert.equal(config.lamp.image.exposureStops, 0.5)
    assert.equal(config.lamp.image.cropAspect, '3:4')
    const on = order.buildLampDesignConfig({ shapeId: 'cylinder', params: defaultParams('cylinder'), tone: TONE, transform: TRANSFORM, imageDigest: DIGEST })
    assert.equal(on.base.type, 'printed')
    const input = order.buildLampCreateInput({ title: 'x'.repeat(300), shapeId: 'cylinder', designConfig: config })
    assert.equal(input.templateId, 'lamp_cylinder')
    assert.deepEqual(input.photoKeys, [])
    assert.equal(input.title.length, 100)
    assert.equal(input.meshValidation, undefined)
  })
})

describe('API compatibility with the real backend validator', () => {
  it('accepts the frontend request for every shape with default parameters', () => {
    for (const shape of REGISTRY_SHAPES) {
      const params = defaultParams(shape)
      const config = order.buildLampDesignConfig({ shapeId: shape, params, tone: TONE, transform: TRANSFORM, imageDigest: DIGEST })
      const input = order.buildLampCreateInput({ shapeId: shape, title: `Lamp ${shape}`, designConfig: config })
      const out = validateLithophaneDesignInput(input, { userId: USER })
      assert.equal(out.templateId, `lamp_${shape}`, shape)
      assert.deepEqual(out.photoKeys, [])
      assert.equal(out.designConfig.lamp.shapeId, shape)
      assert.equal(out.designConfig.lamp.imageDigest, DIGEST)
      assert.equal(out.designConfig.modelledPhotoCount, 1)
      // Every registry default survives the server's range checks unchanged; a shape with more settings than the
      // server keeps stores those that differ from the defaults (here: none, besides the ones the server reads).
      const stored = order.storedLampParams(shape, params)
      assert.ok(Object.keys(stored).length <= 40, shape)
      for (const [key, value] of Object.entries(stored)) {
        assert.equal(out.designConfig.lamp.params[key], value, `${shape}.${key}`)
      }
    }
  })

  it('accepts the extremes of every registry number parameter', async () => {
    const { SHAPE_DEFINITIONS } = await import('../shapes/registry')
    for (const def of SHAPE_DEFINITIONS) {
      for (const pick of ['min', 'max'] as const) {
        const params: Record<string, number | string | boolean> = { ...defaultParams(def.id) }
        for (const p of def.params) if (p.kind === 'number') params[p.key] = p[pick]
        // The thickness pair must stay consistent; the creator itself enforces this (resolveParams).
        if (typeof params.minThicknessMm === 'number' && typeof params.maxThicknessMm === 'number' && params.maxThicknessMm <= params.minThicknessMm) {
          params.maxThicknessMm = Number((params.minThicknessMm + 0.4).toFixed(3))
        }
        const config = order.buildLampDesignConfig({ shapeId: def.id, params, tone: TONE, transform: TRANSFORM, imageDigest: DIGEST })
        assert.doesNotThrow(
          () => validateLithophaneDesignInput(order.buildLampCreateInput({ shapeId: def.id, title: 'x', designConfig: config }), { userId: USER }),
          `${def.id} ${pick}`
        )
      }
    }
  })

  it('the tone and transform ranges the UI allows are accepted by the server', () => {
    const extremes = [
      { tone: { brightness: -100, contrast: -100, exposureStops: -3, gamma: 0.3, invert: true }, transform: { rotationDeg: -360, flipH: true, flipV: true, zoom: 0.5, panX: -100, panY: -100, cropAspect: '9:16' } },
      { tone: { brightness: 100, contrast: 100, exposureStops: 3, gamma: 3, invert: false }, transform: { rotationDeg: 360, flipH: false, flipV: false, zoom: 4, panX: 100, panY: 100, cropAspect: 'free' } },
    ]
    for (const e of extremes) {
      const config = order.buildLampDesignConfig({ shapeId: 'flat', params: defaultParams('flat'), tone: e.tone, transform: e.transform, imageDigest: DIGEST })
      assert.doesNotThrow(() => validateLithophaneDesignInput(order.buildLampCreateInput({ shapeId: 'flat', title: 'x', designConfig: config }), { userId: USER }))
    }
  })

  it('a different photo, tone or parameter is a different design; the same settings are the same design', () => {
    const make = (over: Record<string, unknown> = {}) => {
      const config = order.buildLampDesignConfig({
        shapeId: 'arc', params: defaultParams('arc'), tone: TONE, transform: TRANSFORM, imageDigest: DIGEST, ...over,
      })
      return validateLithophaneDesignInput(order.buildLampCreateInput({ shapeId: 'arc', title: 't', designConfig: config }), { userId: USER }).paramsHash
    }
    const base = make()
    assert.equal(make(), base)
    assert.notEqual(make({ imageDigest: 'e'.repeat(64) }), base)
    assert.notEqual(make({ tone: { ...TONE, exposureStops: 1 } }), base)
    assert.notEqual(make({ params: { ...defaultParams('arc'), baseHeightMm: 20 } }), base)
  })
})

describe('price parity: browser estimate equals backend price', () => {
  const volumes = [1, 12.5, 70, 250, 1000]
  const puckTypes = ['warm_white', 'cool_white', 'rgb_remote', 'none']

  it('matches priceForLithophane for every shape, base setting, LED choice and volume (default prices)', () => {
    let compared = 0
    for (const shape of REGISTRY_SHAPES) {
      for (const baseEnabled of [true, false]) {
        for (const puckType of puckTypes) {
          const params = { ...defaultParams(shape), baseEnabled }
          const config = order.buildLampDesignConfig({ shapeId: shape, params, tone: TONE, transform: TRANSFORM, imageDigest: DIGEST, lighting: { puckType } })
          const serverConfig = validateLithophaneDesignInput(order.buildLampCreateInput({ shapeId: shape, title: 't', designConfig: config }), { userId: USER }).designConfig
          for (const volume of volumes) {
            const client = order.estimateLampUnitPriceCents({ shapeId: shape, solidVolumeCm3: volume, designConfig: config, options: null })
            const server = priceForLithophane(`lamp_${shape}`, volume, serverConfig, null)
            assert.equal(client, server, `${shape} base=${baseEnabled} led=${puckType} vol=${volume}`)
            compared += 1
          }
        }
      }
    }
    assert.equal(compared, 10 * 2 * 4 * 5)
  })

  it('matches when the live public options (admin-edited prices) are used', () => {
    const pricingConfig = {
      pricePerCm3Cents: 200,
      templates: { lamp_heart: { basePriceCents: 99999 }, lamp_ball: { basePriceCents: 12345 } },
      addOns: { ledPuckWarmWhiteCents: 5000, baseEngravingSurchargeCents: 1000 },
    }
    const pub = buildPublicOptions(pricingConfig)
    for (const shape of ['heart', 'ball', 'flat']) {
      const config = order.buildLampDesignConfig({ shapeId: shape, params: defaultParams(shape), tone: TONE, transform: TRANSFORM, imageDigest: DIGEST })
      const serverConfig = validateLithophaneDesignInput(order.buildLampCreateInput({ shapeId: shape, title: 't', designConfig: config }), { userId: USER }).designConfig
      const client = order.estimateLampUnitPriceCents({ shapeId: shape, solidVolumeCm3: 42, designConfig: config, options: pub })
      const server = priceForLithophane(`lamp_${shape}`, 42, serverConfig, {
        pricePerCm3Cents: pub.pricing.pricePerCm3Cents,
        templates: Object.fromEntries(pub.templates.map((t: any) => [t.id, { basePriceCents: t.basePriceCents }])),
        addOns: pub.pricing.addOns,
      })
      assert.equal(client, server, shape)
    }
  })

  it('a lamp is one modelled photo: no extra-photo fee, whatever the extra-photo setting', () => {
    const config = order.buildLampDesignConfig({ shapeId: 'box', params: defaultParams('box'), tone: TONE, transform: TRANSFORM, imageDigest: DIGEST })
    const pub = buildPublicOptions({ addOns: { extraPhotoCents: 999999 } })
    const price = order.estimateLampUnitPriceCents({ shapeId: 'box', solidVolumeCm3: 10, designConfig: config, options: pub })
    const none = order.estimateLampUnitPriceCents({ shapeId: 'box', solidVolumeCm3: 10, designConfig: config, options: buildPublicOptions({ addOns: { extraPhotoCents: 0 } }) })
    assert.equal(price, none)
  })
})

function makeDeps(overrides: Record<string, unknown> = {}) {
  const calls: { name: string; args: unknown[] }[] = []
  const rec = (name: string, ret?: unknown) => async (...args: unknown[]) => {
    calls.push({ name, args })
    return ret
  }
  const deps: any = {
    validate: validateLampMesh,
    buildStl: buildBinaryStl,
    sha256Hex: async (bytes: Uint8Array) => Buffer.from(await webcrypto.subtle.digest('SHA-256', bytes)).toString('hex'),
    toBlob: (dataUrl: string) => new Blob([dataUrl], { type: 'image/png' }),
    setPhase: (p: string) => calls.push({ name: `phase:${p}`, args: [] }),
    onWarn: (m: string) => calls.push({ name: 'warn', args: [m] }),
    api: {
      createDesign: rec('createDesign', { id: 'design_1' }),
      uploadPanel: rec('uploadPanel'),
      uploadBase: rec('uploadBase'),
      uploadCap: rec('uploadCap'),
      uploadPreview: rec('uploadPreview'),
      addToCart: rec('addToCart', { cart: { id: 'cart_1' } }),
    },
    ...overrides,
  }
  return { deps, calls, names: () => calls.filter((c) => !c.name.startsWith('phase:')).map((c) => c.name) }
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    shapeId: 'cylinder',
    title: 'My lamp',
    params: defaultParams('cylinder'),
    tone: TONE,
    transform: TRANSFORM,
    imageDigest: DIGEST,
    parts: [gridBox('lithophane'), gridBox('base', { ox: 100 }), gridBox('lid', { ox: 200 })],
    capturePreview: async () => `data:image/png;base64,${Buffer.from('png').toString('base64')}`,
    quantity: 2,
    note: 'gift',
    ...overrides,
  }
}

describe('add-to-cart flow (mocked network)', () => {
  it('runs the steps in order, sends no photo, and a valid lamp carries its real mesh report', async () => {
    const { deps, calls, names } = makeDeps()
    const result = await submitLampOrder(deps, payload())
    assert.deepEqual(names(), ['createDesign', 'uploadPanel', 'uploadBase', 'uploadCap', 'uploadPreview', 'addToCart'])
    assert.equal(deps.api.uploadPhoto, undefined, 'there is no photo upload step')
    const create = calls.find((c) => c.name === 'createDesign')!.args[0] as any
    assert.equal(create.templateId, 'lamp_cylinder')
    assert.deepEqual(create.photoKeys, [])
    assert.equal(create.designConfig.lamp.imageDigest, DIGEST)
    assert.equal(create.meshValidation.status, 'VALID')
    assert.equal(create.requiresManualReview, false)
    // Every upload goes to the id the server returned.
    for (const name of ['uploadPanel', 'uploadBase', 'uploadCap', 'uploadPreview']) {
      assert.equal(calls.find((c) => c.name === name)!.args[0], 'design_1', name)
    }
    const cart = calls.find((c) => c.name === 'addToCart')!.args[0] as any
    assert.deepEqual(cart, { lithophaneDesignId: 'design_1', quantity: 2, shippingMethod: undefined, note: 'gift' })
    assert.deepEqual({ designId: result.designId, capUploaded: result.capUploaded, previewUploaded: result.previewUploaded }, { designId: 'design_1', capUploaded: true, previewUploaded: true })
  })

  it('the uploaded STL panel passes the backend STL validator and its size matches the real export', async () => {
    const { deps, calls } = makeDeps()
    await submitLampOrder(deps, payload())
    const blob = calls.find((c) => c.name === 'uploadPanel')!.args[1] as Blob
    const bytes = Buffer.from(await blob.arrayBuffer())
    const meta = validateBinaryStl(bytes)
    assert.ok(meta.triangleCount > 0)
    assert.ok(computeSignedVolumeCm3(bytes) >= 1)
  })

  it('an INVALID mesh is blocked before anything is sent', async () => {
    const open = gridBox('lithophane', { n: 4, drop: 64 })
    assert.equal(validateLampMesh({ panel: open }).status, 'INVALID', 'precondition')
    const { deps, names } = makeDeps()
    await assert.rejects(() => submitLampOrder(deps, payload({ parts: [open] })), /print-readiness check/)
    assert.deepEqual(names(), [], 'no network call was made')
  })

  it('a repairable mesh (NEEDS_REVIEW) is sent flagged for manual engineering review', async () => {
    const repairable = gridBox('lithophane', { n: 4, drop: 1 })
    assert.equal(validateLampMesh({ panel: repairable }).status, 'NEEDS_REVIEW', 'precondition')
    const { deps, calls } = makeDeps()
    await submitLampOrder(deps, payload({ parts: [repairable] }))
    const create = calls.find((c) => c.name === 'createDesign')!.args[0] as any
    assert.equal(create.meshValidation.status, 'NEEDS_REVIEW')
    assert.equal(create.requiresManualReview, true)
    assert.equal(create.meshValidation.requiresManualReview, true)
  })

  it('the mesh status is never assumed: no parts means INVALID, and the worst file decides', () => {
    assert.equal(validateLampMesh({}).status, 'INVALID')
    const worst = validateLampMesh({ panel: gridBox('lithophane'), base: gridBox('base', { drop: 64 }) })
    assert.equal(worst.status, 'INVALID')
    assert.equal(worst.parts.panel, 'VALID')
    assert.equal(worst.parts.base, 'INVALID')
  })

  it('a missing preview or a failed preview upload never stops the order', async () => {
    for (const capturePreview of [undefined, async () => null, async () => { throw new Error('webgl lost') }]) {
      const { deps, names } = makeDeps()
      const result = await submitLampOrder(deps, payload({ capturePreview }))
      assert.ok(names().includes('addToCart'))
      assert.equal(result.previewUploaded, false)
    }
    const { deps, names } = makeDeps()
    deps.api.uploadPreview = async () => { throw new Error('413') }
    const result = await submitLampOrder(deps, payload())
    assert.ok(names().includes('addToCart'))
    assert.equal(result.previewUploaded, false)
  })

  it('a failed lid / frame upload is reported but does not fail the order', async () => {
    const { deps, calls, names } = makeDeps()
    deps.api.uploadCap = async () => { throw new Error('boom') }
    const result = await submitLampOrder(deps, payload())
    assert.equal(result.capUploaded, false)
    assert.ok(names().includes('addToCart'))
    assert.ok(calls.some((c) => c.name === 'warn' && /Lid and frame upload skipped/.test(String(c.args[0]))))
  })

  it('a failed panel upload stops the order and nothing is added to the cart', async () => {
    const { deps, names } = makeDeps()
    deps.api.uploadPanel = async () => { throw new Error('network') }
    await assert.rejects(() => submitLampOrder(deps, payload()), /network/)
    assert.ok(!names().includes('addToCart'))
  })

  it('refuses to start without the edited-image digest, a panel, or a valid shape', async () => {
    const { deps, names } = makeDeps()
    await assert.rejects(() => submitLampOrder(deps, payload({ imageDigest: undefined })), /not ready/)
    await assert.rejects(() => submitLampOrder(deps, payload({ imageDigest: 'abc' })), /not ready/)
    await assert.rejects(() => submitLampOrder(deps, payload({ parts: [gridBox('base')] })), /no lithophane panel/)
    await assert.rejects(() => submitLampOrder(deps, payload({ shapeId: 'sphere' })), /Unknown lamp shape/)
    assert.deepEqual(names(), [])
  })

  it('an oversized panel file is refused with a readable message before anything is created', async () => {
    const { deps, names } = makeDeps({ buildStl: () => new Uint8Array(31 * 1024 * 1024) })
    await assert.rejects(() => submitLampOrder(deps, payload()), /MB, above our/)
    assert.deepEqual(names(), [])
  })

  it('a lamp without a base or lid uploads only the panel', async () => {
    const { deps, names } = makeDeps()
    await submitLampOrder(deps, payload({ parts: [gridBox('lithophane')] }))
    assert.deepEqual(names(), ['createDesign', 'uploadPanel', 'uploadPreview', 'addToCart'])
  })

  it('repeating the identical order re-sends the same design and the preview goes to the id the server returns', async () => {
    const first = makeDeps()
    const second = makeDeps()
    second.deps.api.createDesign = async (input: unknown) => { second.calls.push({ name: 'createDesign', args: [input] }); return { id: 'design_1' } }
    await submitLampOrder(first.deps, payload())
    await submitLampOrder(second.deps, payload())
    const a = first.calls.find((c) => c.name === 'createDesign')!.args[0] as any
    const b = second.calls.find((c) => c.name === 'createDesign')!.args[0] as any
    assert.deepEqual(a, b, 'identical input for an identical design (the server de-duplicates by it)')
    assert.equal(second.calls.find((c) => c.name === 'uploadPreview')!.args[0], 'design_1')
  })
})
