import React, { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Button from '../../../components/ui/Button'

const THEME_STYLESHEET_HREF = '/giftora-lithobox-theme.css'
const THEME_STYLESHEET_ID = 'giftora-lithobox-theme'

/**
 * Embeds the ORIGINAL, UNMODIFIED Lithobox Creator application
 * (https://github.com/Joly0/lithobox-creator), built from its own source and
 * served byte-for-byte from /lithobox-creator/ (a static copy of its own
 * `dist/` output — see apps/customer-frontend/public/lithobox-creator/).
 *
 * Licensing: Lithobox Creator is licensed under the GNU Affero General
 * Public License v3.0-or-later. This integration accepts those obligations
 * for this feature and:
 *   - Serves the application completely unmodified (no algorithm, UI, or
 *     asset inside /public/lithobox-creator/ has been changed).
 *   - Preserves its original LICENSE file and README, copied alongside it.
 *   - Preserves the application's own in-app "GitHub" link (its About
 *     popover), which points directly to the public, unmodified upstream
 *     source.
 *   - Provides a self-hosted downloadable copy of the exact corresponding
 *     source tree it was built from (lithobox-creator-source.zip),
 *     independent of the upstream GitHub repository staying reachable.
 *   - Runs in its own <iframe>, a separate browsing context with its own JS
 *     bundle/WASM/fonts/workers — it shares nothing with Giftora's own React
 *     application, dependency tree, or build output, so it cannot conflict
 *     with Photo Lamp Studio or any other Giftora module.
 *
 * Giftora-branded presentation: once the iframe has loaded, a Giftora-owned
 * stylesheet (/giftora-lithobox-theme.css, outside public/lithobox-creator/)
 * is injected into the iframe's own document. It only overrides CSS custom
 * properties and class rules the application's own stylesheet already
 * defines — it adds, removes, and renames nothing, and it never touches any
 * file under public/lithobox-creator/. See
 * GIFTORA_EXISTING_LITHOBOX_UI_UX_REDESIGN_PLAN.md and
 * GIFTORA_EXISTING_LITHOBOX_AGPL_COMPLIANCE_PLAN.md for the full rationale.
 *
 * See GIFTORA_LITHOBOX_INTEGRATION_IMPLEMENTATION_REPORT.md for the original
 * compliance documentation, file inventory, and architecture rationale.
 */
export default function LithoboxCreator() {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const iframeRef = useRef(null)

  const applyGiftoraTheme = () => {
    try {
      const iframeDoc = iframeRef.current?.contentDocument
      if (!iframeDoc || !iframeDoc.head) return
      if (iframeDoc.getElementById(THEME_STYLESHEET_ID)) return // avoid duplicate injection on repeated onLoad firing

      const link = iframeDoc.createElement('link')
      link.id = THEME_STYLESHEET_ID
      link.rel = 'stylesheet'
      link.href = THEME_STYLESHEET_HREF
      iframeDoc.head.appendChild(link)
    } catch {
      // Same-origin access failed (e.g. a future cross-domain deployment) —
      // skip the theme injection entirely. The original, unmodified Lithobox
      // application still loads and works normally without it.
    }
  }

  const handleLoad = () => {
    setLoaded(true)
    applyGiftoraTheme()
  }

  return (
    <div className="flex flex-col h-[85vh] min-h-[640px] overflow-hidden rounded-card border border-line shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-line bg-gradient-to-r from-surface via-alt to-surface px-5 py-3.5 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <Link
            to="/3d-customisation"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-alt px-3.5 py-1.5 text-[12.5px] font-semibold text-muted hover:text-accent hover:border-accent transition-colors"
          >
            &larr; 3D Studios Hub
          </Link>
          <span className="inline-flex items-center gap-2 rounded-full border-2 border-accent bg-accent/10 px-4 py-1.5 text-[13px] font-semibold text-accent font-display tracking-wide">
            3D Lithophane Lamp
          </span>
        </div>
        {/*
          Dated 2026-11-30: a small, single "Source & Licence" link is kept
          here — the only reachable path from inside the designer to the
          AGPL-3.0-or-later licence text, upstream attribution, modification
          notice, and corresponding-source archive (all on the dedicated
          /open-source/lithobox-creator page). An earlier phase removed this
          link entirely (see GIFTORA_LITHOBOX_PREVIEW_WORKSPACE_UI_UX_REPORT.md),
          which left that page unreachable from the app — restored here,
          deliberately minimal (one small link, no banner), per
          GIFTORA_LITHOBOX_SOURCE_ACCESSIBILITY_FIXES_REPORT.md.
        */}
        <Link
          to="/open-source/lithobox-creator"
          className="text-[11.5px] font-medium text-muted underline decoration-dotted underline-offset-2 hover:text-accent"
        >
          Source &amp; Licence
        </Link>
      </div>

      <div className="relative flex-1 min-h-0 bg-stage">
        {!loaded && !failed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-muted">
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden="true" />
            <span>Loading 3D Lithophane Lamp Creator&hellip;</span>
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted">
            <p>This tool couldn&apos;t load in this browser.</p>
            <p>It requires a browser with WebGL and WebAssembly support.</p>
            <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
              Retry
            </Button>
          </div>
        )}
        <iframe
          ref={iframeRef}
          title="3D Lithophane Lamp Creator"
          src="/lithobox-creator/index.html"
          className="absolute inset-0 h-full w-full border-0"
          style={{ visibility: loaded ? 'visible' : 'hidden' }}
          onLoad={handleLoad}
          onError={() => setFailed(true)}
          allow="clipboard-write"
        />
      </div>
    </div>
  )
}
