import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDesignInput } from '../src/modules/customizer/designValidator.js'
import { calculateTotalCustomizationPriceCents } from '../src/modules/settings/pricingCalculator.js'
import { validDesign } from './helpers.js'

const rejects = (overrides, pattern) =>
  assert.throws(() => validateDesignInput(validDesign(overrides)), (err) => err.status === 400 && pattern.test(err.message), `expected 400 ${pattern}`)

test('a valid design is canonicalised from the server palette, not the client labels', () => {
  const { params, title } = validateDesignInput(validDesign())
  assert.deepEqual(params.color, { label: 'White', hex: '#F5F3EE' })
  assert.deepEqual(params.textColor, { label: 'Black', hex: '#1A1A1A' })
  assert.equal(title, 'Name keychain "Alex"')
  assert.equal(params.keyringPosition, 'left')
  assert.equal(params.allowDisconnected, false)
})

test('the same design always hashes the same way, regardless of client key order, labels or hex case', () => {
  const a = validateDesignInput(validDesign())
  const b = validateDesignInput({ ...validDesign({ color: '#F5F3EE', textColor: { label: 'x', hex: '#1a1a1a' } }) })
  assert.equal(a.paramsHash, b.paramsHash)
  assert.notEqual(a.paramsHash, validateDesignInput(validDesign({ text: 'Alexa' })).paramsHash)
})

test('engine parameters are derived on the server', () => {
  const { engineParams } = validateDesignInput(validDesign({ size: 'Large (7 cm)', thickness: 'premium', styleId: 'bubble', keyringPosition: 'top' }))
  assert.equal(engineParams.textSizeMm, 22) // round(7 * 3.2)
  assert.equal(engineParams.baseThicknessMm, 3.6)
  assert.equal(engineParams.styleId, 'bubble')
  assert.equal(engineParams.keyringPosition, 'top')
  assert.equal(engineParams.fontId, 'bungee')
  assert.equal(engineParams.subtitleFontId, 'bungee')
})

test('templates without selectable styles use the default style; nameplates have no keyring', () => {
  const plate = validateDesignInput(validDesign({ templateId: 'nameplate', styleId: undefined, material: 'Acrylic', color: '#EEF2F3', textColor: '#161412', size: 'Desk (15 cm)', keyringPosition: undefined, subtitle: 'Dr' }))
  assert.equal(plate.params.styleId, null)
  assert.equal(plate.engineParams.styleId, 'contour')
  assert.equal('keyringPosition' in plate.engineParams, false)
  assert.equal(plate.params.subtitle, 'Dr')
})

test('text rules', () => {
  rejects({ text: '' }, /text is required/)
  rejects({ text: '   ' }, /text is required/)
  rejects({ text: 'x'.repeat(25) }, /at most 24/)
  rejects({ text: 'bad\u0000text' }, /cannot be printed/)
  rejects({ text: 123 }, /must be a string/)
  assert.equal(validateDesignInput(validDesign({ text: '  Alex  ' })).params.text, 'Alex')
  assert.equal(validateDesignInput(validDesign({ text: 'x'.repeat(24) })).params.text.length, 24)
})

test('subtitle only where the template supports it', () => {
  assert.equal(validateDesignInput(validDesign({ subtitle: 'Est. 2026' })).params.subtitle, 'Est. 2026')
  rejects({ templateId: 'articulated-name', subtitle: 'nope', styleId: undefined, size: 'Large (7 cm)' }, /does not support a subtitle/)
})

test('template, style, font, material, colour, size, thickness and keyring are all allow-listed', () => {
  rejects({ templateId: 'magnet' }, /not a supported template/)
  rejects({ templateId: undefined }, /not a supported template/)
  rejects({ styleId: 'plain' }, /styleId is not available/)
  rejects({ fontId: 'comic-sans' }, /not a supported font/)
  rejects({ material: 'Wood' }, /material is not available/)
  rejects({ material: 'Acrylic' }, /material is not available/) // not offered for keychains
  rejects({ color: '#123456' }, /not available for the selected material/)
  rejects({ textColor: { hex: '#C9A227' } }, /not available for the selected material/) // Silk colour on Standard PLA
  rejects({ color: undefined }, /color is required/)
  rejects({ size: 'Huge (50 cm)' }, /size is not available/)
  rejects({ size: 'Desk (15 cm)' }, /size is not available/) // a nameplate size on a keychain
  rejects({ thickness: 'ultra' }, /thickness is not a supported/)
  rejects({ keyringPosition: 'middle' }, /keyringPosition is not supported/)
  rejects({ allowDisconnected: 'yes' }, /allowDisconnected/)
})

test('articulated names need an articulated-capable font and a supported size', () => {
  const base = { templateId: 'articulated-name', styleId: undefined, size: 'Medium (5.5 cm)' }
  assert.equal(validateDesignInput(validDesign({ ...base, fontId: 'montserrat' })).params.fontId, 'montserrat')
  rejects({ ...base, fontId: 'nunito' }, /cannot be used for an articulated name/)
  rejects({ ...base, fontId: 'bungee', size: 'Small (4 cm)' }, /size is not available/)
})

test('a nameplate rejects a keyring position', () => {
  rejects({ templateId: 'nameplate', styleId: undefined, material: 'Acrylic', color: '#EEF2F3', textColor: '#161412', size: 'Desk (15 cm)', keyringPosition: 'left' }, /no keyring hole/)
})

test('non-object input is rejected', () => {
  for (const input of [null, undefined, 'x', 5, []]) assert.throws(() => validateDesignInput(input), (err) => err.status === 400)
})

test('price is per non-space character (name + subtitle), matching the existing calculator', () => {
  const { params } = validateDesignInput(validDesign({ text: 'AB C', subtitle: 'D E' }))
  assert.equal(calculateTotalCustomizationPriceCents(params.text, params.subtitle, 500), 5 * 500)
})

test('an NFC pocket size is optional, validated, and passed to the engine', () => {
  const none = validateDesignInput(validDesign())
  assert.equal('nfcPocketMm' in none.params, false)
  assert.equal('nfcPocketMm' in none.engineParams, false)
  // "no pocket" spelled any way leaves the hash of existing designs untouched.
  for (const zero of [0, null, false]) {
    assert.equal(validateDesignInput(validDesign({ nfcPocketMm: zero })).paramsHash, none.paramsHash)
  }
  const withNfc = validateDesignInput(validDesign({ nfcPocketMm: 13 }))
  assert.equal(withNfc.params.nfcPocketMm, 13)
  assert.equal(withNfc.engineParams.nfcPocketMm, 13)
  assert.notEqual(withNfc.paramsHash, none.paramsHash)
})

test('an unsupported NFC sticker size, or a template without the option, is refused', () => {
  rejects({ nfcPocketMm: 15 }, /not a supported sticker size/)
  rejects({ nfcPocketMm: '13' }, /not a supported sticker size/)
  rejects({ templateId: 'articulated-name', styleId: undefined, subtitle: '', nfcPocketMm: 13 }, /no NFC pocket option/)
  rejects({ templateId: 'nameplate', styleId: undefined, material: 'Acrylic', color: '#EEF2F3', textColor: '#161412', size: 'Desk (15 cm)', keyringPosition: undefined, nfcPocketMm: 13 }, /no NFC pocket option/)
})

test('initial + name charm: needs one initial, keeps it in params, and the disc size comes from the size label', () => {
  const charm = (overrides = {}) => validDesign({ templateId: 'initial-disc', styleId: undefined, keyringPosition: undefined, initialText: 'n', ...overrides })
  const ok = validateDesignInput(charm({ text: 'Noah', size: 'Large (7 cm)' }))
  assert.equal(ok.params.initialText, 'n')
  assert.equal(ok.params.styleId, null)
  assert.equal(ok.engineParams.initialText, 'n')
  assert.equal(ok.engineParams.discDiameterMm, 70)
  assert.equal(validateDesignInput(charm({ size: 'Small (4 cm)' })).engineParams.discDiameterMm, 40)
  assert.equal(validateDesignInput(charm({ size: 'Medium (5.5 cm)' })).engineParams.discDiameterMm, 55)
  assert.equal(ok.title, 'Initial + name charm "Noah"')
})

test('initial + name charm: bad input is refused', () => {
  const charm = (overrides = {}) => validDesign({ templateId: 'initial-disc', styleId: undefined, keyringPosition: undefined, initialText: 'N', ...overrides })
  const rejectsCharm = (overrides, pattern) => assert.throws(() => validateDesignInput(charm(overrides)), (err) => err.status === 400 && pattern.test(err.message))
  rejectsCharm({ initialText: undefined }, /initialText is required/)
  rejectsCharm({ initialText: '' }, /initialText is required/)
  rejectsCharm({ initialText: 'NO' }, /at most 1 characters/)
  rejectsCharm({ text: 'A name that is too long' }, /text can be at most 16 characters/)
  rejectsCharm({ subtitle: 'x' }, /does not support a subtitle/)
  rejectsCharm({ nfcPocketMm: 17 }, /nfcPocketMm is not a supported sticker size/)
  // other templates must not accept an initial
  rejects({ initialText: 'N' }, /has no initial letter/)
})

test('the new charm template is hidden from the default options and offered only to the charms page', async () => {
  const { buildPublicOptions } = await import('../src/modules/customizer/designOptions.js')
  const standard = buildPublicOptions().templates.map((t) => t.id)
  assert.deepEqual(standard, ['name-keychain', 'articulated-name', 'nameplate'])
  const charms = buildPublicOptions({ forCharms: true }).templates
  assert.deepEqual(charms.map((t) => t.id), ['initial-disc', 'circle-name', 'initial-centre', 'heart-name', 'spinner', 'licence-plate'])
  assert.equal(charms[0].requiresInitial, true)
  assert.equal(charms[0].maxTextLength, 16)
})

test('circle name: needs an initial and a third (accent) colour, which land in params and engineParams', () => {
  const circle = (overrides = {}) =>
    validDesign({ templateId: 'circle-name', styleId: undefined, keyringPosition: undefined, initialText: 'N', accentColor: '#F5F3EE', ...overrides })
  const { params, engineParams } = validateDesignInput(circle())
  assert.equal(params.initialText, 'N')
  assert.equal(params.accentColor.hex.toLowerCase(), '#f5f3ee')
  assert.equal(engineParams.initialText, 'N')
  assert.equal(engineParams.discDiameterMm, 55)
  assert.throws(() => validateDesignInput(circle({ accentColor: undefined })), /accentColor/)
  assert.throws(() => validateDesignInput(circle({ accentColor: '#123456' })), /accentColor/)
  assert.throws(() => validateDesignInput(circle({ initialText: 'NN' })), /initialText/)
  assert.throws(() => validateDesignInput(circle({ text: 'A'.repeat(21) })), /text/)
  validateDesignInput(circle({ text: 'A'.repeat(20) }))
})

test('accentColor is rejected on templates without a third colour, and old params stay unchanged', () => {
  assert.throws(() => validateDesignInput(validDesign({ accentColor: '#F5F3EE' })), /third colour/)
  assert.equal('accentColor' in validateDesignInput(validDesign()).params, false)
})

test('every charm accepts an NFC pocket and pass it to the engine', () => {
  for (const templateId of ['initial-disc', 'circle-name', 'initial-centre', 'licence-plate']) {
    const needsInitial = ['initial-disc', 'circle-name', 'initial-centre'].includes(templateId)
    const needsAccent = ['circle-name', 'licence-plate'].includes(templateId)
    const design = validDesign({ templateId, styleId: undefined, keyringPosition: undefined, text: templateId === 'licence-plate' ? 'TN09AB' : 'Alex', ...(needsInitial ? { initialText: 'N' } : {}), ...(needsAccent ? { accentColor: '#F5F3EE' } : {}), nfcPocketMm: 20 })
    const { params, engineParams } = validateDesignInput(design)
    assert.equal(params.nfcPocketMm, 20)
    assert.equal(engineParams.nfcPocketMm, 20)
    assert.throws(() => validateDesignInput({ ...design, nfcPocketMm: 17 }), /nfcPocketMm/)
  }
})

test('new charm templates: initial at the centre, heart name and licence plate', () => {
  const base = { styleId: undefined, keyringPosition: undefined }
  const centre = validateDesignInput(validDesign({ ...base, templateId: 'initial-centre', initialText: 'N' }))
  assert.equal(centre.engineParams.initialText, 'N')
  assert.equal(centre.engineParams.discDiameterMm, 55)
  assert.throws(() => validateDesignInput(validDesign({ ...base, templateId: 'initial-centre' })), /initialText/)
  assert.throws(() => validateDesignInput(validDesign({ ...base, templateId: 'initial-centre', initialText: 'N', text: 'A'.repeat(15) })), /text/)

  const heart = validateDesignInput(validDesign({ ...base, templateId: 'heart-name', text: 'Mia & Leo', accentColor: '#F5F3EE' }))
  assert.equal(heart.engineParams.discDiameterMm, 55)
  assert.equal(heart.params.text, 'Mia & Leo')
  assert.throws(() => validateDesignInput(validDesign({ ...base, templateId: 'heart-name', text: 'Ava', accentColor: '#F5F3EE', nfcPocketMm: 13 })), /nfc/i)
  assert.equal('initialText' in heart.params, false)
  assert.throws(() => validateDesignInput(validDesign({ ...base, templateId: 'heart-name', accentColor: '#F5F3EE', initialText: 'A' })), /no initial/)

  const spinner = validateDesignInput(validDesign({ ...base, templateId: 'spinner', text: 'Noah', initialText: 'N', accentColor: '#F5F3EE' }))
  assert.equal(spinner.engineParams.initialText, 'N')
  assert.throws(() => validateDesignInput(validDesign({ ...base, templateId: 'spinner', text: 'Noah', accentColor: '#F5F3EE' })), /initialText/)
  assert.throws(() => validateDesignInput(validDesign({ ...base, templateId: 'spinner', text: 'Noah', initialText: 'N', accentColor: '#F5F3EE', nfcPocketMm: 13 })), /nfc/i)

  const plate = (o = {}) => validDesign({ ...base, templateId: 'licence-plate', text: 'TN09AB1234', accentColor: '#F5F3EE', ...o })
  const ok = validateDesignInput(plate())
  assert.equal(ok.params.regionText, 'IND')
  assert.equal(ok.engineParams.regionText, 'IND')
  assert.equal(validateDesignInput(plate({ regionText: 'USA' })).params.regionText, 'USA')
  assert.throws(() => validateDesignInput(plate({ regionText: 'ind' })), /regionText/)
  assert.throws(() => validateDesignInput(plate({ regionText: 'INDIA' })), /regionText/)
  assert.throws(() => validateDesignInput(plate({ text: 'tn09' })), /capital letters/)
  assert.throws(() => validateDesignInput(plate({ text: 'ABCDEFGHIJK' })), /not counting spaces/)
  assert.throws(() => validateDesignInput(plate({ accentColor: undefined })), /accentColor/)
  assert.throws(() => validateDesignInput(validDesign({ regionText: 'IND' })), /no region code/)
})

test('charms use their own size list, never the Name Keychain one', () => {
  const charm = (size) => validDesign({ templateId: 'initial-disc', styleId: undefined, keyringPosition: undefined, initialText: 'N', size })
  const keychainSizes = [{ name: 'smaller 12inch', priceCents: 10000 }]
  // Keychain-only admin sizes do not leak into charms: the built-in charm sizes apply.
  assert.throws(() => validateDesignInput(charm('smaller 12inch'), { sizes: keychainSizes }), (err) => err.status === 400)
  assert.equal(validateDesignInput(charm('Medium (5.5 cm)'), { sizes: keychainSizes }).params.size, 'Medium (5.5 cm)')
  // Admin-set charm sizes replace the built-in ones.
  const charmSizes = [{ name: 'Tiny (3 cm)', priceCents: 0 }]
  assert.equal(validateDesignInput(charm('Tiny (3 cm)'), { sizes: keychainSizes, charmSizes }).params.size, 'Tiny (3 cm)')
  assert.throws(() => validateDesignInput(charm('Medium (5.5 cm)'), { sizes: keychainSizes, charmSizes }), (err) => err.status === 400)
})

test('the Name Keychain still uses its own admin sizes', () => {
  const keychainSizes = [{ name: 'smaller 12inch', priceCents: 10000 }]
  assert.equal(validateDesignInput(validDesign({ size: 'smaller 12inch' }), { sizes: keychainSizes, charmSizes: [{ name: 'Tiny (3 cm)', priceCents: 0 }] }).params.size, 'smaller 12inch')
})

test('charms use their own thickness list, never the Name Keychain one', () => {
  const charm = (thickness) => validDesign({ templateId: 'initial-disc', styleId: undefined, keyringPosition: undefined, initialText: 'N', thickness })
  const keychainThicknesses = [{ name: 'Standard', priceCents: 12000 }, { name: 'Premium', priceCents: 15000 }]
  // Keychain-only admin thicknesses do not leak into charms: the built-in ones apply.
  assert.equal(validateDesignInput(charm('standard'), { thicknesses: keychainThicknesses }).params.thickness, 'standard')
  assert.throws(() => validateDesignInput(charm('Premium'), { thicknesses: keychainThicknesses }), (err) => err.status === 400)
  // Admin-set charm thicknesses replace the built-in ones.
  const charmThicknesses = [{ name: 'Thin', priceCents: 0 }]
  assert.equal(validateDesignInput(charm('Thin'), { thicknesses: keychainThicknesses, charmThicknesses }).params.thickness, 'Thin')
  // The Name Keychain still uses its own list.
  assert.equal(validateDesignInput(validDesign({ thickness: 'Premium' }), { thicknesses: keychainThicknesses, charmThicknesses }).params.thickness, 'Premium')
})

test('spinner options: shape, gap, ring width and back text are validated and kept', () => {
  const spinnerDesign = (o = {}) => validDesign({ styleId: undefined, keyringPosition: undefined, templateId: 'spinner', text: 'Noah', initialText: 'N', accentColor: '#F5F3EE', ...o })
  const plain = validateDesignInput(spinnerDesign())
  assert.equal(plain.engineParams.spinnerShape, 'circle')
  assert.equal(plain.engineParams.spinnerGapMm, 0.45)
  assert.equal(plain.engineParams.spinnerRingMm, 3.5)
  assert.equal('backText' in plain.params, false)
  const custom = validateDesignInput(spinnerDesign({ spinnerShape: 'hexagon', spinnerGapMm: 0.5, spinnerRingMm: 4, backText: 'Love' }))
  assert.equal(custom.params.spinnerShape, 'hexagon')
  assert.equal(custom.engineParams.backText, 'Love')
  assert.notEqual(custom.paramsHash, plain.paramsHash)
  assert.throws(() => validateDesignInput(spinnerDesign({ spinnerShape: 'star' })), /spinnerShape/)
  assert.throws(() => validateDesignInput(spinnerDesign({ spinnerGapMm: 0.1 })), /spinnerGapMm/)
  assert.throws(() => validateDesignInput(spinnerDesign({ spinnerRingMm: 9 })), /spinnerRingMm/)
  assert.throws(() => validateDesignInput(spinnerDesign({ backText: 'x'.repeat(13) })), /backText/)
  assert.throws(() => validateDesignInput(validDesign({ templateId: 'name-keychain', spinnerShape: 'heart' })), /no spinner options/)
})
