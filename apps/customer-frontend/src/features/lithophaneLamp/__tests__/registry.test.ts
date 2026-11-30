import test from 'node:test'
import assert from 'node:assert/strict'
import { LAMP_SHAPE_IDS } from '../types'
import { SHAPE_DEFINITIONS, getShapeDefinition, isLampShapeId } from '../shapes/registry'
import { GENERATORS } from '../shapes/generators'
import { defaultParams, resolveParams } from '../engine/params'

test('registry has all ten shapes exactly once', () => {
  assert.equal(SHAPE_DEFINITIONS.length, 10)
  assert.deepEqual([...SHAPE_DEFINITIONS.map((s) => s.id)].sort(), [...LAMP_SHAPE_IDS].sort())
  assert.equal(new Set(SHAPE_DEFINITIONS.map((s) => s.id)).size, 10)
})

test('every shape has a label, a description and unique parameter keys', () => {
  for (const shape of SHAPE_DEFINITIONS) {
    assert.ok(shape.label.length > 0, `${shape.id} label`)
    assert.ok(shape.description.length > 0, `${shape.id} description`)
    const keys = shape.params.map((p) => p.key)
    assert.equal(new Set(keys).size, keys.length, `${shape.id} duplicate param keys`)
    assert.ok(keys.includes('minThicknessMm') && keys.includes('maxThicknessMm'), `${shape.id} thickness params`)
  }
})

test('number parameters have a valid range, a positive step and an in-range default', () => {
  for (const shape of SHAPE_DEFINITIONS) {
    for (const p of shape.params) {
      if (p.kind !== 'number') continue
      assert.ok(p.min < p.max, `${shape.id}.${p.key} min < max`)
      assert.ok(p.step > 0, `${shape.id}.${p.key} step`)
      assert.ok(p.default >= p.min && p.default <= p.max, `${shape.id}.${p.key} default in range`)
      const steps = (p.default - p.min) / p.step
      assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `${shape.id}.${p.key} default on a step`)
    }
  }
})

test('select parameters list their default as an option', () => {
  for (const shape of SHAPE_DEFINITIONS) {
    for (const p of shape.params) {
      if (p.kind !== 'select') continue
      assert.ok(p.options.length >= 2, `${shape.id}.${p.key} options`)
      assert.ok(p.options.some((o) => o.value === p.default), `${shape.id}.${p.key} default option`)
    }
  }
})

test('default thickness range is valid for every shape', () => {
  for (const id of LAMP_SHAPE_IDS) {
    const params = defaultParams(id)
    assert.ok((params.maxThicknessMm as number) > (params.minThicknessMm as number), `${id} thickness range`)
  }
})

test('the implemented flag matches the registered generators', () => {
  for (const shape of SHAPE_DEFINITIONS) {
    assert.equal(shape.implemented, Boolean(GENERATORS[shape.id]), `${shape.id} implemented flag`)
  }
})

test('getShapeDefinition and isLampShapeId', () => {
  assert.equal(getShapeDefinition('heart').id, 'heart')
  assert.throws(() => getShapeDefinition('nope' as never))
  assert.equal(isLampShapeId('cylinder'), true)
  assert.equal(isLampShapeId('sphere'), false)
  assert.equal(isLampShapeId(42), false)
})

test('resolveParams clamps, snaps, drops unknown keys and fixes thickness order', () => {
  const { params, issues } = resolveParams('cylinder', {
    diameterMm: 9999,
    heightMm: 'abc' as never,
    baseHeightMm: 61,
    bogus: 1 as never,
    minThicknessMm: 2,
    maxThicknessMm: 1.5,
  })
  assert.equal(params.diameterMm, 250)
  assert.equal(params.heightMm, 130)
  assert.equal(params.baseHeightMm, 60)
  assert.equal('bogus' in params, false)
  assert.ok((params.maxThicknessMm as number) > (params.minThicknessMm as number))
  assert.ok(issues.length >= 3)
})

test('resolveParams returns full defaults for empty input', () => {
  assert.deepEqual(resolveParams('flat', undefined).params, defaultParams('flat'))
  assert.equal(resolveParams('flat', undefined).issues.length, 0)
})

test('resolveParams rejects wrong types for toggles and unknown select choices', () => {
  const { params, issues } = resolveParams('cylinder', { topRing: 'yes' as never, lighting: 'sideways' })
  assert.equal(params.topRing, true)
  assert.equal(params.lighting, 'base')
  assert.equal(issues.length, 2)
})
