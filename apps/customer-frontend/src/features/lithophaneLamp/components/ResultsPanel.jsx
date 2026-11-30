import React, { useId } from 'react'
import { Link } from 'react-router-dom'
import QuantitySelector from '../../../components/product/QuantitySelector'
import { SectionTitle } from './controls'

const Row = ({ label, value }) => (
  <div className="flex justify-between gap-4 text-[13.5px]">
    <dt className="text-muted">{label}</dt>
    <dd className="min-w-0 text-right font-medium text-ink">{value}</dd>
  </div>
)

// Plain words for the real 3D check of each file. Nothing here says a lamp is ready to print.
const STATUS_TEXT = {
  VALID: { text: 'No problems found', className: 'text-[#17683f]' },
  WARNING: { text: 'Small issues', className: 'text-amber-700' },
  NEEDS_REVIEW: { text: 'Needs review', className: 'text-amber-700' },
  INVALID: { text: 'Defect found', className: 'text-danger' },
}

const baseButton = 'h-10 rounded-control border text-[13px] font-semibold transition-colors'

export default function ResultsPanel({ shape, status, progress, result, error, photo, check, download, order }) {
  const noteId = useId()
  const dims = result ? result.dimensionsMm : null
  const parts = check?.parts ?? []
  const downloadBusy = Boolean(download.busy)
  const downloadActive = download.enabled && !downloadBusy

  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <SectionTitle>Your lamp</SectionTitle>
      <dl className="space-y-2">
        <Row label="Shape" value={shape.label} />
        <Row label="Photo" value={photo ? photo.name : 'Not added yet'} />
        <Row
          label="Size"
          value={dims ? `${dims.widthMm.toFixed(0)} × ${dims.depthMm.toFixed(0)} × ${dims.heightMm.toFixed(0)} mm` : 'Shown once the lamp is built'}
        />
        <Row label="Triangles" value={result ? result.triangleCount.toLocaleString('en-IN') : '—'} />
        {order.unitPriceLabel ? <Row label="Price per lamp" value={order.unitPriceLabel} /> : null}
      </dl>

      {status === 'generating' ? (
        <p className="mt-3 text-[12.5px] text-muted" role="status">
          Building your lamp… {Math.round(progress * 100)}%
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 rounded-control bg-alt px-3 py-2 text-[12.5px] text-ink">
          {error.message}
        </p>
      ) : null}
      {result && result.warnings.length > 0 ? (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-[12.5px] text-muted">
          {result.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 border-t border-line pt-4">
        <SectionTitle right={check?.source === 'file' ? 'Full detail' : check?.source === 'preview' ? 'Preview' : null}>3D check</SectionTitle>
        {parts.length === 0 ? (
          <p className="text-[12.5px] text-muted">The 3D check runs once your lamp is built.</p>
        ) : (
          <ul className="m-0 grid list-none gap-1.5 p-0" aria-label="3D check of each file">
            {parts.map((p) => {
              const s = STATUS_TEXT[p.status] ?? { text: String(p.status), className: 'text-muted' }
              return (
                <li key={p.key} className="flex justify-between gap-3 text-[13px]">
                  <span className="text-muted">{p.label}</span>
                  <span className={`font-semibold ${s.className}`}>{s.text}</span>
                </li>
              )
            })}
          </ul>
        )}
        {check?.source === 'preview' ? (
          <p className="mt-2 text-[11.5px] text-muted">
            This is the check of the light preview. Downloads and orders are built again at full detail and checked again.
          </p>
        ) : null}
      </div>

      <div className="mt-4 border-t border-line pt-4">
        <SectionTitle>Download</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={download.onStl}
            disabled={!downloadActive}
            title={download.enabled ? 'One file per part (zipped when there is more than one)' : download.reason}
            className={`${baseButton} ${downloadActive ? 'border-accent bg-surface text-accent hover:bg-accent/10' : 'cursor-not-allowed border-line bg-alt text-muted opacity-70'}`}
          >
            {download.busy === 'stl' ? 'Building…' : 'Download STL'}
          </button>
          <button
            type="button"
            onClick={download.on3mf}
            disabled={!downloadActive}
            title={download.enabled ? 'All parts laid out on one print plate' : download.reason}
            className={`${baseButton} ${downloadActive ? 'border-accent bg-surface text-accent hover:bg-accent/10' : 'cursor-not-allowed border-line bg-alt text-muted opacity-70'}`}
          >
            {download.busy === '3mf' ? 'Building…' : 'Download 3MF'}
          </button>
        </div>
        {downloadBusy ? (
          <p className="mt-2 text-[12px] text-muted" role="status">
            Building the full-detail file… {Math.round((download.progress || 0) * 100)}%
          </p>
        ) : null}
        {!download.enabled && download.reason ? <p className="mt-2 text-[11.5px] text-muted">{download.reason}</p> : null}
        {download.message ? (
          <p className="mt-2 rounded-control bg-alt px-3 py-2 text-[12px] text-ink" role="status">
            {download.message}
          </p>
        ) : null}
        {download.error ? (
          <p className="mt-2 rounded-control bg-[#fbe6e2] px-3 py-2 text-[12px] font-medium text-danger" role="alert">
            {download.error}
          </p>
        ) : null}
        <p className="mt-2 text-[11.5px] text-muted">The preview is a lighter version of your lamp. Downloads and orders use the same settings at full detail.</p>
      </div>

      <div className="mt-4 border-t border-line pt-4">
        <SectionTitle>Order</SectionTitle>
        <div className="flex flex-wrap items-end gap-4">
          <QuantitySelector value={order.quantity} onChange={order.onQuantity} />
          {order.totalLabel ? (
            <div className="min-w-0">
              <span className="block text-[11.5px] text-muted">Estimated total</span>
              <span className="block font-sans text-[20px] font-bold text-ink">{order.totalLabel}</span>
            </div>
          ) : null}
        </div>
        <p className="mt-1 text-[11.5px] text-muted">The final price is confirmed when the lamp is added to your cart.</p>

        {order.shippingOptions.length > 0 ? (
          <div className="mt-3">
            <label htmlFor={`${noteId}-ship`} className="mb-1 block text-[12.5px] font-medium text-ink">
              Delivery
            </label>
            <select
              id={`${noteId}-ship`}
              value={order.shippingValue}
              onChange={(e) => order.onShipping(e.target.value)}
              className="block h-10 w-full rounded-control border border-line bg-surface px-3 text-[13px] text-ink focus:border-accent focus:outline-none"
            >
              {order.shippingOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="mt-3">
          <label htmlFor={noteId} className="mb-1 block text-[12.5px] font-medium text-ink">
            Note <span className="font-normal text-muted">(optional)</span>
          </label>
          <textarea
            id={noteId}
            rows={2}
            maxLength={500}
            value={order.note}
            onChange={(e) => order.onNote(e.target.value)}
            placeholder="Add a message or delivery note"
            className="block w-full resize-none rounded-control border border-line bg-alt px-3 py-2 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        {order.notice ? (
          <p className="mt-3 rounded-control bg-alt px-3 py-2 text-[12.5px] text-ink" role="status">
            {order.notice}
          </p>
        ) : null}
        {order.requiresAck ? (
          <label className="mt-3 flex cursor-pointer items-start gap-2 text-[12.5px] text-ink">
            <input type="checkbox" checked={order.ack} onChange={(e) => order.onAck(e.target.checked)} className="mt-0.5 h-4 w-4 accent-accent" />
            <span>I understand this lamp will be held for manual engineering review.</span>
          </label>
        ) : null}
        {order.added ? (
          <p className="mt-3 rounded-control bg-[#e3f4ea] px-3 py-2 text-[13px] font-semibold text-[#17683f]" role="status">
            ✓ Added to cart.{' '}
            <Link to="/cart" className="underline">
              View cart
            </Link>
          </p>
        ) : null}
        {order.error ? (
          <p className="mt-3 rounded-control bg-[#fbe6e2] px-3 py-2 text-[12.5px] font-medium text-danger" role="alert">
            {order.error}
          </p>
        ) : null}

        <button
          type="button"
          onClick={order.onAdd}
          disabled={!order.enabled || order.busy}
          title={order.enabled ? undefined : order.reason}
          className={`mt-4 h-11 w-full rounded-control text-[14px] font-semibold transition-opacity ${
            order.enabled && !order.busy ? 'bg-accent text-on-accent hover:opacity-90' : 'cursor-not-allowed bg-accent text-on-accent opacity-50'
          }`}
        >
          {order.busy ? order.phaseLabel : order.signedIn ? 'Continue to cart' : 'Sign in to continue'}
        </button>
        {!order.enabled && order.reason ? <p className="mt-2 text-[11.5px] text-muted">{order.reason}</p> : null}
      </div>
    </div>
  )
}
