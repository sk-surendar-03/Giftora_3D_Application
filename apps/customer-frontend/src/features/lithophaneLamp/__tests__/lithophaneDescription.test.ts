import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error plain JS module without types
import { describeLithophane, isLampCreatorDesign, lithophaneTemplateName } from '../../../components/design/lithophaneDescription.js'

const rows = (templateId: string, config: unknown) => Object.fromEntries(describeLithophane(templateId, config).map((r: any) => [r.label, r.value]))

describe('cart / checkout / order description of a lithophane line', () => {
  it('names every lamp creator and every original Photo Lamp template', () => {
    for (const id of ['lamp_flat', 'lamp_frame', 'lamp_cylinder', 'lamp_box', 'lamp_arc', 'lamp_polygon', 'lamp_lampshade', 'lamp_ball', 'lamp_ornament', 'lamp_heart']) {
      assert.ok(!/lamp_/.test(lithophaneTemplateName(id)), id)
      assert.equal(isLampCreatorDesign(id), true)
    }
    for (const id of ['cylinder', 'rectangle', 'prism_4', 'heart', 'curved', 'moon', 'lantern_6', 'medallion', 'carousel_3']) {
      assert.ok(lithophaneTemplateName(id).length > 3, id)
      assert.equal(isLampCreatorDesign(id), false)
    }
    assert.equal(lithophaneTemplateName('lamp_new_thing'), 'New thing')
    assert.equal(lithophaneTemplateName(undefined), 'Lithophane Lamp')
  })

  it('shows size, base and light for a lamp creator design', () => {
    const r = rows('lamp_cylinder', {
      base: { type: 'printed' },
      lighting: { puckType: 'warm_white' },
      lamp: { shapeId: 'cylinder', params: { diameterMm: 90, heightMm: 120 } },
    })
    assert.equal(r.Shape, 'Cylinder Lamp')
    assert.equal(r.Size, 'Ø90 × 120 mm')
    assert.equal(r.Base, 'Printed base')
    assert.equal(r.Light, 'Warm white LED')
  })

  it('shows a width x height size for panels and reads original Photo Lamp dimensions', () => {
    assert.equal(rows('lamp_flat', { lamp: { params: { widthMm: 100, heightMm: 130 } } }).Size, '100 × 130 mm')
    const legacy = rows('rectangle', { dimensions: { widthMm: 90, heightMm: 120 }, base: { type: 'none' }, lighting: { puckType: 'none' } })
    assert.equal(legacy.Shape, 'Rectangular Light Box')
    assert.equal(legacy.Size, '90 × 120 mm')
    assert.equal(legacy.Base, 'No base')
    assert.equal(legacy.Light, 'No LED')
  })

  it('never throws and always shows the shape, whatever the stored config looks like', () => {
    for (const config of [undefined, null, 'x', 42, {}, { dimensions: 5, lamp: 7 }, { lamp: { params: null } }]) {
      const out = describeLithophane('lamp_ball', config)
      assert.equal(out[0].label, 'Shape')
      assert.equal(out[0].value, 'Ball Lamp')
    }
  })
})
