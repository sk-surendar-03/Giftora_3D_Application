import { useEffect, useState } from 'react'

// The loading screen of the Name Keychain 3D view, shared by the other studios so they all load the same way:
// a centered overlay with a spinner, a step title and a progress bar while the first model is built, and a small
// "Updating 3D model…" pill while an already shown model is rebuilt.
const PHASES = [
  { title: 'Initializing 3D engine…', subtitle: 'Loading the 3D kernel & font definitions' },
  { title: 'Generating 3D model…', subtitle: 'Computing solid layers & extrusions' },
  { title: 'Preparing solid preview…', subtitle: 'Finalizing mesh buffers & rendering solid' },
]

// `loading`: true until the first model is on screen. It stays up at least `minMs` so it never just flashes.
export function ViewportLoader({ loading, phases = PHASES, minMs = 700 }) {
  const [shown, setShown] = useState(true)
  const [phase, setPhase] = useState(0)

  useEffect(() => {
    if (loading) {
      setShown(true)
      return undefined
    }
    const t = setTimeout(() => setShown(false), minMs)
    return () => clearTimeout(t)
  }, [loading, minMs])

  useEffect(() => {
    if (!shown) {
      setPhase(0)
      return undefined
    }
    const t1 = setTimeout(() => setPhase(1), 1100)
    const t2 = setTimeout(() => setPhase(2), 2400)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [shown])

  if (!shown) return null
  const step = phases[Math.min(phase, phases.length - 1)]
  return (
    <div
      className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0a0b0e]/95 p-6 text-center backdrop-blur-md"
      role="status"
      aria-live="polite"
      data-testid="viewport-loader"
    >
      <div className="relative mb-5 flex h-14 w-14 items-center justify-center">
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-accent/20 border-t-accent" />
        <div className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/20">
          <div className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent" />
        </div>
      </div>
      <h3 className="m-0 font-display text-[17px] font-semibold tracking-tight text-ink">{step.title}</h3>
      <p className="mb-4 mt-1.5 max-w-xs font-sans text-[13px] text-muted">{step.subtitle}</p>
      <div className="h-1 w-48 overflow-hidden rounded-full bg-line/60">
        <div
          className="h-full bg-accent transition-all duration-700 ease-out"
          style={{ width: `${((Math.min(phase, phases.length - 1) + 1) / phases.length) * 100}%` }}
        />
      </div>
    </div>
  )
}

export function ViewportUpdating({ show }) {
  if (!show) return null
  return (
    <div className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-2 rounded-full border border-accent/40 bg-surface/90 px-3 py-1 text-[11.5px] font-medium text-accent shadow-md backdrop-blur-sm">
      <span className="h-2 w-2 animate-ping rounded-full bg-accent" />
      <span>Updating 3D model…</span>
    </div>
  )
}
