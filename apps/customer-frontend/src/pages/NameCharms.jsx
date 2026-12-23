import useScrollActivePill from '../hooks/useScrollActivePill'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FEATURES } from '../config/features'
import { useGeometryEngine } from '../features/customiser/geometry/useGeometryEngine.js'
import { useResultGeometries } from '../features/customiser/geometry/useResultGeometries.js'
import { buildPreflightReport } from '../features/customiser/geometry/export/preflight.js'
import { DEFAULT_PARAMS } from '../features/customiser/geometry/model/types.js'
import { TEMPLATE_CATALOG } from '../features/customiser/geometry/templates/templateBuilder.js'
import { STYLE_CATALOG } from '../features/customiser/geometry/styles/styleBuilder.js'
import { KEYRING_POSITIONS, keyringPositionNameKey } from '../features/customiser/geometry/model/keyringPosition.js'
import { FONT_CATALOG, fontDefinition } from '../features/customiser/geometry/fonts/catalog.js'
import { shapeDefaultsForSize, fontIdForTemplate } from '../features/customiser/geometry/productMapping.js'
import { pickContrastingColor, resolveColorSelection } from '../features/customiser/colorSelection'
import Viewport3D from '../components/nameCharms/CharmViewport'
import CustomizationSummary from '../components/nameCharms/CharmSummary'
import PreflightPanel from '../components/customiser/PreflightPanel'
import FontPickerCards from '../components/customiser/FontPickerCards'
import FreeStlDownload from '../components/nameCharms/FreeStlDownload'
import { loadCharmDraft, CHARM_DRAFT_TYPE } from '../features/nameCharms/charmDraft.js'
import { useNfcPrice } from '../features/nameCharms/useNfcPrice.js'
import IconPicker from '../components/customiser/IconPicker'
import { codePointLength, insertAtSelection, sanitizeNameInput } from '../features/customiser/geometry/icons/textInput'
import ThicknessPicker from '../components/customiser/ThicknessPicker'
import CharmColorSwatches from '../components/nameCharms/CharmColorSwatches'
import PrintFactsCard from '../components/customiser/PrintFactsCard'
import VisualDesignCardRail from '../components/customiser/VisualDesignCardRail'
import { THICKNESS_OPTIONS } from '../features/customiser/thicknessOptions'
import OptionPicker from '../components/product/OptionPicker'
import QuantitySelector from '../components/product/QuantitySelector'
import Button from '../components/ui/Button'
import { TEMPLATE_PREVIEWS, getStylePreview } from '../features/customiser/templateAssets'
import { usePricing } from '../features/pricing/usePricing.js'
import { useCustomizerSettings } from '../features/pricing/useCustomizerSettings.js'
import { countBillableCharacters, calculateTotalCustomizationPriceCents } from '../features/pricing/pricingCalculator.js'
import { useCharmOptions } from '../features/nameCharms/useCharmOptions.js'
import { useCharmSizes } from '../features/nameCharms/useCharmSizes.js'
import { useCharmThicknesses } from '../features/nameCharms/useCharmThicknesses.js'
import { CHARM_TEMPLATES, discDiameterMmForSize } from '../features/nameCharms/charmTemplates.js'
import { restoreChoices } from '../features/customDesign/designDraft.js'
import { useDraftPersistence } from '../features/customizerDraft/useDraftPersistence.js'
import DraftControlsBar from '../components/customiser/DraftControlsBar.jsx'
import BrandLoader from '../components/common/BrandLoader.jsx'

const EXAMPLE_NAMES = ['Jasvel', 'Alex', 'Priya', 'Arjun', 'Meera', 'Ravi', 'Ananya', 'Kiran', 'Divya', 'Rahul', 'Nisha', 'Vikram', 'Pooja']
const DEFAULT_EXAMPLE_TEXT = EXAMPLE_NAMES[Math.floor(Math.random() * EXAMPLE_NAMES.length)]
const DEFAULT_TEMPLATE_ID = 'initial-disc'
const DEFAULT_SIZE_LABEL = 'Medium (5.5 cm)'

const KEYRING_POSITION_LABELS = {
  keyringPositionLeft: 'Left',
  keyringPositionRight: 'Right',
  keyringPositionTop: 'Top',
  keyringPositionBottom: 'Bottom',
  keyringPositionTopLeft: 'Top left',
  keyringPositionTopRight: 'Top right',
}

const STYLE_NAMES = Object.fromEntries(STYLE_CATALOG.map((style) => [style.id, style.name]))
const TEMPLATE_NAMES = Object.fromEntries(TEMPLATE_CATALOG.map((template) => [template.id, template.name]))

const PLATE_FONT_ID = 'oswald'

// Thumbnails for the charm templates in the template rail (the shared catalogue has none for them).
const CHARM_TEMPLATE_PREVIEWS = Object.fromEntries(
  ['initial-disc', 'circle-name', 'initial-centre', 'heart-name', 'spinner', 'licence-plate'].map((id) => [id, `/customisation/charm-${id}.webp`]),
)

const STUDIO_TABS = [
  { id: 'text', label: 'Name', icon: 'Aa' },
  { id: 'colors', label: 'Colours', icon: '◩' },
  { id: 'shape', label: 'Shape', icon: '▭' },
  { id: 'size', label: 'Size', icon: '⇔' },
  { id: 'extras', label: 'Extras', icon: '◉' },
]

// A standalone customiser: no catalog product is involved. The available
// templates, materials, colours, sizes and fonts all come from the server,
// which validates every design against the same lists.
export default function NameCharms() {
  useScrollActivePill()
  const { data: options, isLoading, error, retry } = useCharmOptions()

  if (isLoading) {
    return <BrandLoader title="Loading the customizer…" />
  }

  if (error || !options) {
    return (
      <div className="mx-auto max-w-lg px-4 py-24 text-center text-sm text-danger">
        <p>We couldn&apos;t load the customizer. Please check your connection and try again.</p>
        <Button variant="secondary" size="sm" className="mt-4" onClick={retry}>
          Try again
        </Button>
      </div>
    )
  }

  // Mounted only once the options exist, so every initial value below is
  // computed from real data (never from a still-loading placeholder).
  return <CharmsWorkspace options={options} />
}

function CharmsWorkspace({ options }) {
  // A design saved before a sign-in redirect is restored here (validated
  // against the current options).
  const initial = useMemo(() => restoreChoices(loadCharmDraft(), options), [options])

  const [text, setText] = useState(initial.text ?? DEFAULT_EXAMPLE_TEXT)
  const [subtitle, setSubtitle] = useState(initial.subtitle ?? '')
  const [fontId, setFontId] = useState(initial.fontId ?? DEFAULT_PARAMS.fontId)
  const [templateId, setTemplateId] = useState(initial.templateId ?? DEFAULT_TEMPLATE_ID)
  const fontBeforePlate = useRef(null)
  // A licence plate reads best in a bold condensed sans like a real number plate, so switching to it
  // picks Oswald; switching away puts back the font the customer had before.
  function chooseTemplate(nextId) {
    if (nextId === 'licence-plate' && templateId !== 'licence-plate') {
      fontBeforePlate.current = fontId
      setFontId(PLATE_FONT_ID)
    } else if (templateId === 'licence-plate' && nextId !== 'licence-plate' && fontBeforePlate.current) {
      setFontId(fontBeforePlate.current)
      fontBeforePlate.current = null
    }
    setTemplateId(nextId)
  }
  const [styleChoice, setStyleChoice] = useState(initial.styleId ?? DEFAULT_PARAMS.styleId)
  const [sizeChoice, setSizeChoice] = useState(initial.size)
  // What the customer explicitly picked; `undefined` means "use the default".
  const [baseChoice, setBaseChoice] = useState(initial.color)
  const [textChoice, setTextChoice] = useState(initial.textColor)
  const [accentChoice, setAccentChoice] = useState(initial.accentColor)
  const [quantity, setQuantity] = useState(initial.quantity ?? 1)
  const [keyringPosition, setKeyringPosition] = useState(initial.keyringPosition ?? options.defaultKeyringPosition)
  const [thickness, setThickness] = useState(initial.thickness ?? 'standard')
  const [allowDisconnected, setAllowDisconnected] = useState(initial.allowDisconnected ?? false)
  // undefined = follow the first letter of the name until the customer types their own.
  const [initialChoice, setInitialChoice] = useState(initial.initialText)
  const [nfcChoice, setNfcChoice] = useState(initial.nfcPocketMm ?? 0)
  const [regionChoice, setRegionChoice] = useState(initial.regionText)
  // Spinner charm: ring shape, the gap around the disc, the ring width and optional text on the back of the disc.
  const [spinnerShape, setSpinnerShape] = useState(initial.spinnerShape ?? 'circle')
  const [spinnerGapMm, setSpinnerGapMm] = useState(initial.spinnerGapMm ?? 0.45)
  const [spinnerRingMm, setSpinnerRingMm] = useState(initial.spinnerRingMm ?? 3.5)
  const [backText, setBackText] = useState(initial.backText ?? '')
  const [selectedShipping, setSelectedShipping] = useState(null)

  const nameInputRef = useRef(null)
  const nameSelectionRef = useRef({ start: null, end: null })
  const captureRef = useRef(null)
  const handleCaptureReady = useCallback((capture) => {
    captureRef.current = capture
  }, [])

  // Server-side facts about the chosen template, plus the engine's own definition.
  const templateOption = options.templates.find((t) => t.id === templateId) ?? options.templates[0]
  const templateDefinition = CHARM_TEMPLATES[templateOption.id] ?? TEMPLATE_CATALOG.find((t) => t.id === templateOption.id) ?? TEMPLATE_CATALOG[0]
  const maxText = templateOption.maxTextLength ?? options.maxTextLength
  const effectiveFontId = fontIdForTemplate(templateOption.id, fontId, text)
  const regionText = templateOption.supportsRegionText ? (regionChoice ?? 'IND') : ''
  const spinnerLimits = options.spinner ?? { shapes: ['circle'], gapMm: { min: 0.3, max: 0.8 }, ringMm: { min: 2.5, max: 6 }, backTextMax: 12 }
  const cleanBackText = templateOption.supportsSpinnerOptions ? backText.replace(/\s+/g, ' ').trim() : ''
  const spinnerDesign = templateOption.supportsSpinnerOptions
    ? { spinnerShape, spinnerGapMm, spinnerRingMm, ...(cleanBackText ? { backText: cleanBackText } : {}) }
    : {}

  // Material is determined automatically by the template's standard configuration.
  const material = templateOption.materials[0] || 'Standard PLA'
  const size = templateOption.sizes.includes(sizeChoice)
    ? sizeChoice
    : templateOption.sizes.includes(DEFAULT_SIZE_LABEL)
      ? DEFAULT_SIZE_LABEL
      : templateOption.sizes[0]
  const styleId = templateOption.styles.length ? (templateOption.styles.includes(styleChoice) ? styleChoice : templateOption.styles[0]) : null

  const pricing = usePricing()
  const customizerSettings = { ...useCustomizerSettings(), sizes: useCharmSizes(), thicknesses: useCharmThicknesses(), nfcPriceCents: useNfcPrice() }

  // Auto-select the first shipping method once settings load
  useEffect(() => {
    if (customizerSettings.shippingMethods.length > 0 && selectedShipping === null) {
      setSelectedShipping(customizerSettings.shippingMethods[0])
    }
  }, [customizerSettings.shippingMethods, selectedShipping])

  // Use admin-configured colors if available, else fall back to hardcoded material colors
  const hardcodedColors = useMemo(() => options.materials.find((m) => m.name === material)?.colors ?? [], [options.materials, material])
  const availableColors = useMemo(() => {
    const adminColors = customizerSettings.colors.map((c) => ({ label: c.name, hex: c.hex }))
    return adminColors.length > 0 ? adminColors : hardcodedColors
  }, [customizerSettings.colors, hardcodedColors])

  const { base: color, text: textColor } = useMemo(
    () => resolveColorSelection(availableColors, baseChoice, textChoice),
    [availableColors, baseChoice, textChoice],
  )
  // Third colour (circle charm's initial): the customer's pick, else the palette colour that
  // reads best on the disc and differs from the name colour.
  const accentColor = useMemo(() => {
    if (!templateOption.supportsAccentColor || !availableColors.length) return undefined
    const picked = accentChoice && availableColors.find((c) => c.hex.toLowerCase() === accentChoice.hex.toLowerCase())
    if (picked) return picked
    const others = availableColors.filter((c) => c.hex.toLowerCase() !== color?.hex?.toLowerCase() && c.hex.toLowerCase() !== textColor?.hex?.toLowerCase())
    return pickContrastingColor(color?.hex, others.length ? others : availableColors)
  }, [templateOption.supportsAccentColor, availableColors, accentChoice, color, textColor])

  // Admin-configured sizes (with prices); fall back to template sizes
  const adminSizes = customizerSettings.sizes
  const effectiveSizeOptions = adminSizes.length > 0 ? adminSizes.map((s) => s.name) : templateOption.sizes
  const effectiveSize = effectiveSizeOptions.includes(sizeChoice) ? sizeChoice : effectiveSizeOptions[0] ?? size
  const selectedSizeOption = adminSizes.find((s) => s.name === effectiveSize)
  const sizePriceCents = selectedSizeOption?.priceCents ?? 0

  // Admin-configured thicknesses (with prices); fall back to hardcoded THICKNESS_OPTIONS
  const adminThicknesses = customizerSettings.thicknesses

  // Build picker options: admin list (fully dynamic) or hardcoded fallback
  // Key is used as the thickness state value; geometry mm falls back to standard (2.4mm)
  // Resolve mm for the 3D geometry: match by name against hardcoded options, else default
  const hardcodedThicknessValues = Object.values(THICKNESS_OPTIONS)
  const hardcodedKeys = Object.keys(THICKNESS_OPTIONS)

  // Build picker options: admin list (fully dynamic) or hardcoded fallback
  // mm value mapped by position from THICKNESS_OPTIONS geometry values
  const thicknessPickerOptions = adminThicknesses.length > 0
    ? adminThicknesses.map((t, i) => ({
        key: t.name,
        label: t.name,
        priceCents: t.priceCents ?? 0,
        mm: t.mm ?? hardcodedThicknessValues[i]?.baseThicknessMm ?? 2.4,
        displayValue: t.displayValue ?? t.mm ?? hardcodedThicknessValues[i]?.baseThicknessMm ?? 2.4,
        displayUnit: t.displayUnit ?? 'mm',
      }))
    : null // null = ThicknessPicker uses its own hardcoded THICKNESS_OPTIONS
  const hardcodedMatch = adminThicknesses.length === 0 ? THICKNESS_OPTIONS[thickness] : null
  const adminThicknessIndex = adminThicknesses.findIndex((t) => t.name === thickness)
  const adminThicknessEntry = adminThicknesses[adminThicknessIndex]
  const baseThicknessMm = hardcodedMatch
    ? hardcodedMatch.baseThicknessMm
    : adminThicknessIndex >= 0
      ? (adminThicknessEntry?.mm ?? hardcodedThicknessValues[adminThicknessIndex]?.baseThicknessMm ?? 2.4)
      : 2.4

  const thicknessPriceCents = adminThicknesses.find((t) => t.name === thickness)?.priceCents ?? 0

  // Auto-select first admin thickness when admin list loads and current value is a hardcoded key
  useEffect(() => {
    if (adminThicknesses.length > 0 && hardcodedKeys.includes(thickness)) {
      setThickness(adminThicknesses[0].name)
    }
  }, [adminThicknesses.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const sizeDefaults = useMemo(() => shapeDefaultsForSize(effectiveSize), [effectiveSize])

  // The design the server records (and the STL is generated from) uses the
  // trimmed text, exactly as the server canonicalises it.
  const rawCleanText = text.normalize('NFC').trim()
  // Number-plate text is capital letters, digits, spaces and hyphens only.
  const cleanText = templateOption.uppercaseText ? rawCleanText.toLocaleUpperCase().replace(/[^A-Z0-9 -]/g, '') : rawCleanText
  // The big letter for charms that have one: the customer's own, else the name's first letter.
  const effectiveInitial = (initialChoice !== undefined ? initialChoice : ([...cleanText][0] ?? '')).toLocaleUpperCase()
  const cleanSubtitle = templateDefinition.supportsSubtitle ? subtitle.normalize('NFC').trim() : ''

  // Per-character customizer pricing — the admin-configured rate (Settings
  // page in the admin frontend) is the ONLY price source for the customizer;
  // there is no separate base/product price added on top. Both the main name
  // and the optional subtitle are billed per character at the same rate
  // (subtitle contributes 0 when empty/unsupported by this template). Never
  // hardcoded here. Only the price the server calculates when the design is
  // added to the cart is authoritative; this is the live, as-you-type estimate.
  const nameCharacterCount = useMemo(() => countBillableCharacters(text), [text])
  const subtitleCharacterCount = useMemo(() => countBillableCharacters(cleanSubtitle), [cleanSubtitle])
  const billableCharacterCount = nameCharacterCount + subtitleCharacterCount
  const customizationPriceCents =
    pricing.perCharacterPriceCents != null
      ? calculateTotalCustomizationPriceCents(text, cleanSubtitle, pricing.perCharacterPriceCents, pricing.baseCharacters, pricing.basePriceCents)
      : null
  // Optional NFC sticker pocket: only where the server says the template has it.
  const nfcSizes = templateOption.supportsNfc ? (options.nfcPocketSizesMm ?? []) : []
  const nfcPocketMm = nfcSizes.includes(nfcChoice) ? nfcChoice : 0
  const nfcPriceCents = nfcPocketMm ? customizerSettings.nfcPriceCents : 0
  const totalPriceCents = customizationPriceCents != null ? customizationPriceCents + sizePriceCents + thicknessPriceCents + nfcPriceCents : null
  const totalPriceRupees = totalPriceCents != null ? totalPriceCents / 100 : null

  const params = useMemo(() => {
    return {
      ...DEFAULT_PARAMS,
      text: cleanText,
      subtitle: cleanSubtitle,
      subtitleFontId: effectiveFontId,
      fontId: effectiveFontId,
      templateId: templateOption.id,
      styleId: templateDefinition.styles.length ? styleId : DEFAULT_PARAMS.styleId,
      textSizeMm: sizeDefaults.textSizeMm,
      baseThicknessMm,
      keyringPosition: templateDefinition.supportsKeyring ? keyringPosition : undefined,
      nfcPocketMm: nfcPocketMm || undefined,
      ...(templateOption.requiresInitial ? { initialText: effectiveInitial } : {}),
      ...(templateOption.supportsRegionText ? { regionText } : {}),
      ...spinnerDesign,
      // Overall size of the charm (disc diameter, heart width or plate width), from the size label.
      discDiameterMm: discDiameterMmForSize(effectiveSize),
    }
  }, [regionText, spinnerShape, spinnerGapMm, spinnerRingMm, cleanBackText, templateOption.supportsSpinnerOptions, templateOption.requiresInitial, templateOption.supportsRegionText, effectiveInitial, effectiveSize, cleanText, cleanSubtitle, effectiveFontId, templateOption.id, styleId, templateDefinition, sizeDefaults, keyringPosition, baseThicknessMm, nfcPocketMm])

  // What gets recorded on the server for this design.
  const design = useMemo(
    () => ({
      templateId: templateOption.id,
      styleId: styleId ?? undefined,
      text: cleanText,
      subtitle: cleanSubtitle,
      fontId: effectiveFontId,
      material,
      color,
      textColor,
      ...(templateOption.supportsAccentColor && accentColor ? { accentColor } : {}),
      size: effectiveSize,
      thickness,
      keyringPosition: templateDefinition.supportsKeyring ? keyringPosition : undefined,
      ...(nfcPocketMm ? { nfcPocketMm } : {}),
      ...(templateOption.requiresInitial ? { initialText: effectiveInitial } : {}),
      ...(templateOption.supportsRegionText ? { regionText } : {}),
      ...spinnerDesign,
      allowDisconnected,
    }),
    [regionText, spinnerShape, spinnerGapMm, spinnerRingMm, cleanBackText, templateOption.supportsSpinnerOptions, effectiveInitial, nfcPocketMm, templateOption.id, styleId, cleanText, cleanSubtitle, effectiveFontId, material, color, textColor, accentColor, templateOption.supportsAccentColor, effectiveSize, thickness, templateDefinition, keyringPosition, allowDisconnected],
  )

  const fontDef = useMemo(() => fontDefinition(effectiveFontId), [effectiveFontId])
  const subtitleFontDef = fontDef

  const engine = useGeometryEngine(params, { fontDefinition: fontDef, subtitleFontDefinition: subtitleFontDef })
  const { baseGeometry, reliefGeometry, accentGeometry } = useResultGeometries(engine.status === 'ready' ? engine.result : null)

  const preflight = useMemo(
    () => buildPreflightReport(engine.result ?? undefined, undefined, engine.status === 'loading', engine.status === 'error' ? (engine.error?.message ?? 'Generation failed.') : undefined, allowDisconnected),
    [engine.result, engine.status, engine.error, allowDisconnected],
  )

  // Counted in code points (like the engine and the server), so an icon is one character.
  const charsRemaining = maxText - codePointLength(text)
  const iconsUnavailable = templateOption.id === 'articulated-name'

  function rememberNameSelection() {
    const input = nameInputRef.current
    if (input) nameSelectionRef.current = { start: input.selectionStart, end: input.selectionEnd }
  }

  // Inserts the chosen icon at the remembered caret/selection and puts the caret after it.
  function insertIcon(character) {
    const { start, end } = nameSelectionRef.current
    const inserted = insertAtSelection(text, start ?? text.length, end ?? start ?? text.length, character, maxText)
    if (!inserted) return
    setText(inserted.text)
    requestAnimationFrame(() => {
      const input = nameInputRef.current
      if (!input) return
      input.focus()
      input.setSelectionRange(inserted.caret, inserted.caret)
    })
  }
  const isAtLimit = charsRemaining <= 0
  const allowedFontIds = new Set(options.fonts.map((font) => font.id))
  const selectableFonts = FONT_CATALOG.filter((font) => allowedFontIds.has(font.id) && (!templateOption.requiresArticulatedFont || font.supportsArticulated))

  function resetColors() {
    setBaseChoice(undefined)
    setTextChoice(undefined)
    setAccentChoice(undefined)
  }

  const draftPayload = useMemo(
    () => ({
      ...design,
      quantity,
    }),
    [design, quantity],
  )

  const {
    hasDraft,
    savedAt,
    saveStatus,
    saveDraft: manualSaveDraft,
    deleteDraft: manualDeleteDraft,
    getRestoredData,
  } = useDraftPersistence({
    productType: CHARM_DRAFT_TYPE,
    currentData: draftPayload,
    sanitizeFn: (data) => restoreChoices(data, options),
  })

  function handleRestoreDraft() {
    const restored = getRestoredData()
    if (!restored) return
    if (restored.text != null) setText(restored.text)
    if (restored.initialText != null) setInitialChoice(restored.initialText)
    if (restored.regionText != null) setRegionChoice(restored.regionText)
    if (restored.spinnerShape != null) setSpinnerShape(restored.spinnerShape)
    if (restored.spinnerGapMm != null) setSpinnerGapMm(restored.spinnerGapMm)
    if (restored.spinnerRingMm != null) setSpinnerRingMm(restored.spinnerRingMm)
    if (restored.backText != null) setBackText(restored.backText)
    if (restored.subtitle != null) setSubtitle(restored.subtitle)
    if (restored.fontId != null) setFontId(restored.fontId)
    if (restored.templateId != null) setTemplateId(restored.templateId)
    if (restored.styleId != null) setStyleChoice(restored.styleId)
    if (restored.size != null) setSizeChoice(restored.size)
    if (restored.color != null) setBaseChoice(restored.color)
    if (restored.textColor != null) setTextChoice(restored.textColor)
    if (restored.accentColor != null) setAccentChoice(restored.accentColor)
    if (restored.quantity != null) setQuantity(restored.quantity)
    if (restored.keyringPosition != null) setKeyringPosition(restored.keyringPosition)
    if (restored.thickness != null) setThickness(restored.thickness)
    if (restored.allowDisconnected != null) setAllowDisconnected(restored.allowDisconnected)
    if (restored.nfcPocketMm != null) setNfcChoice(restored.nfcPocketMm)
  }

  const [activeTab, setActiveTab] = useState('text')

  // How long the last 3D rebuild took, shown in the viewport status line.
  const renderStartRef = useRef(null)
  const [renderSeconds, setRenderSeconds] = useState(null)
  useEffect(() => {
    if (engine.status === 'loading') {
      if (renderStartRef.current == null) renderStartRef.current = performance.now()
    } else if (engine.status === 'ready' && renderStartRef.current != null) {
      setRenderSeconds((performance.now() - renderStartRef.current) / 1000)
      renderStartRef.current = null
    }
  }, [engine.status])
  const tabClass = (tab) => (activeTab === tab ? '' : 'hidden')

  function resetCustomization() {
    setText(DEFAULT_EXAMPLE_TEXT)
    setInitialChoice(undefined)
    setRegionChoice(undefined)
    setSubtitle('')
    setFontId(DEFAULT_PARAMS.fontId)
    resetColors()
    setSizeChoice(undefined)
    setQuantity(1)
    setTemplateId(DEFAULT_TEMPLATE_ID)
    setStyleChoice(DEFAULT_PARAMS.styleId)
    setKeyringPosition(options.defaultKeyringPosition)
    setThickness(adminThicknesses[0]?.name ?? 'standard')
    setAllowDisconnected(false)
    setNfcChoice(0)
    manualDeleteDraft()
  }

  const templateRailItems = options.templates.map((template) => ({
    id: template.id,
    name: TEMPLATE_NAMES[template.id] ?? template.name,
    description: template.description ?? '',
    previewSrc: CHARM_TEMPLATE_PREVIEWS[template.id] ?? TEMPLATE_PREVIEWS[template.id],
  }))

  const styleRailItems = templateOption.styles.map((id) => ({
    id,
    name: STYLE_NAMES[id] ?? id,
    description: `${id} outline style`,
    previewSrc: getStylePreview(templateOption.id, id),
  }))

  return (
    <div className="mx-auto max-w-[1800px] px-10 max-[1041px]:px-7 max-[761px]:px-[18px] py-5">
      {/* Studio switcher */}
      <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
        <Link
          to="/3d-customisation"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-alt px-3.5 py-1.5 text-[12.5px] font-semibold text-muted hover:text-accent hover:border-accent transition-colors"
        >
          ← 3D Studios Hub
        </Link>
        <span data-active-pill className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border-2 border-accent bg-accent/10 px-4 py-1.5 text-[13px] font-semibold text-accent">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
          Initial &amp; Name Charms
        </span>
        <Link
          to="/customise/keychain"
          className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 py-1.5 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
        >
          Name Keychain
        </Link>
        <Link
          to="/customise/nameplate"
          className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 py-1.5 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>
          Nameplate
        </Link>
        <Link
          to="/customise/qr-stand"
          className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 py-1.5 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
          QR Stand
        </Link>
        <Link
          to="/lithophane-lamp"
          className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 py-1.5 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
          Lithophane Lamp
        </Link>
      </div>

      {/* Top action bar */}
      <div className="mb-4 flex items-center justify-between">
        <Link
          to="/products"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:text-accent"
        >
          ← Browse products
        </Link>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={resetCustomization} title="Reset all custom settings">
            Reset
          </Button>
          <Link to="/cart">
            <Button variant="secondary" size="sm" title="View your cart">
              Cart
            </Button>
          </Link>
        </div>
      </div>

      {/* Main Reference 2-Column Workspace */}
      <div className="grid min-w-0 gap-6 min-[1041px]:grid-cols-[440px_minmax(0,1fr)] min-[1200px]:grid-cols-[460px_minmax(0,1fr)] min-[1041px]:items-start min-[1041px]:gap-8">

        {/* LEFT COLUMN: Controls Panel */}
        <aside className="min-w-0 space-y-5 order-2 min-[1041px]:order-1">
          {/* Core Customization Container */}
          <div className="flex gap-3 max-[761px]:flex-col min-[762px]:items-start">
          <nav aria-label="Customisation sections" role="tablist" className="flex shrink-0 gap-1.5 max-[761px]:overflow-x-auto min-[762px]:w-[68px] min-[762px]:flex-col">
            {STUDIO_TABS.filter((tab) => tab.id !== 'extras' || nfcSizes.length > 0).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-control border px-2 py-1.5 text-[11px] font-semibold transition-colors min-[762px]:flex-none ${
                  activeTab === tab.id ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-surface text-muted hover:border-accent/50 hover:text-ink'
                }`}
              >
                <span aria-hidden="true" className="text-[16px] leading-none">{tab.icon}</span>
                {tab.label}
              </button>
            ))}
          </nav>
          <div className="min-w-0 flex-1 divide-y divide-line rounded-card border border-line bg-surface px-5">
            {/* Initial letter (charms with a big initial) */}
            {templateOption.requiresInitial && (
              <section className={`py-4 first:pt-4 ${tabClass('text')}`}>
                <label className="block">
                  <span className="font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">Initial letter</span>
                  <input
                    type="text"
                    value={effectiveInitial}
                    maxLength={2}
                    onChange={(e) => {
                      const letter = [...sanitizeNameInput(e.target.value, 2)].pop() ?? ''
                      setInitialChoice(letter)
                    }}
                    placeholder="A"
                    aria-label="Initial letter"
                    className="mt-2 block h-[46px] w-24 rounded-control border border-line bg-surface px-3.5 text-center text-[20px] font-bold uppercase text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                  <span className="mt-1.5 block text-[11px] text-muted">The big letter in the middle. It follows the name until you change it.</span>
                </label>
              </section>
            )}

            {/* Step 1: Name / Text */}
            <section className={`py-4 first:pt-4 ${tabClass('text')}`}>
              <div className="flex items-center justify-between">
                <span className="font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">1. Name</span>
                <span className={`text-[11px] ${isAtLimit ? 'text-danger font-medium' : 'text-muted'}`}>
                  {charsRemaining} left
                </span>
              </div>
              <div className="mt-2 flex items-start gap-2">
                <input
                  ref={nameInputRef}
                  type="text"
                  value={text}
                  onChange={(e) => {
                    const next = sanitizeNameInput(e.target.value, maxText)
                    setText(templateOption.uppercaseText ? next.toLocaleUpperCase().replace(/[^A-Z0-9 -]/g, '') : next)
                  }}
                  placeholder="Enter name or text"
                  className="block min-w-0 flex-1 h-[46px] rounded-control border border-line bg-surface px-3.5 text-[15px] font-medium text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                />
                <IconPicker
                  onOpen={rememberNameSelection}
                  onPick={insertIcon}
                  disabled={iconsUnavailable}
                  disabledReason="Icons are not available for articulated letters."
                />
              </div>
              {templateOption.id === 'heart-name' && (
                <p className="mt-1.5 text-[11px] text-muted">Put an &amp; between two names, like Mia &amp; Leo: the first goes on the left half and the second on the right, as two pieces that fit together. One name is written across the whole heart.</p>
              )}
              {iconsUnavailable && (
                <p className="mt-1.5 text-[11px] text-muted">Icons are not available for articulated letters.</p>
              )}
            </section>

            {templateOption.supportsRegionText && (
              <section className={`py-4 ${tabClass('text')}`}>
                <label className="block">
                  <span className="font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">Region code</span>
                  <input
                    type="text"
                    value={regionText}
                    maxLength={3}
                    onChange={(e) => setRegionChoice(e.target.value.toLocaleUpperCase().replace(/[^A-Z]/g, '').slice(0, 3))}
                    placeholder="IND"
                    aria-label="Region code"
                    className="mt-2 block h-[46px] w-28 rounded-control border border-line bg-surface px-3.5 text-center text-[16px] font-bold uppercase text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                  <span className="mt-1.5 block text-[11px] text-muted">1 to 3 letters shown on the coloured strip, for example IND.</span>
                </label>
              </section>
            )}

            {/* Step 2: Print Colors */}
            <section className={`py-4 ${tabClass('colors')}`}>
              <div className="mb-2 flex items-center justify-between">
                <span className="font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">2. Print colors</span>
              </div>
              <CharmColorSwatches
                key={templateOption.id}
                slots={
                  templateOption.supportsAccentColor
                    ? [
                        { id: 'disc', label: { 'licence-plate': 'Plate', 'heart-name': 'Left half', spinner: 'Ring' }[templateOption.id] ?? 'Disc', color, onChange: setBaseChoice },
                        { id: 'name', label: { 'licence-plate': 'Text & border', 'heart-name': 'Names', spinner: 'Initial & name' }[templateOption.id] ?? 'Name', color: textColor, onChange: setTextChoice },
                        { id: 'initial', label: { 'licence-plate': 'Strip', 'heart-name': 'Right half', spinner: 'Disc' }[templateOption.id] ?? 'Initial', color: accentColor, onChange: setAccentChoice },
                      ]
                    : [
                        { id: 'disc', label: { 'heart-name': 'Heart', 'initial-centre': 'Letter' }[templateOption.id] ?? 'Disc', color, onChange: setBaseChoice },
                        { id: 'letters', label: { 'heart-name': 'Name', 'initial-centre': 'Name' }[templateOption.id] ?? 'Initial & name', color: textColor, onChange: setTextChoice },
                      ]
                }
                availableColors={availableColors}
                onReset={resetColors}
              />
            </section>

            {/* Step 3: Template & Style Rails */}
            {templateRailItems.length > 1 && (
              <section className={`py-4 ${tabClass('shape')}`}>
                <VisualDesignCardRail
                  label="Template"
                  items={templateRailItems}
                  value={templateOption.id}
                  onChange={chooseTemplate}
                />
              </section>
            )}

            {templateOption.supportsSpinnerOptions && (
              <section className={`py-4 space-y-4 ${tabClass('shape')}`}>
                <span className="block font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">Spinner settings</span>
                <label className="block">
                  <span className="text-[13px] font-medium text-ink">Ring shape</span>
                  <select
                    value={spinnerShape}
                    onChange={(e) => setSpinnerShape(e.target.value)}
                    className="mt-1.5 block h-[42px] w-full rounded-control border border-line bg-surface px-3 text-[14px] capitalize text-ink focus:border-accent focus:outline-none"
                  >
                    {spinnerLimits.shapes.map((shape) => (
                      <option key={shape} value={shape}>{shape}</option>
                    ))}
                  </select>
                  {spinnerShape === 'heart' && <span className="mt-1 block text-[11px] text-muted">A heart ring is wider than the other shapes, because the round disc has to fit inside it.</span>}
                </label>
                <label className="block">
                  <span className="flex items-center justify-between text-[13px] font-medium text-ink">Ring width <span className="font-mono text-[12px] text-muted">{spinnerRingMm} mm</span></span>
                  <input type="range" min={spinnerLimits.ringMm.min} max={spinnerLimits.ringMm.max} step="0.5" value={spinnerRingMm} onChange={(e) => setSpinnerRingMm(Number(e.target.value))} className="mt-1.5 w-full accent-[var(--color-accent,#e8590c)]" />
                </label>
                <label className="block">
                  <span className="flex items-center justify-between text-[13px] font-medium text-ink">Gap around the disc <span className="font-mono text-[12px] text-muted">{spinnerGapMm} mm</span></span>
                  <input type="range" min={spinnerLimits.gapMm.min} max={spinnerLimits.gapMm.max} step="0.05" value={spinnerGapMm} onChange={(e) => setSpinnerGapMm(Math.round(Number(e.target.value) * 100) / 100)} className="mt-1.5 w-full accent-[var(--color-accent,#e8590c)]" />
                  <span className="mt-1 block text-[11px] text-muted">Room between the disc and the ring. 0.4 to 0.5 mm suits most printers.</span>
                </label>
                <label className="block">
                  <span className="text-[13px] font-medium text-ink">Back of the disc (optional)</span>
                  <input
                    type="text"
                    value={backText}
                    maxLength={spinnerLimits.backTextMax}
                    onChange={(e) => setBackText(e.target.value)}
                    placeholder="For example: Love"
                    aria-label="Text on the back of the disc"
                    className="mt-1.5 block h-[42px] w-full rounded-control border border-line bg-surface px-3 text-[14px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                  <span className="mt-1 block text-[11px] text-muted">Printed flush on the back, in the name colour. Up to {spinnerLimits.backTextMax} characters.</span>
                </label>
              </section>
            )}

            {(styleRailItems.length > 0 || templateDefinition.supportsKeyring) && (
              <section className={`py-4 space-y-4 ${tabClass('shape')}`}>
                <span className="block font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">Style & Shape</span>
                {styleRailItems.length > 0 && (
                  <VisualDesignCardRail items={styleRailItems} value={styleId} onChange={setStyleChoice} />
                )}
                {templateDefinition.supportsKeyring && (
                  <OptionPicker
                    label="Keyring hole position"
                    options={KEYRING_POSITIONS.map((pos) => ({
                      value: pos,
                      label: KEYRING_POSITION_LABELS[keyringPositionNameKey(pos)],
                    }))}
                    value={keyringPosition}
                    onChange={setKeyringPosition}
                  />
                )}
              </section>
            )}

            {templateDefinition.supportsSubtitle && (
              <section className={`py-4 ${tabClass('text')}`}>
                <label className="block">
                  <span className="font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">Subtitle (optional)</span>
                  <input
                    type="text"
                    value={subtitle}
                    maxLength={options.maxTextLength}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder="Optional second line"
                    className="mt-2 block w-full h-[46px] rounded-control border border-line bg-surface px-3.5 text-[14px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                </label>
              </section>
            )}

            {/* Step 3: Font Style */}
            <section className={`py-4 ${tabClass('text')}`}>
              <span className="mb-2 block font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">3. Font style</span>
              <FontPickerCards
                fonts={selectableFonts}
                value={effectiveFontId}
                onChange={setFontId}
              />
            </section>

            {/* Step 4: Thickness & Dimensions */}
            <section className={`py-4 ${tabClass('shape')}`}>
              <span className="mb-2 block font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">4. Base thickness</span>
              <ThicknessPicker value={thickness} onChange={setThickness} options={thicknessPickerOptions} />
            </section>

            {/* Step 5: Size & Quantity */}
            <section className={`py-4 ${tabClass('size')}`}>
              <span className="mb-2 block font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">5. Size & Quantity</span>
              <div className="space-y-3">
                {/* Style A size pills — name + price from admin, falls back to plain names */}
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="font-sans text-[13px] font-bold tracking-[0.04em] text-ink">Overall Size</span>
                    <span className="font-sans text-[13px] text-muted">{effectiveSize}</span>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    {effectiveSizeOptions.map((sizeName) => {
                      const isSelected = effectiveSize === sizeName
                      const adminSize = adminSizes.find((s) => s.name === sizeName)
                      const priceLabel = adminSize
                        ? adminSize.priceCents > 0
                          ? `₹${(adminSize.priceCents / 100).toFixed(2).replace(/\.00$/, '')}`
                          : 'Included'
                        : null
                      return (
                        <button
                          key={sizeName}
                          type="button"
                          onClick={() => setSizeChoice(sizeName)}
                          aria-pressed={isSelected}
                          className={`flex flex-col items-start px-[18px] py-2.5 rounded-control border text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-accent bg-soft text-accent ring-1 ring-accent'
                              : 'border-line bg-surface text-ink hover:border-accent/40'
                          }`}
                        >
                          <span className={`font-sans text-[14px] font-medium ${isSelected ? 'text-accent' : 'text-ink'}`}>
                            {sizeName}
                          </span>
                          {priceLabel && (
                            <span className={`font-sans text-[11px] font-semibold mt-0.5 ${isSelected ? 'text-accent' : 'text-muted'}`}>
                              {priceLabel}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <QuantitySelector value={quantity} onChange={setQuantity} />
              </div>
            </section>

            {/* Extras: NFC sticker pocket (only when the server offers it for this template) */}
            {nfcSizes.length > 0 && (
              <section className={`py-4 ${tabClass('extras')}`}>
                <span className="mb-1 block font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">NFC sticker pocket</span>
                <p className="mb-3 text-[12.5px] text-muted">
                  A round pocket in the back for an NFC sticker, so a tap can open a link or contact. You supply the sticker. A bigger sticker needs a bigger keychain; we will tell you if it does not fit.
                </p>
                <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="NFC sticker size">
                  {[0, ...nfcSizes].map((mm) => {
                    const isSelected = nfcPocketMm === mm
                    return (
                      <button
                        key={mm}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => setNfcChoice(mm)}
                        className={`flex flex-col items-start rounded-control border px-[18px] py-2.5 text-left transition-colors ${
                          isSelected ? 'border-accent bg-soft text-accent ring-1 ring-accent' : 'border-line bg-surface text-ink hover:border-accent/40'
                        }`}
                      >
                        <span className="font-sans text-[14px] font-medium">{mm === 0 ? 'None' : `${mm} mm`}</span>
                        {mm !== 0 && customizerSettings.nfcPriceCents > 0 && (
                          <span className="mt-0.5 font-sans text-[11px] font-semibold text-muted">
                            +₹{(customizerSettings.nfcPriceCents / 100).toFixed(2).replace(/\.00$/, '')}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </section>
            )}

            {/* Step 7: Shipping Method */}
            {customizerSettings.shippingMethods.length > 0 && (
              <section className={`py-4 ${tabClass('size')}`}>
                <span className="mb-2 block font-sans text-[12px] font-bold tracking-[0.14em] text-accent uppercase">6. Shipping Method</span>
                <div className="space-y-2">
                  {customizerSettings.shippingMethods.map((method) => {
                    const isSelected = selectedShipping?.name === method.name
                    return (
                      <button
                        key={method.name}
                        type="button"
                        onClick={() => setSelectedShipping(method)}
                        className={`w-full flex items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors ${
                          isSelected ? 'border-accent bg-accent/10 text-ink' : 'border-line bg-surface hover:border-accent/50'
                        }`}
                      >
                        <div>
                          <span className="text-sm font-semibold text-ink">{method.name}</span>
                          {method.estimatedDays && <span className="ml-2 text-xs text-muted">{method.estimatedDays}</span>}
                        </div>
                        <span className={`text-sm font-bold ${isSelected ? 'text-accent' : 'text-muted'}`}>
                          {method.priceCents === 0 ? 'FREE' : `₹${(method.priceCents / 100).toFixed(2).replace(/\.00$/, '')}`}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </section>
            )}
          </div>
          </div>

          {/* Preflight Panel for Print Validation */}
          <PreflightPanel
            report={preflight}
            allowDisconnected={allowDisconnected}
            onAllowDisconnectedChange={setAllowDisconnected}
          />
        </aside>

        {/* RIGHT COLUMN: 3D Preview — sticky on both mobile and desktop */}
        <main className="min-w-0 space-y-5 order-1 min-[1041px]:order-2 sticky top-0 max-[1041px]:z-20 max-[1041px]:bg-[var(--color-bg,#0a0a0a)] max-[1041px]:pb-3 min-[1041px]:top-5">
          {/* Header Title with live status */}
          <div className="flex items-center justify-between pb-2 border-b border-line">
            <div>
              <h1 className="font-display text-[26px] max-[761px]:text-[22px] font-semibold text-ink leading-tight m-0">
                Design Your Charm
              </h1>
              <p className="mt-1 font-sans text-[13px] text-muted">Real-time 3D solid model preview</p>
            </div>
            <div>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
                engine.status === 'ready' ? 'bg-[#e3f4ea] text-[#17683f]' : 'bg-soft text-accent'
              }`}>
                <span className={`h-1.5 w-1.5 rounded-full ${engine.status === 'ready' ? 'bg-[#17683f]' : 'bg-accent animate-pulse'}`} />
                {engine.status === 'ready' ? 'Preview ready' : 'Rendering 3D solid'}
              </span>
            </div>
          </div>

          {/* 3D Viewport Component */}
          <Viewport3D
            text={cleanText}
            color={color?.hex}
            textColor={textColor?.hex}
            materialName={material}
            scale={1}
            baseGeometry={baseGeometry}
            reliefGeometry={reliefGeometry}
            accentGeometry={accentGeometry}
            accentColor={accentColor?.hex}
            accentLayer={{ 'heart-name': 'flat', spinner: 'under' }[templateOption.id]}
            geometryStatus={engine.status}
            geometryError={engine.error}
            onRetry={engine.retry}
            dimensions={preflight.dimensions}
            renderSeconds={renderSeconds}
            onCaptureReady={handleCaptureReady}
          />

          {/* Live Print Facts Card — desktop only here; repeats below grid on mobile */}
          <div className="max-[1041px]:hidden space-y-4">
            <DraftControlsBar
              hasDraft={hasDraft}
              savedAt={savedAt}
              saveStatus={saveStatus}
              onSave={manualSaveDraft}
              onRestore={handleRestoreDraft}
              onDelete={manualDeleteDraft}
              productLabel="Charm"
            />
            <PrintFactsCard report={preflight} dimensions={preflight.dimensions} />
          </div>

          {/* Customization Summary — desktop only here; repeats below grid on mobile */}
          <div className="max-[1041px]:hidden">
            <CustomizationSummary
              design={design}
              quantity={quantity}
              totalPriceRupees={totalPriceRupees}
              selectedShipping={selectedShipping}
              canAdd={preflight.printable && engine.status === 'ready' && cleanText.length > 0 && Boolean(engine.client)}
              engineClient={engine.client}
              engineParams={params}
              fontDefinition={fontDef}
              subtitleFontDefinition={subtitleFontDef}
              allowDisconnected={allowDisconnected}
              capturePreview={() => captureRef.current?.()}
            />
          </div>
          <div className="max-[1041px]:hidden">
            <FreeStlDownload
              design={design}
              quantity={quantity}
              engineClient={engine.client}
              engineParams={params}
              fontDefinition={fontDef}
              subtitleFontDefinition={subtitleFontDef}
              canExport={preflight.printable && engine.status === 'ready' && cleanText.length > 0 && Boolean(engine.client)}
              allowDisconnected={allowDisconnected}
              colorHex={color?.hex}
              textColorHex={textColor?.hex}
              accentColorHex={accentColor?.hex}
            />
          </div>
        </main>
      </div>

      {/* Mobile-only: Print Facts + Summary below all controls */}
      <div className="min-[1041px]:hidden mt-5 space-y-5">
        <DraftControlsBar
          hasDraft={hasDraft}
          savedAt={savedAt}
          saveStatus={saveStatus}
          onSave={manualSaveDraft}
          onRestore={handleRestoreDraft}
          onDelete={manualDeleteDraft}
          productLabel="Charm"
        />
        <PrintFactsCard report={preflight} dimensions={preflight.dimensions} />
        <CustomizationSummary
          design={design}
          quantity={quantity}
          totalPriceRupees={totalPriceRupees}
          selectedShipping={selectedShipping}
          canAdd={preflight.printable && engine.status === 'ready' && cleanText.length > 0 && Boolean(engine.client)}
          engineClient={engine.client}
          engineParams={params}
          fontDefinition={fontDef}
          subtitleFontDefinition={subtitleFontDef}
          allowDisconnected={allowDisconnected}
          capturePreview={() => captureRef.current?.()}
        />
        <FreeStlDownload
          design={design}
          quantity={quantity}
          engineClient={engine.client}
          engineParams={params}
          fontDefinition={fontDef}
          subtitleFontDefinition={subtitleFontDef}
          canExport={preflight.printable && engine.status === 'ready' && cleanText.length > 0 && Boolean(engine.client)}
          allowDisconnected={allowDisconnected}
          colorHex={color?.hex}
          textColorHex={textColor?.hex}
              accentColorHex={accentColor?.hex}
        />
      </div>
    </div>
  )
}
