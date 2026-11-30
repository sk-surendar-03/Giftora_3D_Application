import { describeLithophane } from './lithophaneDescription.js'

export default function LithophaneDetails({ config, templateId }) {
  const rows = describeLithophane(templateId, config)
  return (
    <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted">
      {rows.map((row) => (
        <div key={row.label} className="flex gap-1">
          <dt>{row.label}:</dt>
          <dd className="text-ink font-medium">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}
