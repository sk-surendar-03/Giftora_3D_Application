import React from 'react'
import { Link } from 'react-router-dom'
import Button from '../ui/Button'
import QuantitySelector from '../product/QuantitySelector'

const SHAPE_NAMES = {
  cylinder: 'Cylindrical Lamp',
  rectangle: 'Rectangular Light Box',
  four_sided: 'Four-Sided Memory Lamp',
  prism_4: 'Four-Sided Memory Lamp',
  heart: 'Heart-Shaped Lamp',
  curved: 'Curved Portrait Lamp',
  moon: 'Moon Photo Lamp',
  hexagonal: 'Hexagonal Lantern',
  lantern_6: 'Hexagonal Lantern',
  circular: 'Circular Medallion',
  medallion: 'Circular Medallion',
  rotating: 'Rotating Photo Lamp',
  carousel_3: 'Rotating Photo Lamp',
}

export default function PhotoLampCustomizationSummary({
  project,
  volumeCm3 = 0,
  quantity = 1,
  onQuantityChange,
  totalPriceRupees,
  unitPriceRupees,
  shippingMethod,
  shippingOptions = [],
  onShippingChange,
  canAdd = true,
  busy = false,
  phase,
  added = false,
  error,
  note = '',
  onNoteChange,
  onAddToCart,
  onOpenEstimator,
  meshPolicy,
  meshAcknowledged = false,
  onMeshAcknowledgedChange,
  modelledPhotos,
  uploadedPhotos,
}) {
  const shapeName = SHAPE_NAMES[project?.shape] || 'Custom Photo Lamp'
  const usedPhotos = modelledPhotos ?? Math.min(1, project?.photos?.length || 0)
  const totalPhotos = uploadedPhotos ?? (project?.photos?.length || 0)
  const photosLabel = totalPhotos > usedPhotos ? `${usedPhotos} of ${totalPhotos} used in the 3D model` : String(usedPhotos)
  const heightMm = project?.printSettings?.modelHeightMm || 120
  const widthOrDiaMm = project?.printSettings?.modelDiameterMm || project?.printSettings?.modelWidthMm || 90
  const baseEnabled = project?.baseSettings?.enabled !== false
  const hasEngraving = Boolean(project?.baseSettings?.engravedText?.trim())
  const lightEnabled = project?.lighting?.isOn !== false
  const lightPreset = project?.lighting?.colorPreset || 'Warm'

  const calculatedTotal =
    totalPriceRupees != null && !Number.isNaN(totalPriceRupees)
      ? `₹${Math.round(totalPriceRupees).toLocaleString('en-IN')}`
      : null

  return (
    <div className="rounded-card border border-line bg-surface p-6 shadow-sm">
      {/* Header with Live Calculated Price */}
      <div className="flex items-center justify-between pb-3.5 border-b border-line">
        <div>
          <h3 className="font-sans text-[12px] font-bold uppercase tracking-[0.16em] text-accent m-0">
            Your order
          </h3>
        </div>
        {calculatedTotal ? (
          <span className="font-sans text-[22px] font-bold text-ink">
            {calculatedTotal}
          </span>
        ) : (
          <span className="font-sans text-[14px] text-muted animate-pulse">
            Calculating price…
          </span>
        )}
      </div>

      {/* Specifications Breakdown */}
      <dl className="mt-4 space-y-2">
        <div className="flex justify-between gap-4 text-[13.5px]">
          <dt className="text-muted">Shape</dt>
          <dd className="font-medium text-ink">{shapeName}</dd>
        </div>

        <div className="flex justify-between gap-4 text-[13.5px]">
          <dt className="text-muted">Size</dt>
          <dd className="font-medium text-ink">
            {heightMm} &times; {widthOrDiaMm} mm
          </dd>
        </div>

        <div className="flex justify-between gap-4 text-[13.5px]">
          <dt className="text-muted">Photos</dt>
          <dd className="font-medium text-ink text-right">{photosLabel}</dd>
        </div>

        <div className="flex justify-between gap-4 text-[13.5px]">
          <dt className="text-muted">Base</dt>
          <dd className="font-medium text-ink">{baseEnabled ? 'Included' : 'None'}</dd>
        </div>

        {hasEngraving && (
          <div className="flex justify-between gap-4 text-[13.5px]">
            <dt className="text-muted">Base Engraving</dt>
            <dd className="font-medium text-ink font-mono truncate max-w-[180px]">
              &ldquo;{project.baseSettings.engravedText}&rdquo;
            </dd>
          </div>
        )}

        <div className="flex justify-between gap-4 text-[13.5px]">
          <dt className="text-muted">Light</dt>
          <dd className="font-medium text-ink capitalize">
            {lightEnabled ? lightPreset : 'Off'}
          </dd>
        </div>

        {/* Quantity Row */}
        <div className="flex justify-between items-center gap-4 text-[13.5px] pt-1">
          <dt className="text-muted">Quantity</dt>
          <dd>
            <QuantitySelector value={quantity} onChange={onQuantityChange} />
          </dd>
        </div>

        {/* Shipping Method Selector */}
        {shippingOptions.length > 0 && (
          <div className="flex justify-between items-center gap-4 text-[13.5px] pt-2 border-t border-line">
            <dt className="text-muted">Shipping</dt>
            <dd>
              <select
                value={shippingMethod?.name ?? shippingMethod?.id ?? ''}
                onChange={(e) => {
                  const m = shippingOptions.find(
                    (x) => (x.name || x.id) === e.target.value
                  )
                  if (m) onShippingChange(m)
                }}
                className="rounded-control border border-line bg-alt px-2.5 py-1 text-[12.5px] text-ink focus:border-accent focus:outline-none"
              >
                {shippingOptions.map((m) => {
                  const rawRate = Number(m.rate ?? m.priceCents ?? m.feeCents ?? 0)
                  const fee = !Number.isFinite(rawRate) || rawRate <= 0
                    ? 0
                    : (rawRate > 500 ? Math.round(rawRate / 100) : Math.round(rawRate))
                  const feeLabel = fee === 0 ? 'FREE' : `₹${fee}`
                  return (
                    <option key={m.id || m.name} value={m.name || m.id}>
                      {m.name} ({feeLabel})
                    </option>
                  )
                })}
              </select>
            </dd>
          </div>
        )}
      </dl>

      {/* Item-level Customer Note */}
      <div className="mt-4 pt-3.5 border-t border-line">
        <label
          htmlFor="photolamp-note-input"
          className="block font-sans text-[12px] font-bold tracking-[0.06em] uppercase text-accent mb-1.5"
        >
          Gift note <span className="text-muted font-normal lowercase tracking-normal">(optional)</span>
        </label>
        <textarea
          id="photolamp-note-input"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => onNoteChange && onNoteChange(e.target.value)}
          placeholder="Add a message or delivery note"
          className="w-full rounded-control border border-line bg-alt px-3 py-2 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none resize-none"
        />
        <div className="flex justify-between items-center text-[10.5px] text-muted mt-1">
          {note.trim() ? (
            <button
              type="button"
              onClick={() => onNoteChange && onNoteChange('')}
              className="text-danger hover:underline cursor-pointer"
            >
              Clear note
            </button>
          ) : (
            <span />
          )}
          <span>{note.length}/500</span>
        </div>
      </div>

      {meshPolicy?.notice && (
        <div className="mt-4 rounded-control border border-[#f0d47a] bg-[#fdf8e1] px-3.5 py-2.5 text-[12.5px] text-[#7a5c00]">
          <p className="m-0 font-semibold">{meshPolicy.blocked ? 'Cannot be ordered yet' : 'Manual review needed'}</p>
          <p className="m-0 mt-0.5">{meshPolicy.notice}</p>
          {meshPolicy.requiresAcknowledgement && (
            <label className="mt-2 flex cursor-pointer items-start gap-2 font-medium">
              <input
                type="checkbox"
                checked={meshAcknowledged}
                onChange={(e) => onMeshAcknowledgedChange && onMeshAcknowledgedChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
              />
              <span>I understand my order will be reviewed by an engineer before production.</span>
            </label>
          )}
        </div>
      )}

      {/* Added to Cart Success Banner */}
      {added && (
        <p className="mt-4 text-[13.5px] font-semibold text-[#17683f] bg-[#e3f4ea] px-3.5 py-2 rounded-control">
          &check; Added to cart.{' '}
          <Link to="/cart" className="underline font-bold">
            View cart
          </Link>
        </p>
      )}

      {/* Error Alert Banner */}
      {error && (
        <p className="mt-4 text-[13.5px] font-semibold text-danger bg-[#fbe6e2] px-3.5 py-2 rounded-control">
          {error}
        </p>
      )}

      {/* Validation Prompt when not ready */}
      {!canAdd && !busy && (
        <p className="mt-4 text-[12.5px] text-muted">
          {meshPolicy?.blocked
            ? 'This lamp cannot be ordered until its 3D file passes our checks.'
            : meshPolicy?.requiresAcknowledgement && !meshAcknowledged
              ? 'Please confirm the review notice above to continue.'
              : 'Upload a photo to continue.'}
        </p>
      )}

      {/* Primary Action Buttons */}
      <div className="mt-6 flex flex-col gap-3">
        <Button
          variant="primary"
          size="lg"
          onClick={onAddToCart}
          disabled={busy || !canAdd}
          className="w-full text-base font-semibold"
        >
          {busy
            ? (phase || 'Adding Photo Lamp to cart...')
            : calculatedTotal
            ? `Add Photo Lamp to Cart • ${calculatedTotal}`
            : 'Add Photo Lamp to Cart'}
        </Button>

        <div className="flex gap-3">
          <Link to="/cart" className="flex-1">
            <Button variant="secondary" size="md" className="w-full">
              View Cart
            </Button>
          </Link>
          {onOpenEstimator ? (
            <Button
              variant="ghost"
              size="md"
              onClick={onOpenEstimator}
              className="flex-1"
            >
              Cost Estimator
            </Button>
          ) : (
            <Link to="/products" className="flex-1">
              <Button variant="ghost" size="md" className="w-full">
                Shop All
              </Button>
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}
