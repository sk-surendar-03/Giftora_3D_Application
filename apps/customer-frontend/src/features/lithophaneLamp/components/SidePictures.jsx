import React, { useRef } from 'react'
import { SectionTitle } from './controls'

// "Pictures on the lamp": a polygon has a face for each side and a round lamp can carry 1 to 4 pictures. By default
// the photo above goes on every face; the customer can give a face a picture of its own.
const choice = (active) =>
  `flex-1 rounded-control border px-3 py-2 text-[12.5px] font-medium transition-colors ${
    active ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-alt text-ink hover:border-accent'
  }`

function faceLabel(shapeId, index) {
  return `Side ${index + 1}`
}

// the two choices, worded for the lamp: two sides (cylinder) or all the sides (polygon, 6 by default)
function choiceLabels(shapeId, count) {
  if (count === 2) return { same: 'Same picture on both sides', different: 'A different picture on side 2' }
  return { same: `Same picture on all ${count} sides`, different: `A different picture on each of the ${count} sides` }
}

function FaceRow({ label, photo, busy, onFile, onClear }) {
  const input = useRef(null)
  return (
    <div className="flex items-center gap-2 rounded-control border border-line bg-alt px-3 py-2">
      <span className="w-16 shrink-0 text-[12.5px] font-semibold text-ink">{label}</span>
      <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{photo ? photo.name : 'Same as the first picture'}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="h-8 shrink-0 rounded-control border border-line bg-surface px-3 text-[12px] font-semibold text-ink transition-colors hover:border-accent disabled:opacity-60"
      >
        {photo ? 'Replace' : 'Choose'}
      </button>
      {photo ? (
        <button type="button" onClick={onClear} className="h-8 shrink-0 px-1 text-[12px] font-semibold text-muted underline hover:text-accent">
          Remove
        </button>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        data-testid="lamp-face-input"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    </div>
  )
}

export default function SidePictures({ shapeId, count, mode, onMode, extras, busy, onFile, onClear, onCount }) {
  const round = shapeId === 'cylinder'
  if (!round && count < 2) return null
  const labels = choiceLabels(shapeId, count)
  return (
    <div className="mt-5" data-testid="lamp-side-pictures">
      <SectionTitle>{round ? 'Pictures on the lamp' : `Pictures on the ${count} sides`}</SectionTitle>
      {round ? (
        <p className="mb-1.5 text-[12px] text-muted">How many pictures go round the lamp?</p>
      ) : null}
      {round ? (
        <div className="mb-3 flex gap-2" role="radiogroup" aria-label="How many pictures go round the lamp">
          {[1, 2, 3, 4].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={count === n} onClick={() => onCount(n)} className={choice(count === n)}>
              {n}
            </button>
          ))}
        </div>
      ) : null}
      {count > 1 ? (
        <>
          <div className="flex gap-2" role="radiogroup" aria-label="Which picture goes where">
            <button type="button" role="radio" aria-checked={mode === 'same'} onClick={() => onMode('same')} className={choice(mode === 'same')}>
              {labels.same}
            </button>
            <button type="button" role="radio" aria-checked={mode === 'different'} onClick={() => onMode('different')} className={choice(mode === 'different')}>
              {labels.different}
            </button>
          </div>
          {mode === 'different' ? (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-[12px] text-muted">
                <span className="w-16 shrink-0 font-semibold text-ink">{faceLabel(shapeId, 0)}</span>
                <span>Your photo from above</span>
              </div>
              {Array.from({ length: count - 1 }, (_, i) => (
                <FaceRow
                  key={i}
                  label={faceLabel(shapeId, i + 1)}
                  photo={extras[i] ?? null}
                  busy={busy}
                  onFile={(file) => onFile(i, file)}
                  onClear={() => onClear(i)}
                />
              ))}
              <p className="text-[11.5px] text-muted">Any side you leave empty uses your first photo. The lamp updates a few seconds after you choose a picture.</p>
            </div>
          ) : (
            <p className="mt-2 text-[11.5px] text-muted">Your photo goes on {count === 2 ? 'both sides' : `all ${count} sides`}.</p>
          )}
        </>
      ) : (
        <p className="text-[11.5px] text-muted">One picture goes all the way round the lamp. Choose 2 or more to use more pictures.</p>
      )}
    </div>
  )
}
