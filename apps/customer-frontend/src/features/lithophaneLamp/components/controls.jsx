import React from 'react'

export function SectionTitle({ children, right }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <span className="font-sans text-[12px] font-bold uppercase tracking-[0.14em] text-accent">{children}</span>
      {right ? <span className="min-w-0 truncate text-[11px] font-medium text-muted">{right}</span> : null}
    </div>
  )
}

export function SliderField({ id, label, value, min, max, step, unit = '', onChange, format }) {
  const shown = format ? format(value) : `${value}${unit ? ` ${unit}` : ''}`
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="min-w-0 truncate text-[12.5px] font-medium text-ink">
          {label}
        </label>
        <span className="shrink-0 font-mono text-[12px] text-muted">{shown}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="block w-full accent-accent"
      />
    </div>
  )
}

export function ToggleField({ id, label, checked, onChange, help }) {
  return (
    <label htmlFor={id} className="flex min-w-0 cursor-pointer items-center justify-between gap-3 text-[12.5px] text-ink">
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        {help ? <span className="block text-[11px] text-muted">{help}</span> : null}
      </span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 cursor-pointer accent-accent"
      />
    </label>
  )
}

export function SelectField({ id, label, value, options, onChange }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[12.5px] font-medium text-ink">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="block h-10 w-full rounded-control border border-line bg-surface px-3 text-[13px] text-ink focus:border-accent focus:outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

// Lithobox-style number setting: label, slider, number box and unit on one row.
// (Layout after Lithobox Creator's settings panel, AGPL-3.0-or-later; see ../LICENSE-AGPL.)
export function NumberSliderField({ id, label, help, value, min, max, step, unit = '', onChange }) {
  const decimals = String(step).includes('.') ? String(step).split('.')[1].length : 0
  const clamp = (v) => Math.min(max, Math.max(min, v))
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 flex items-center gap-1.5 text-[13px] text-ink">
        {label}
        {help ? (
          <span title={help} className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-line text-[10px] text-muted">
            ?
          </span>
        ) : null}
      </label>
      <div className="flex items-center gap-3">
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="block min-w-0 flex-1 accent-accent"
        />
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step={step}
          value={Number(value).toFixed(decimals)}
          onChange={(e) => {
            const n = Number(e.target.value)
            if (e.target.value !== '' && Number.isFinite(n)) onChange(clamp(n))
          }}
          className="h-9 w-[72px] shrink-0 rounded-control border border-line bg-surface px-2 text-center text-[13px] text-ink focus:border-accent focus:outline-none"
        />
        <span className="w-7 shrink-0 text-[12px] text-muted">{unit}</span>
      </div>
    </div>
  )
}
