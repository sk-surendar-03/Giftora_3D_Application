/*
 * Panel layout after Lithobox Creator's "Shape & size" step (https://github.com/Joly0/lithobox-creator,
 * AGPL-3.0-or-later; see ../LICENSE-AGPL): collapsible setting cards, slider + number + unit rows,
 * "Show advanced settings", "Start from" sizes. Modified for Giftora's registry and theme.
 */
import React, { useState } from 'react'
import { getShapeDefinition } from '../shapes/registry'
import { NumberSliderField, SectionTitle, ToggleField, SelectField } from './controls'

const GROUP_LABELS = {
  size: 'Size',
  shape: 'Shape',
  lithophane: 'Photo thickness',
  base: 'Base and lid',
  opening: 'Opening',
  clearance: 'Clearances',
}
const GROUP_ORDER = ['size', 'shape', 'clearance', 'lithophane', 'base', 'opening']

// The cylinder shows only its main settings until "Show advanced settings" is on.
const CYLINDER_ADVANCED = new Set([
  'minThicknessMm', 'marginMm', 'curve', 'photoFit', 'baseHeightMm', 'lampDiameterMm', 'lampSeatDepthMm',
  'grooveDepthMm', 'baseRimMm', 'cableMode', 'cableChannel',
])
const CYLINDER_PRESETS = [
  { id: 'small', label: 'Small, Ø 8 cm', values: { diameterMm: 80, heightMm: 100 } },
  { id: 'medium', label: 'Medium, Ø 10 cm', values: { diameterMm: 100, heightMm: 130 } },
  { id: 'tall', label: 'Tall, Ø 10 cm', values: { diameterMm: 100, heightMm: 180 } },
]

function Card({ title, children, defaultOpen = true }) {
  return (
    <details open={defaultOpen} className="lb-card group rounded-card border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[15px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
        {title}
        <span className="text-[10px] text-muted transition-transform group-open:rotate-90 group-[:not([open])]:rotate-0" aria-hidden="true">
          ▶
        </span>
      </summary>
      <div className="grid gap-4 border-t border-line px-4 pb-4 pt-4">{children}</div>
    </details>
  )
}

// Renders the parameter form for any shape straight from the registry.
// `hideKeys` leaves out parameters the page controls itself; `footer` is shown after the last group.
export default function ParamForm({ shapeId, params, onChange, hideKeys = [], footer = null }) {
  const def = getShapeDefinition(shapeId)
  const [advanced, setAdvanced] = useState(false)
  const cyl = shapeId === 'cylinder'
  const set = (key, value) => onChange({ ...params, [key]: value })
  const shown = (p) => !hideKeys.includes(p.key) && (!cyl || advanced || !CYLINDER_ADVANCED.has(p.key))

  const groups = GROUP_ORDER.map((g) => ({
    id: g,
    items: def.params.filter((p) => p.group === g && shown(p)),
  })).filter((g) => g.items.length > 0)

  const preset = cyl ? CYLINDER_PRESETS.find((x) => Object.entries(x.values).every(([k, v]) => params[k] === v)) : null

  return (
    <div>
      <SectionTitle>Shape and size</SectionTitle>
      <div className="grid gap-4">
        {cyl ? (
          <>
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" className="h-4 w-4 accent-accent" checked={advanced} onChange={(e) => setAdvanced(e.target.checked)} />
              Show advanced settings
            </label>
            <SelectField
              id="lamp-cylinder-start"
              label="Start from"
              value={preset?.id ?? 'custom'}
              options={[...(preset ? [] : [{ value: 'custom', label: 'Custom size' }]), ...CYLINDER_PRESETS.map((x) => ({ value: x.id, label: x.label }))]}
              onChange={(id) => {
                const x = CYLINDER_PRESETS.find((q) => q.id === id)
                if (x) onChange({ ...params, ...x.values })
              }}
            />
          </>
        ) : null}
        {groups.map((group) => (
          <Card key={group.id} title={cyl && group.id === 'size' ? 'Cylinder' : GROUP_LABELS[group.id]}>
            {group.items.map((p) => {
              const id = `lamp-${shapeId}-${p.key}`
              if (p.kind === 'number') {
                return (
                  <NumberSliderField
                    key={p.key}
                    id={id}
                    label={cyl && p.key === 'diameterMm' ? 'Cylinder diameter' : cyl && p.key === 'heightMm' ? 'Cylinder height' : cyl && p.key === 'maxThicknessMm' ? 'Lithophane thickness' : p.label}
                    help={p.help}
                    value={params[p.key] ?? p.default}
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    unit={p.unit}
                    onChange={(v) => set(p.key, v)}
                  />
                )
              }
              if (p.kind === 'toggle') {
                return <ToggleField key={p.key} id={id} label={cyl && p.key === 'topRing' ? 'Ring on top' : p.label} help={p.help} checked={Boolean(params[p.key])} onChange={(v) => set(p.key, v)} />
              }
              return <SelectField key={p.key} id={id} label={p.label} value={String(params[p.key] ?? p.default)} options={p.options} onChange={(v) => set(p.key, v)} />
            })}
          </Card>
        ))}
        {footer}
      </div>
    </div>
  )
}
