import React from 'react'

const MESH_LABELS = {
  VALID: { text: 'Mesh valid', className: 'text-emerald-600' },
  WARNING: { text: 'Valid with warnings', className: 'text-yellow-600' },
  NEEDS_REVIEW: { text: 'Needs engineering review', className: 'text-amber-600' },
  INVALID: { text: 'Not validated – not for production', className: 'text-danger' },
}

export default function PhotoLampFactsCard({ report, dimensions }) {
  const height = dimensions?.y || dimensions?.heightMm || 120
  const diameter = dimensions?.x || dimensions?.diameterMm || dimensions?.widthMm || 90
  const estimatedHours = report?.estimatedPrintTimeHours || 6.2
  const mesh = MESH_LABELS[report?.status] ?? { text: 'Checking…', className: 'text-muted' }
  const issueCount = report?.issues?.length ?? 0

  return (
    <div className="rounded-card border border-line bg-surface p-5 text-xs shadow-xs">
      <h4 className="m-0 mb-3 font-sans text-[11px] font-bold uppercase tracking-wider text-accent">
        Quick facts
      </h4>
      <div className="grid grid-cols-3 gap-3 text-muted">
        <div className="min-w-0">
          <span className="block font-semibold text-ink">Size</span>
          <span>{height} × {diameter} mm</span>
        </div>
        <div className="min-w-0">
          <span className="block font-semibold text-ink">Print time</span>
          <span>~{estimatedHours} hrs</span>
        </div>
        <div className="min-w-0">
          <span className="block font-semibold text-ink">Lamp shell check</span>
          <span className={`font-semibold ${mesh.className}`}>{mesh.text}</span>
          {issueCount > 0 && report?.status !== 'VALID' && (
            <span className="block text-[11px] text-muted">
              {issueCount} issue{issueCount === 1 ? '' : 's'} found
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
