import React from 'react'
import { SHAPE_DEFINITIONS } from '../shapes/registry'
import { SectionTitle } from './controls'

export default function ShapePicker({ value, onChange }) {
  const current = SHAPE_DEFINITIONS.find((s) => s.id === value)
  return (
    <div>
      <SectionTitle right={`${SHAPE_DEFINITIONS.length} shapes`}>1. Lamp shape</SectionTitle>
      <div className="-mx-5 flex gap-2.5 overflow-x-auto px-5 pb-2 no-scrollbar" role="radiogroup" aria-label="Lamp shape">
        {SHAPE_DEFINITIONS.map((shape) => {
          const selected = shape.id === value
          return (
            <button
              key={shape.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(shape.id)}
              className={`w-36 shrink-0 rounded-[6px] border p-3 text-left transition-colors ${
                selected ? 'border-accent bg-soft ring-1 ring-accent' : 'border-line bg-surface hover:border-accent/50'
              }`}
            >
              <span className={`block text-[13px] font-semibold leading-tight ${selected ? 'text-accent' : 'text-ink'}`}>
                {shape.label}
              </span>
              {!shape.implemented ? (
                <span className="mt-1.5 inline-block max-w-full truncate rounded-full border border-line bg-alt px-2 py-0.5 text-[10px] font-semibold uppercase text-muted">
                  Being built
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      {current ? <p className="mt-1 text-[12px] leading-snug text-muted">{current.description}</p> : null}
    </div>
  )
}
