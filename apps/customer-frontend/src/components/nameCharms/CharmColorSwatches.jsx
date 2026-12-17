import { useState } from 'react'

// Colour picker for charm designs with two or three colour parts. Each part is a
// big swatch; picking one shows the palette to choose its colour from.

function contrastText(hex) {
  const h = (hex ?? '').replace('#', '')
  if (h.length !== 6) return '#ffffff'
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  return (r * 299 + g * 587 + b * 114) / 1000 >= 128 ? '#000000' : '#ffffff'
}

/**
 * @param {{ slots: { id: string, label: string, color?: {hex:string,label?:string}, onChange: (c:object)=>void }[], availableColors: {hex:string,label:string}[], onReset?: () => void }} props
 */
export default function CharmColorSwatches({ slots, availableColors, onReset }) {
  const [activeId, setActiveId] = useState(slots[0]?.id)
  const active = slots.find((slot) => slot.id === activeId) ?? slots[0]

  return (
    <div className="space-y-3">
      <div className={`grid gap-3 ${slots.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {slots.map((slot) => {
          const hex = slot.color?.hex ?? '#888888'
          return (
            <button
              key={slot.id}
              type="button"
              data-testid={`color-slot-${slot.id}`}
              aria-pressed={active?.id === slot.id}
              onClick={() => setActiveId(slot.id)}
              className={`flex flex-col items-center justify-between rounded-control border p-3 text-center transition-all cursor-pointer ${
                active?.id === slot.id ? 'border-accent ring-2 ring-accent ring-offset-2 ring-offset-bg' : 'border-line hover:border-accent/40'
              }`}
              style={{ backgroundColor: hex, color: contrastText(hex) }}
            >
              <span className="text-[11px] font-semibold uppercase tracking-wider opacity-90">{slot.label}</span>
              <strong className="my-2 font-mono text-[12px] tracking-wider">{hex.toUpperCase()}</strong>
              <span className="text-[11px] opacity-85">{slot.color?.label || 'Custom'}</span>
            </button>
          )
        })}
      </div>

      <div className="rounded-control border border-line bg-alt p-3">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="font-sans text-[12px] font-semibold text-ink">Choose the {active?.label?.toLowerCase()} colour:</span>
          {onReset && (
            <button type="button" onClick={onReset} className="cursor-pointer text-[11.5px] text-muted underline hover:text-accent">
              Reset colors
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2.5">
          {availableColors?.map((c) => {
            const isSelected = active?.color?.hex === c.hex
            return (
              <button
                key={c.label}
                type="button"
                title={c.label}
                aria-label={`${active?.label} colour ${c.label}`}
                onClick={() => active?.onChange(c)}
                className={`relative h-7 w-7 cursor-pointer rounded-full transition-all ${isSelected ? 'scale-105 ring-2 ring-accent ring-offset-2 ring-offset-bg' : 'hover:scale-105'}`}
                style={{ backgroundColor: c.hex, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.3)' }}
              >
                {isSelected && (
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold" style={{ color: contrastText(c.hex) }}>
                    ✓
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
