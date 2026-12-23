import { createHash } from 'node:crypto'
import { HttpError } from '../../utils/httpError.js'
import {
  DEFAULT_KEYRING_POSITION,
  DEFAULT_STYLE_ID,
  FONTS,
  KEYRING_POSITIONS,
  MATERIALS,
  MAX_TEXT_LENGTH,
  NFC_POCKET_SIZES_MM,
  SPINNER_BACK_TEXT_MAX,
  SPINNER_GAP_RANGE_MM,
  SPINNER_RING_RANGE_MM,
  SPINNER_SHAPES,
  TEMPLATES,
  THICKNESSES,
  discDiameterMmForSize,
  textSizeMmForSize,
} from './designOptions.js'

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/

function bad(message) {
  return new HttpError(400, message)
}

function cleanText(value, field, { required, max = MAX_TEXT_LENGTH }) {
  if (value === undefined || value === null) value = ''
  if (typeof value !== 'string') throw bad(`${field} must be a string.`)
  const text = value.normalize('NFC').trim()
  if (CONTROL_CHARS.test(text)) throw bad(`${field} contains characters that cannot be printed.`)
  if ([...text].length > max) throw bad(`${field} can be at most ${max} characters.`)
  if (required && text.length === 0) throw bad(`${field} is required.`)
  return text
}

function pickPaletteColor(input, palette, adminColors, field) {
  const hex = typeof input === 'string' ? input : input?.hex
  if (typeof hex !== 'string') throw bad(`${field} is required.`)
  const normalHex = hex.trim().toLowerCase()
  // Check admin colors first (if any are configured)
  if (adminColors.length > 0) {
    const adminMatch = adminColors.find((c) => c.hex.toLowerCase() === normalHex)
    if (adminMatch) return { label: adminMatch.name, hex: adminMatch.hex }
  }
  // Fall back to hardcoded material palette
  const match = palette.find((color) => color.hex.toLowerCase() === normalHex)
  if (!match) throw bad(`${field} is not available for the selected material.`)
  return { label: match.label, hex: match.hex }
}

/**
 * Validates a customer's design against the server's allow-lists and returns
 * the canonical design, the exact geometry-engine parameters, and a title.
 * Nothing the client sends about price, labels or derived values is trusted.
 *
 * @param {object} input  Raw design from the client
 * @param {object} [adminSettings]  Admin-configured palette overrides
 *   { colors: [{name, hex}], sizes: [{name, priceCents}], thicknesses: [{name, priceCents}] }
 */
export function validateDesignInput(input, adminSettings = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('A design object is required.')

  const adminColors = Array.isArray(adminSettings.colors) ? adminSettings.colors : []
  const keychainSizes = Array.isArray(adminSettings.sizes) ? adminSettings.sizes : []
  const charmSizes = Array.isArray(adminSettings.charmSizes) ? adminSettings.charmSizes : []
  const keychainThicknesses = Array.isArray(adminSettings.thicknesses) ? adminSettings.thicknesses : []
  const charmThicknesses = Array.isArray(adminSettings.charmThicknesses) ? adminSettings.charmThicknesses : []

  const template = TEMPLATES[input.templateId]
  if (!template) throw bad('templateId is not a supported template.')

  const text = cleanText(input.text, 'text', { required: true, max: template.maxTextLength ?? MAX_TEXT_LENGTH })
  // Number-plate style: capital letters, digits, spaces and hyphens only.
  if (template.uppercaseText && !/^[A-Z0-9 -]+$/.test(text)) throw bad('text must be capital letters, digits, spaces or hyphens for this template.')
  if (template.maxNonSpaceText && text.replace(/ /g, '').length > template.maxNonSpaceText) throw bad(`text can be at most ${template.maxNonSpaceText} characters, not counting spaces.`)

  // Region code on a licence plate strip (e.g. IND). Left out of params for other templates.
  let regionText = ''
  if (template.supportsRegionText) {
    regionText = cleanText(input.regionText ?? 'IND', 'regionText', { required: true, max: 3 })
    if (!/^[A-Z]{1,3}$/.test(regionText)) throw bad('regionText must be 1 to 3 capital letters.')
  } else if (input.regionText !== undefined && input.regionText !== null && input.regionText !== '') {
    throw bad(`The ${template.name} template has no region code.`)
  }

  // Charm templates with a big initial: exactly one character, kept in params.
  // Other templates leave it out so their design hashes never change.
  let initialText = ''
  if (template.requiresInitial) {
    initialText = cleanText(input.initialText, 'initialText', { required: true, max: 1 })
  } else if (input.initialText !== undefined && input.initialText !== null && input.initialText !== '') {
    throw bad(`The ${template.name} template has no initial letter.`)
  }
  // Spinner charm: ring shape, the gap around the disc, the ring width and optional text on the back of the disc.
  let spinner = null
  if (template.supportsSpinnerOptions) {
    const shape = input.spinnerShape ?? 'circle'
    if (!SPINNER_SHAPES.includes(shape)) throw bad('spinnerShape is not a supported shape.')
    const gapMm = input.spinnerGapMm ?? SPINNER_GAP_RANGE_MM.default
    const ringMm = input.spinnerRingMm ?? SPINNER_RING_RANGE_MM.default
    if (typeof gapMm !== 'number' || !Number.isFinite(gapMm) || gapMm < SPINNER_GAP_RANGE_MM.min || gapMm > SPINNER_GAP_RANGE_MM.max) throw bad(`spinnerGapMm must be between ${SPINNER_GAP_RANGE_MM.min} and ${SPINNER_GAP_RANGE_MM.max} mm.`)
    if (typeof ringMm !== 'number' || !Number.isFinite(ringMm) || ringMm < SPINNER_RING_RANGE_MM.min || ringMm > SPINNER_RING_RANGE_MM.max) throw bad(`spinnerRingMm must be between ${SPINNER_RING_RANGE_MM.min} and ${SPINNER_RING_RANGE_MM.max} mm.`)
    const backText = cleanText(input.backText, 'backText', { required: false, max: SPINNER_BACK_TEXT_MAX })
    spinner = { spinnerShape: shape, spinnerGapMm: Math.round(gapMm * 100) / 100, spinnerRingMm: Math.round(ringMm * 100) / 100, ...(backText ? { backText } : {}) }
  } else if (['spinnerShape', 'spinnerGapMm', 'spinnerRingMm', 'backText'].some((key) => input[key] !== undefined && input[key] !== null && input[key] !== '')) {
    throw bad(`The ${template.name} template has no spinner options.`)
  }
  const subtitle = cleanText(input.subtitle, 'subtitle', { required: false })
  if (subtitle && !template.supportsSubtitle) throw bad(`The ${template.name} template does not support a subtitle.`)

  let styleId = null
  if (template.styles.length > 0) {
    if (!template.styles.includes(input.styleId)) throw bad('styleId is not available for this template.')
    styleId = input.styleId
  }

  const font = FONTS[input.fontId]
  if (!font) throw bad('fontId is not a supported font.')
  if (template.requiresArticulatedFont && !font.supportsArticulated) {
    throw bad(`${font.name} cannot be used for an articulated name.`)
  }

  if (!template.materials.includes(input.material)) throw bad('material is not available for this template.')
  const palette = MATERIALS[input.material].colors
  const color = pickPaletteColor(input.color, palette, adminColors, 'color')
  const textColor = pickPaletteColor(input.textColor, palette, adminColors, 'textColor')
  // Third colour (the circle charm's initial). Left out of params for every other template.
  let accentColor = null
  if (template.supportsAccentColor) {
    accentColor = pickPaletteColor(input.accentColor, palette, adminColors, 'accentColor')
  } else if (input.accentColor !== undefined && input.accentColor !== null) {
    throw bad(`The ${template.name} template has no third colour.`)
  }

  // Size: accept admin-configured sizes if any, else fall back to template sizes.
  // Charm templates use their own size list, never the Name Keychain one.
  const adminSizes = template.charmOnly ? charmSizes : keychainSizes
  if (adminSizes.length > 0) {
    if (!adminSizes.some((s) => s.name === input.size)) throw bad('size is not available.')
  } else {
    if (!template.sizes.includes(input.size)) throw bad('size is not available for this template.')
  }

  // Thickness: accept admin-configured thicknesses if any, else fall back to hardcoded.
  // Charm templates use their own list, never the Name Keychain one.
  const adminThicknesses = template.charmOnly ? charmThicknesses : keychainThicknesses
  let thickness
  if (adminThicknesses.length > 0) {
    if (!adminThicknesses.some((t) => t.name === input.thickness)) throw bad('thickness is not a supported option.')
    // Use standard baseThicknessMm as the geometry default for admin-defined thicknesses
    thickness = THICKNESSES.standard
  } else {
    thickness = THICKNESSES[input.thickness]
    if (!thickness) throw bad('thickness is not a supported option.')
  }

  let keyringPosition = null
  if (template.supportsKeyring) {
    const position = input.keyringPosition ?? DEFAULT_KEYRING_POSITION
    if (!KEYRING_POSITIONS.includes(position)) throw bad('keyringPosition is not supported.')
    keyringPosition = position
  } else if (input.keyringPosition !== undefined && input.keyringPosition !== null) {
    throw bad(`The ${template.name} template has no keyring hole.`)
  }

  // Optional NFC sticker pocket. Absent, null, 0 and false all mean "none", and
  // only then is the field left out of params, so existing designs keep the
  // same hash.
  let nfcPocketMm = 0
  if (input.nfcPocketMm !== undefined && input.nfcPocketMm !== null && input.nfcPocketMm !== 0 && input.nfcPocketMm !== false) {
    if (!template.supportsNfc) throw bad(`The ${template.name} template has no NFC pocket option.`)
    if (!NFC_POCKET_SIZES_MM.includes(input.nfcPocketMm)) throw bad('nfcPocketMm is not a supported sticker size.')
    nfcPocketMm = input.nfcPocketMm
  }

  if (input.allowDisconnected !== undefined && typeof input.allowDisconnected !== 'boolean') {
    throw bad('allowDisconnected must be true or false.')
  }

  // Fixed key order: the same design always serialises (and hashes) the same way.
  const params = {
    templateId: input.templateId,
    styleId,
    text,
    subtitle,
    fontId: input.fontId,
    material: input.material,
    color,
    textColor,
    size: input.size,
    thickness: input.thickness,
    keyringPosition,
    ...(initialText ? { initialText } : {}),
    ...(accentColor ? { accentColor } : {}),
    ...(regionText ? { regionText } : {}),
    ...(spinner ?? {}),
    ...(nfcPocketMm ? { nfcPocketMm } : {}),
    allowDisconnected: input.allowDisconnected === true,
  }

  // What the customiser hands the geometry engine (on top of its defaults).
  const engineParams = {
    text,
    subtitle,
    subtitleFontId: input.fontId,
    fontId: input.fontId,
    templateId: input.templateId,
    styleId: styleId ?? DEFAULT_STYLE_ID,
    textSizeMm: textSizeMmForSize(input.size),
    baseThicknessMm: thickness.baseThicknessMm,
    ...(keyringPosition ? { keyringPosition } : {}),
    ...(initialText ? { initialText } : {}),
    ...(regionText ? { regionText } : {}),
    ...(spinner ?? {}),
    ...(template.charmOnly ? { discDiameterMm: discDiameterMmForSize(input.size) } : {}),
    ...(nfcPocketMm ? { nfcPocketMm } : {}),
  }

  return {
    params,
    engineParams,
    title: `${template.name} "${text}"`,
    paramsHash: hashParams(params),
  }
}

export function hashParams(params) {
  return createHash('sha256').update(JSON.stringify(params)).digest('hex')
}
