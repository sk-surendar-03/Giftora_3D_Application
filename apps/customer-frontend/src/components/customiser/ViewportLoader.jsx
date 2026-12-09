import { useEffect, useState } from 'react'
import BrandLoader from '../common/BrandLoader.jsx'

// The loading screen of the 3D views (the shop's branded loader: logo, turning ring, a step title and a progress bar while
// the first model is built), and a small "Updating…" pill while an already shown model is rebuilt.
const PHASES = [
  { title: 'Getting things ready…', subtitle: 'Loading the 3D tools' },
  { title: 'Building your 3D model…', subtitle: 'Shaping it from your choices' },
  { title: 'Almost ready…', subtitle: 'Finishing the preview' },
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
  return <BrandLoader variant="overlay" title={step.title} subtitle={step.subtitle} progress={(Math.min(phase, phases.length - 1) + 1) / phases.length} testId="viewport-loader" />
}

export function ViewportUpdating({ show }) {
  if (!show) return null
  return (
    <div className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-2 rounded-full border border-accent/40 bg-surface/90 px-3 py-1 text-[11.5px] font-medium text-accent shadow-md backdrop-blur-sm">
      <span className="h-2 w-2 animate-ping rounded-full bg-accent" />
      <span>Updating your model…</span>
    </div>
  )
}
