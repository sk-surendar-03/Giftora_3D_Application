import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  DRAFTS_CHANGED_EVENT,
  deleteProductDraft,
  listSavedDrafts,
} from '../../features/customizerDraft/draftManager.js'

function ago(ts) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

/** Live list of the customer's saved drafts (latest 5, every customiser). */
export function useSavedDrafts() {
  const [drafts, setDrafts] = useState(() => listSavedDrafts())
  useEffect(() => {
    const refresh = () => setDrafts(listSavedDrafts())
    window.addEventListener(DRAFTS_CHANGED_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(DRAFTS_CHANGED_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  return drafts
}

function DraftRow({ d, onNavigate }) {
  return (
    <li className="flex items-center gap-2 rounded-control hover:bg-soft">
      <Link
        to={d.url}
        onClick={onNavigate}
        className="min-w-0 flex-1 px-3 py-2 text-decoration-none"
      >
        <span className="block truncate text-[13.5px] font-semibold text-ink">{d.product}</span>
        <span className="block truncate text-[12px] text-muted">
          {d.title ? `${d.title} · ` : ''}
          {ago(d.savedAt)}
        </span>
      </Link>
      <button
        type="button"
        onClick={() => deleteProductDraft(d.productType)}
        aria-label={`Delete ${d.product} draft`}
        title="Delete draft"
        className="mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted hover:bg-danger/10 hover:text-danger"
      >
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </li>
  )
}

export default function DraftsMenu() {
  const drafts = useSavedDrafts()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Saved drafts (${drafts.length})`}
        aria-expanded={open}
        title="Saved drafts"
        className="relative flex h-[42px] w-[42px] max-[480px]:h-9 max-[480px]:w-9 items-center justify-center rounded-full text-ink hover:bg-soft"
      >
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
          <path d="M14 3v5h5M9 13h6M9 17h4" />
        </svg>
        {drafts.length > 0 && (
          <span className="absolute top-[3px] right-[2px] flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10.5px] font-bold text-on-accent">
            {drafts.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-[280px] max-w-[calc(100vw-24px)] rounded-card border border-border bg-surface p-2 shadow-lg max-[760px]:fixed max-[760px]:left-3 max-[760px]:right-3 max-[760px]:top-[72px] max-[760px]:w-auto max-[760px]:max-w-none max-[760px]:max-h-[calc(100dvh-90px)] max-[760px]:overflow-y-auto">
          <p className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">My drafts</p>
          {drafts.length === 0 ? (
            <p className="px-3 py-3 text-[13px] text-muted">No saved drafts yet. Designs you save appear here.</p>
          ) : (
            <ul className="flex flex-col">
              {drafts.map((d) => (
                <DraftRow key={d.productType} d={d} onNavigate={() => setOpen(false)} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Phone menu: one "My Drafts" row that opens the list only when tapped, so a long list of drafts never pushes the other
 * menu links down.
 */
export function DraftsDrawerSection({ onNavigate }) {
  const drafts = useSavedDrafts()
  const [open, setOpen] = useState(false)
  if (drafts.length === 0) return null
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent p-0 py-2 text-left text-sm font-medium text-ink hover:text-accent"
      >
        <span>My Drafts ({drafts.length})</span>
        <svg
          className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul className="pb-1">
          {drafts.map((d) => (
            <DraftRow key={d.productType} d={d} onNavigate={onNavigate} />
          ))}
        </ul>
      )}
    </li>
  )
}
