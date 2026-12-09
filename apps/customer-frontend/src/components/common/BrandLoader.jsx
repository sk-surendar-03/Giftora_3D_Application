import { useState } from 'react'

/**
 * The shop's one loading screen: the JAS 3D PRINTING logo with a gold ring turning around it, a title, an optional
 * line under it and a progress bar. Used everywhere something is loading, so every wait looks the same.
 *
 *   variant "page"     fills the page area (the default; replaces a plain "Loading…" text)
 *   variant "overlay"  covers the box it sits in (a 3D view that is building its first model)
 *   variant "inline"   a small row for a part of a page that is waiting
 *
 *   progress           0 to 1 for a bar that fills; leave it out for a bar that slides while the length is unknown
 *   testId             for tests
 *
 * It respects "reduce motion": the ring and the bar stand still.
 */
export default function BrandLoader({ variant = 'page', title = 'Loading…', subtitle, progress, testId = 'brand-loader', className = '' }) {
  const [logoFailed, setLogoFailed] = useState(false)
  const inline = variant === 'inline'

  const frame =
    variant === 'overlay'
      ? 'absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0a0b0e]/95 p-6 text-center backdrop-blur-md'
      : inline
        ? 'flex items-center justify-center gap-3 py-6 text-center'
        : 'flex min-h-[60vh] flex-col items-center justify-center px-4 py-16 text-center'

  const mark = (
    <div className={`relative shrink-0 ${inline ? 'h-9 w-9' : 'mb-5 h-20 w-20'}`} aria-hidden="true">
      <span className="absolute inset-0 rounded-full border-2 border-accent/20" />
      <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-accent motion-reduce:animate-none" />
      {logoFailed ? (
        <span className="absolute inset-[30%] animate-pulse rounded-full bg-accent/50 motion-reduce:animate-none" />
      ) : (
        <img
          src="/jas-logo-192.webp"
          alt=""
          draggable="false"
          className="brand-glow absolute inset-[9%] h-[82%] w-[82%] select-none rounded-full object-contain"
          onError={() => setLogoFailed(true)}
        />
      )}
    </div>
  )

  return (
    <div className={`${frame} ${className}`} role="status" aria-live="polite" aria-busy="true" data-testid={testId}>
      {mark}
      {inline ? (
        <span className="font-sans text-[14px] text-muted">{title}</span>
      ) : (
        <>
          <h3 className="m-0 font-display text-[17px] font-semibold tracking-tight text-ink">{title}</h3>
          {subtitle && <p className="mt-1.5 max-w-xs font-sans text-[13px] text-muted">{subtitle}</p>}
          <div className="mt-4 h-1 w-48 overflow-hidden rounded-full bg-line/60">
            {typeof progress === 'number' ? (
              <div className="h-full bg-accent transition-all duration-700 ease-out" style={{ width: `${Math.round(Math.min(1, Math.max(0.05, progress)) * 100)}%` }} />
            ) : (
              <div className="brand-bar-slide h-full w-1/3 rounded-full bg-accent" />
            )}
          </div>
        </>
      )}
    </div>
  )
}
