// The single server-side allow-list for standalone custom designs. Every ID
// and label here mirrors what the customer frontend's geometry engine
// (apps/customer-frontend/src/features/customiser/geometry) supports; a parity
// test (test/designOptions.parity.test.js) fails if the two drift apart.

export const DESIGN_SCHEMA_VERSION = 1
export const MAX_TEXT_LENGTH = 24

export const MAX_STL_BYTES = Number(process.env.MAX_STL_BYTES) || 30 * 1024 * 1024
export const MAX_PREVIEW_BYTES = Number(process.env.MAX_PREVIEW_BYTES) || 512 * 1024

const STANDARD_PLA_COLORS = [
  { label: 'White', hex: '#F5F3EE' },
  { label: 'Black', hex: '#1A1A1A' },
  { label: 'Red', hex: '#B33A3A' },
  { label: 'Natural', hex: '#E8D9B5' },
]
const SILK_METALLIC_PLA_COLORS = [
  { label: 'Gold', hex: '#C9A227' },
  { label: 'Silver', hex: '#C0C0C0' },
  { label: 'Bronze', hex: '#8C6239' },
  { label: 'Copper', hex: '#B5651D' },
  { label: 'Steel Grey', hex: '#71797E' },
]
const METAL_COLORS = [
  { label: 'Steel Silver', hex: '#C4C8CC' },
  { label: 'Matte Black', hex: '#2A2A2A' },
  { label: 'Gold Finish', hex: '#B9923F' },
]
const ACRYLIC_COLORS = [
  { label: 'Clear', hex: '#EEF2F3' },
  { label: 'Frosted White', hex: '#F7F5F0' },
  { label: 'Black', hex: '#161412' },
]

export const MATERIALS = {
  'Standard PLA': { colors: STANDARD_PLA_COLORS },
  'Silk Metallic PLA': { colors: SILK_METALLIC_PLA_COLORS },
  Metal: { colors: METAL_COLORS },
  Acrylic: { colors: ACRYLIC_COLORS },
}

const KEYCHAIN_MATERIALS = ['Standard PLA', 'Silk Metallic PLA', 'Metal']
const NAMEPLATE_MATERIALS = ['Acrylic', 'Metal', 'Silk Metallic PLA']

// The engine's DEFAULT_PARAMS.styleId. Templates without selectable styles
// (articulated name, nameplate) are always built with this one.
export const DEFAULT_STYLE_ID = 'contour'

// NFC sticker sizes (mm) the back pocket can be cut for. Mirrors the engine's
// NFC_POCKET_SIZES_MM; whether a size actually fits is decided by the engine.
export const NFC_POCKET_SIZES_MM = [13, 20, 25]

export const TEMPLATES = {
  'name-keychain': {
    name: 'Name keychain',
    description: 'A backing contour that follows the name.',
    styles: ['contour', 'capsule', 'soft-tag', 'bubble', 'arch', 'ribbon', 'heart-split'],
    supportsSubtitle: true,
    supportsKeyring: true,
    supportsNfc: true,
    requiresArticulatedFont: false,
    materials: KEYCHAIN_MATERIALS,
    sizes: ['Small (4 cm)', 'Medium (5.5 cm)', 'Large (7 cm)'],
  },
  'articulated-name': {
    name: 'Articulated name',
    description: 'Separate letter-shaped bodies linked by compact captive print-in-place joints.',
    styles: [],
    supportsSubtitle: false,
    supportsKeyring: true,
    requiresArticulatedFont: true,
    materials: KEYCHAIN_MATERIALS,
    sizes: ['Medium (5.5 cm)', 'Large (7 cm)'],
  },
  nameplate: {
    name: 'Nameplate',
    description: 'A rounded sign with a tilted, embedded inscription.',
    styles: [],
    supportsSubtitle: true,
    supportsKeyring: false,
    requiresArticulatedFont: false,
    materials: NAMEPLATE_MATERIALS,
    sizes: ['Desk (15 cm)', 'Door (20 cm)'],
  },
  // Initial & Name Charms page only: hidden from the default options list, so
  // the Name Keychain page never sees it. Disc diameter comes from the size.
  'initial-disc': {
    name: 'Initial + name charm',
    description: 'A round disc with a big initial and the name written across it.',
    styles: [],
    supportsSubtitle: false,
    supportsKeyring: false,
    requiresArticulatedFont: false,
    charmOnly: true,
    supportsNfc: true,
    requiresInitial: true,
    maxTextLength: 16,
    materials: KEYCHAIN_MATERIALS,
    sizes: ['Small (4 cm)', 'Medium (5.5 cm)', 'Large (7 cm)'],
  },
  // A disc with the name written around the rim and a big initial in the
  // middle: three separately coloured parts (disc, name, initial).
  'circle-name': {
    name: 'Circle name charm',
    description: 'A round disc with the name written around the edge and an initial in the centre, in three colours.',
    styles: [],
    supportsSubtitle: false,
    supportsKeyring: false,
    requiresArticulatedFont: false,
    charmOnly: true,
    supportsNfc: true,
    requiresInitial: true,
    supportsAccentColor: true,
    maxTextLength: 20,
    materials: KEYCHAIN_MATERIALS,
    sizes: ['Small (4 cm)', 'Medium (5.5 cm)', 'Large (7 cm)'],
  },
  // The big initial letter is the keychain itself, with the name written across it.
  'initial-centre': {
    name: 'Initial at the centre',
    description: 'The initial letter itself is the charm, with the name written across the middle of it.',
    styles: [],
    supportsSubtitle: false,
    supportsKeyring: false,
    requiresArticulatedFont: false,
    charmOnly: true,
    supportsNfc: true,
    requiresInitial: true,
    maxTextLength: 14,
    materials: KEYCHAIN_MATERIALS,
    sizes: ['Small (4 cm)', 'Medium (5.5 cm)', 'Large (7 cm)'],
  },
  'heart-name': {
    name: 'Couple heart',
    description: 'A heart split in two by a zigzag crack, one half each. Write two names with an & between them.',
    styles: [],
    supportsSubtitle: false,
    supportsKeyring: false,
    requiresArticulatedFont: false,
    charmOnly: true,
    supportsNfc: false,
    supportsAccentColor: true,
    maxTextLength: 20,
    materials: KEYCHAIN_MATERIALS,
    sizes: ['Small (4 cm)', 'Medium (5.5 cm)', 'Large (7 cm)'],
  },
  // A ring with a disc that spins freely inside it (prints in one piece); big initial and the name on the disc.
  spinner: {
    name: 'Spinner',
    description: 'A ring with a disc that spins freely inside it, printed in one piece, with your initial and name on the disc.',
    styles: [],
    supportsSubtitle: false,
    supportsKeyring: false,
    requiresArticulatedFont: false,
    charmOnly: true,
    supportsNfc: false,
    requiresInitial: true,
    supportsAccentColor: true,
    supportsSpinnerOptions: true,
    maxTextLength: 16,
    materials: KEYCHAIN_MATERIALS,
    sizes: ['Small (4 cm)', 'Medium (5.5 cm)', 'Large (7 cm)'],
  },
  // Number-plate style tag: plate, text and border, and a coloured region strip (three colours).
  'licence-plate': {
    name: 'Licence plate',
    description: 'A number-plate keychain with your registration, a border and a coloured region strip.',
    styles: [],
    supportsSubtitle: false,
    supportsKeyring: false,
    requiresArticulatedFont: false,
    charmOnly: true,
    supportsNfc: true,
    supportsAccentColor: true,
    supportsRegionText: true,
    uppercaseText: true,
    maxNonSpaceText: 10,
    maxTextLength: 14,
    materials: KEYCHAIN_MATERIALS,
    sizes: ['Small (4 cm)', 'Medium (5.5 cm)', 'Large (7 cm)'],
  },
}

/** Spinner charm: outer ring shapes, and the ranges for the gap around the disc and the ring width (mm). */
export const SPINNER_SHAPES = ['circle', 'heart', 'rounded', 'square', 'oval', 'hexagon']
export const SPINNER_GAP_RANGE_MM = { min: 0.3, max: 0.8, default: 0.45 }
export const SPINNER_RING_RANGE_MM = { min: 2.5, max: 6, default: 3.5 }
export const SPINNER_BACK_TEXT_MAX = 12

/** Disc diameter in mm for the charm templates, from the size label ("Medium (5.5 cm)" -> 55). */
export function discDiameterMmForSize(sizeLabel) {
  const cm = parseCm(sizeLabel) ?? 5
  return Math.min(70, Math.max(40, Math.round(cm * 10)))
}

export const FONTS = {
  nunito: { name: 'Nunito', supportsArticulated: false },
  quicksand: { name: 'Quicksand', supportsArticulated: false },
  fredoka: { name: 'Fredoka', supportsArticulated: false },
  oswald: { name: 'Oswald', supportsArticulated: false },
  'bree-serif': { name: 'Bree Serif', supportsArticulated: false },
  baloo2: { name: 'Baloo 2', supportsArticulated: false },
  kalam: { name: 'Kalam', supportsArticulated: false },
  bungee: { name: 'Bungee', supportsArticulated: true },
  rubik: { name: 'Rubik Black', supportsArticulated: true },
  montserrat: { name: 'Montserrat Black', supportsArticulated: true },
  caveat: { name: 'Caveat', supportsArticulated: false },
  'marck-script': { name: 'Marck Script', supportsArticulated: false },
  'bad-script': { name: 'Bad Script', supportsArticulated: false },
  neucha: { name: 'Neucha', supportsArticulated: false },
  'amatic-sc': { name: 'Amatic SC', supportsArticulated: false },
  lobster: { name: 'Lobster', supportsArticulated: false },
  pangolin: { name: 'Pangolin', supportsArticulated: false },
  'playpen-sans': { name: 'Playpen Sans', supportsArticulated: false },
  'shantell-sans': { name: 'Shantell Sans', supportsArticulated: false },
  'balsamiq-sans': { name: 'Balsamiq Sans', supportsArticulated: false },
  comforter: { name: 'Comforter', supportsArticulated: false },
  'comforter-brush': { name: 'Comforter Brush', supportsArticulated: false },
  underdog: { name: 'Underdog', supportsArticulated: false },
}

// baseThicknessMm values are the engine's valid, in-range settings
// (mirrors the customer frontend's thicknessOptions.js).
export const THICKNESSES = {
  standard: { label: 'Standard', description: 'Our default thickness.', baseThicknessMm: 2.4 },
  premium: { label: 'Premium', description: 'Extra-thick, more durable.', baseThicknessMm: 3.6 },
}

export const KEYRING_POSITIONS = ['left', 'right', 'top', 'bottom', 'top-left', 'top-right']
export const DEFAULT_KEYRING_POSITION = 'left'

function parseCm(label) {
  const match = /([\d.]+)\s*cm/i.exec(label ?? '')
  return match ? parseFloat(match[1]) : null
}

// Mirrors customer-frontend productMapping.js `shapeDefaultsForSize`.
export function textSizeMmForSize(sizeLabel) {
  const cm = parseCm(sizeLabel) ?? 5.5
  return Math.min(30, Math.max(12, Math.round(cm * 3.2)))
}

/** The public shape served by GET /customizer/options. */
export function buildPublicOptions({ forCharms = false } = {}) {
  return {
    schemaVersion: DESIGN_SCHEMA_VERSION,
    maxTextLength: MAX_TEXT_LENGTH,
    stl: { maxBytes: MAX_STL_BYTES },
    previewMaxBytes: MAX_PREVIEW_BYTES,
    templates: Object.entries(TEMPLATES)
      .filter(([, t]) => Boolean(t.charmOnly) === forCharms)
      .map(([id, t]) => ({
      id,
      name: t.name,
      description: t.description,
      styles: t.styles,
      supportsSubtitle: t.supportsSubtitle,
      supportsKeyring: t.supportsKeyring,
      supportsNfc: Boolean(t.supportsNfc),
      ...(t.requiresInitial ? { requiresInitial: true } : {}),
      ...(t.supportsAccentColor ? { supportsAccentColor: true } : {}),
      ...(t.supportsRegionText ? { supportsRegionText: true } : {}),
      ...(t.supportsSpinnerOptions ? { supportsSpinnerOptions: true } : {}),
      ...(t.uppercaseText ? { uppercaseText: true } : {}),
      ...(t.maxNonSpaceText ? { maxNonSpaceText: t.maxNonSpaceText } : {}),
      ...(t.maxTextLength ? { maxTextLength: t.maxTextLength } : {}),
      requiresArticulatedFont: t.requiresArticulatedFont,
      materials: t.materials,
      sizes: t.sizes,
    })),
    materials: Object.entries(MATERIALS).map(([name, m]) => ({ name, colors: m.colors })),
    fonts: Object.entries(FONTS).map(([id, f]) => ({ id, name: f.name, supportsArticulated: f.supportsArticulated })),
    thicknesses: Object.entries(THICKNESSES).map(([id, t]) => ({ id, ...t })),
    keyringPositions: KEYRING_POSITIONS,
    nfcPocketSizesMm: NFC_POCKET_SIZES_MM,
    spinner: { shapes: SPINNER_SHAPES, gapMm: SPINNER_GAP_RANGE_MM, ringMm: SPINNER_RING_RANGE_MM, backTextMax: SPINNER_BACK_TEXT_MAX },
    defaultKeyringPosition: DEFAULT_KEYRING_POSITION,
  }
}
