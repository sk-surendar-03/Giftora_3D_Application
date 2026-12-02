import useScrollActivePill from '../hooks/useScrollActivePill'
import React, { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { NameplateCanvas } from '../features/nameplateStudio/components/NameplateCanvas'
import { ViewportControlsBar } from '../features/nameplateStudio/components/ViewportControlsBar'
import { StudioLeftPanel } from '../features/nameplateStudio/components/StudioLeftPanel'
import { TEMPLATES_LIBRARY } from '../features/nameplateStudio/core/presets'
import { useAddNameplateToCart, PHASE_LABELS } from '../features/nameplateStudio/hooks/useAddNameplateToCart'
import { fetchNameplateOptions } from '../features/nameplateStudio/api/nameplateDesignApi'
import { useAuth } from '../features/auth/useAuth'
import api from '../services/api'
import Button from '../components/ui/Button'
import NameplateFactsCard from '../components/customiser/NameplateFactsCard'
import NameplateCustomizationSummary from '../components/customiser/NameplateCustomizationSummary'
import DraftControlsBar from '../components/customiser/DraftControlsBar'
import useSettledValue from '../hooks/useSettledValue'
import { previewOrFallback } from '../utils/cartPreview'
import { isPhoneDevice } from '../utils/device'
import { flatNameplatePreview } from '../features/nameplateStudio/flatPreview'
import { useDraftPersistence } from '../features/customizerDraft/useDraftPersistence'
import {
  loadProductDraft,
  sanitizeNameplateDraft,
  deleteProductDraft,
} from '../features/customizerDraft/draftManager'

function createDefaultNameplateDesign() {
  return {
    id: `nameplate-${Date.now()}`,
    name: 'Executive Desk Nameplate',
    type: 'desk',
    shape: 'rounded-rectangle',
    mountingStyle: 'freestanding-desk',
    letteringMode: 'raised',
    materialFinish: 'metallic-pla',
    decoration: 'none',
    theme: 'Minimalist',
    widthMm: 180,
    heightMm: 50,
    baseThicknessMm: 4,
    cornerRadiusMm: 8,
    textExtrusionMm: 2.5,
    engravingDepthMm: 1.2,
    borderEnabled: true,
    borderThicknessMm: 3,
    borderWidthMm: 3,
    borderHeightMm: 2,
    textClearanceMm: 4,
    layerChangeHeightMm: 3.2,
    mountingHolesEnabled: false,
    mountingHoleDiameterMm: 4.5,
    mountingHoleInsetMm: 10,
    keyholeSlotEnabled: false,
    deskStandAngleDeg: 18,
    deskStandSupportRibs: true,
    baseColor: '#0D0D0D',
    secondaryBaseColor: '#1A1A1A',
    borderColor: '#D9AE4E',
    ledAccentColor: '#00E5FF',
    ledGlowEnabled: false,
    gradientPreviewEnabled: false,
    lines: [
      {
        id: 'line-1',
        text: 'SURENDAR',
        fontId: 'outfit',
        fontSize: 16,
        letterSpacing: 0.5,
        align: 'center',
        bold: true,
        italic: false,
        textTransform: 'uppercase',
        color: '#D9AE4E',
        yOffset: 0,
      },
    ],
  }
}

export default function NameplateCustomiser() {
  useScrollActivePill()
  const [design, setDesign] = useState(() => {
    const saved = loadProductDraft('nameplate')
    if (saved?.data) {
      const sanitized = sanitizeNameplateDraft(saved.data, createDefaultNameplateDesign())
      if (sanitized) return sanitized
    }
    return createDefaultNameplateDesign()
  })
  // the 3D model follows the design once typing pauses, so the view does not stall on every key
  const [shownDesign, designPending] = useSettledValue(design, 250)
  const [quantity, setQuantity] = useState(1)
  const [shippingOptions, setShippingOptions] = useState([])
  const [shippingMethod, setShippingMethod] = useState(null)
  const [itemNote, setItemNote] = useState('')
  const [pricingConfig, setPricingConfig] = useState(null)
  const [measurements, setMeasurements] = useState({ textWidthMm: 0, textHeightMm: 0, islandCount: 0 })

  const canvasRef = useRef(null)
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const { addToCart, phase, error: cartError, added, busy: cartBusy, clearAdded } = useAddNameplateToCart()

  const {
    hasDraft,
    savedAt,
    saveStatus,
    saveDraft: manualSaveDraft,
    deleteDraft: manualDeleteDraft,
    getRestoredData,
  } = useDraftPersistence({
    productType: 'nameplate',
    currentData: design,
    sanitizeFn: (data) => sanitizeNameplateDraft(data, createDefaultNameplateDesign()),
  })

  function handleRestoreDraft() {
    const restored = getRestoredData()
    if (restored) {
      setDesign(restored)
    }
  }

  const [cameraPreset, setCameraPreset] = useState('isometric')
  const [projection, setProjection] = useState('perspective')
  const [showBuildPlate, setShowBuildPlate] = useState(true)
  const [explodedPreview, setExplodedPreview] = useState(false)

  useEffect(() => {
    if (clearAdded) clearAdded()
  }, [design, quantity, clearAdded])

  // Load Shipping Methods
  useEffect(() => {
    let cancelled = false
    api
      .get('/settings/customizer/shipping')
      .then((res) => {
        if (cancelled) return
        const methods = Array.isArray(res.data?.methods) ? res.data.methods : []
        setShippingOptions(methods)
        if (methods.length > 0 && !shippingMethod) setShippingMethod(methods[0])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Load Nameplate Pricing Options
  useEffect(() => {
    let cancelled = false
    fetchNameplateOptions()
      .then((opts) => {
        if (cancelled) return
        if (opts) {
          setPricingConfig(opts)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // Approximate volume in cm³ for frontend guidance
  const estimatedVolumeCm3 = Math.max(
    10,
    Number(
      (
        ((design.widthMm * design.heightMm * design.baseThicknessMm * 0.75 +
          design.lines.length * 1200 +
          (design.borderEnabled ? 2800 : 0) +
          (design.mountingStyle === 'freestanding-desk' ? 4500 : 0)) /
          1000)
      ).toFixed(1)
    )
  )

  // Compute live price hint
  const basePriceCents =
    pricingConfig?.types?.find((t) => t.id === design.type)?.basePriceCents ?? 55000
  const ratePerCm3 = pricingConfig?.pricePerCm3Cents ?? 120
  const ledSurcharge = design.ledGlowEnabled ? (pricingConfig?.ledGlowSurchargeCents ?? 15000) : 0
  const layeredSurcharge =
    design.mountingStyle === 'layered-background'
      ? (pricingConfig?.layeredBackingSurchargeCents ?? 10000)
      : 0
  const unitPriceCents =
    basePriceCents + Math.ceil(estimatedVolumeCm3) * ratePerCm3 + ledSurcharge + layeredSurcharge

  const shippingCents = shippingMethod?.priceCents ?? 0
  const totalCents = unitPriceCents * quantity + shippingCents
  const totalRupees = totalCents / 100

  // Bounding envelope validation (max 260 x 140 mm)
  // not while the 3D model is still catching up with the last change (the order is built from the model)
  const canAdd = design.widthMm <= 260 && design.heightMm <= 140
  const addRef = useRef(null)

  function resetCustomization() {
    setDesign(createDefaultNameplateDesign())
    setQuantity(1)
    if (shippingOptions.length > 0) setShippingMethod(shippingOptions[0])
    manualDeleteDraft()
  }

  addRef.current = handleAddToCart

  function handleApplyTemplate(templateId) {
    const tpl = TEMPLATES_LIBRARY.find((t) => t.id === templateId)
    if (tpl) {
      setDesign((prev) => ({
        ...prev,
        ...tpl.design,
        id: prev.id,
        name: tpl.title,
      }))
    }
  }

  async function handleAddToCart() {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: '/customise/nameplate' } })
      return
    }
    if (!canAdd) return
    // the order is built from the 3D model: wait until it has caught up with the last change
    if (designPending) {
      setTimeout(() => addRef.current?.(), 300)
      return
    }

    const exportGroup = canvasRef.current?.getExportGroup()
    if (!exportGroup) return

    try {
      await addToCart({
        design,
        exportGroup,
        quantity,
        shippingMethod,
        note: itemNote.trim() || undefined,
        // the 3D view's picture; a blank one (a phone short of memory) is replaced by a flat picture of the plate
        // on a phone the flat picture is used straight away (reading the 3D view comes back blank there)
        capturePreview: () => (isPhoneDevice() ? flatNameplatePreview(design) : null) || previewOrFallback(() => canvasRef.current?.capturePngDataUrl(), () => flatNameplatePreview(design)),
      })
    } catch {
      // handled in hook
    }
  }

  return (
    <div className="mx-auto max-w-[1800px] px-10 max-[1040px]:px-7 max-[760px]:px-[18px] py-5">
      {/* Studio switcher pills */}
      <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
        <Link
          to="/3d-customisation"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-alt px-4 text-[13px] font-semibold text-muted hover:text-accent hover:border-accent transition-colors"
        >
          ← 3D Studios Hub
        </Link>
        <Link
          to="/customise"
          className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 2L2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
          Name Keychain
        </Link>
        <span data-active-pill className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border-2 border-accent bg-accent/10 px-4 text-[13px] font-semibold text-accent">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M7 8h10M7 12h10M7 16h6" />
          </svg>
          Nameplate
        </span>
        <Link
          to="/customise/qr-stand"
          className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="7" height="7" />
            <rect x="14" y="3" width="7" height="7" />
            <rect x="14" y="14" width="7" height="7" />
            <rect x="3" y="14" width="7" height="7" />
          </svg>
          QR Stand
        </Link>
        <Link
          to="/lithophane-lamp"
          className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="5" />
            <line x1="12" y1="1" x2="12" y2="3" />
            <line x1="12" y1="21" x2="12" y2="23" />
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
            <line x1="1" y1="12" x2="3" y2="12" />
            <line x1="21" y1="12" x2="23" y2="12" />
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
          </svg>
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
          <StudioLeftPanel
            design={design}
            onUpdateDesign={setDesign}
            onApplyTemplate={handleApplyTemplate}
          />
        </aside>

        {/* RIGHT COLUMN: Sticky 3D Canvas */}
        <main className="min-w-0 space-y-5 order-1 min-[1041px]:order-2 sticky top-0 max-[1040px]:z-20 max-[1040px]:bg-paper max-[1040px]:pb-3 min-[1041px]:top-5">
          <div className="flex items-center justify-between gap-3 pb-2 border-b border-line">
            <div>
              <h1 className="font-display text-[26px] max-[760px]:text-[22px] font-semibold text-ink leading-tight m-0">
                Design Your 3D Nameplate
              </h1>
              <p className="mt-1 font-sans text-[13px] text-muted">Real-time 3D solid model preview</p>
            </div>
            <div>
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-semibold bg-[#e3f4ea] text-[#17683f]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#17683f]" />
                Preview ready
              </span>
            </div>
          </div>

          <ViewportControlsBar
            cameraPreset={cameraPreset}
            onPresetChange={setCameraPreset}
            projection={projection}
            onProjectionChange={setProjection}
            showBuildPlate={showBuildPlate}
            onToggleBuildPlate={() => setShowBuildPlate((v) => !v)}
            explodedPreview={explodedPreview}
            onToggleExploded={() => setExplodedPreview((v) => !v)}
          />

          <div className="aspect-[4/3] max-h-[540px] min-h-[220px] w-full rounded-card overflow-hidden border border-line bg-surface">
            <NameplateCanvas
              ref={canvasRef}
              design={shownDesign}
              updating={designPending}
              cameraPreset={cameraPreset}
              projection={projection}
              showBuildPlate={showBuildPlate}
              explodedPreview={explodedPreview}
              onMeasurements={setMeasurements}
            />
          </div>

          {/* Desktop only: Facts Card and Customization Summary */}
          <div className="max-[1040px]:hidden space-y-5">
            <DraftControlsBar
              hasDraft={hasDraft}
              savedAt={savedAt}
              saveStatus={saveStatus}
              onSave={manualSaveDraft}
              onRestore={handleRestoreDraft}
              onDelete={manualDeleteDraft}
              productLabel="Nameplate"
            />
            <NameplateFactsCard />
            <NameplateCustomizationSummary
              design={design}
              volumeCm3={estimatedVolumeCm3}
              quantity={quantity}
              onQuantityChange={setQuantity}
              totalPriceRupees={totalRupees}
              shippingMethod={shippingMethod}
              shippingOptions={shippingOptions}
              onShippingChange={setShippingMethod}
              canAdd={canAdd}
              busy={cartBusy}
              phase={PHASE_LABELS[phase]}
              added={added}
              error={cartError}
              note={itemNote}
              onNoteChange={setItemNote}
              onAddToCart={handleAddToCart}
            />
          </div>
        </main>
      </div>

      {/* Mobile-only: Facts + Summary below all controls */}
      <div className="min-[1041px]:hidden mt-5 space-y-5">
        <DraftControlsBar
          hasDraft={hasDraft}
          savedAt={savedAt}
          saveStatus={saveStatus}
          onSave={manualSaveDraft}
          onRestore={handleRestoreDraft}
          onDelete={manualDeleteDraft}
          productLabel="Nameplate"
        />
        <NameplateFactsCard />
        <NameplateCustomizationSummary
          design={design}
          volumeCm3={estimatedVolumeCm3}
          quantity={quantity}
          onQuantityChange={setQuantity}
          totalPriceRupees={totalRupees}
          shippingMethod={shippingMethod}
          shippingOptions={shippingOptions}
          onShippingChange={setShippingMethod}
          canAdd={canAdd}
          busy={cartBusy}
          phase={PHASE_LABELS[phase]}
          added={added}
          error={cartError}
          note={itemNote}
          onNoteChange={setItemNote}
          onAddToCart={handleAddToCart}
        />
      </div>
    </div>
  )
}
