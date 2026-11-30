import React from 'react'
import { Link } from 'react-router-dom'

/**
 * Giftora-owned open-source/licence information page for the embedded
 * Lithobox Creator (/customise/lithobox-creator). Moved here, out of the
 * designer screen itself, as part of the Phase 2 customer-facing cleanup
 * (see GIFTORA_LITHOBOX_PHASE2_PERMANENT_UI_CLEANUP_REPORT.md): the designer
 * no longer shows these links directly, but the AGPL-3.0-or-later
 * obligations they satisfy still apply and are fully preserved here.
 */
export default function LithoboxOpenSource() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-12">
      <Link
        to="/customise/lithobox-creator"
        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-alt px-3.5 py-1.5 text-[12.5px] font-semibold text-muted hover:text-accent hover:border-accent transition-colors"
      >
        &larr; Back to the Lithophane Lamp Creator
      </Link>

      <h1 className="font-display mt-6 text-2xl font-semibold text-ink">
        Open-source information — 3D Lithophane Lamp Creator
      </h1>

      <p className="mt-4 text-sm leading-relaxed text-muted">
        The 3D Lithophane Lamp Creator embedded in Giftora's customisation section is built on{' '}
        <a
          href="https://github.com/Joly0/lithobox-creator"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-accent"
        >
          Lithobox Creator
        </a>
        , an open-source project. It is licensed under the{' '}
        <a
          href="/lithobox-creator/LICENSE"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-accent"
        >
          GNU Affero General Public License v3.0-or-later
        </a>
        . Giftora has made a small number of customer-facing presentation changes (documented below and in the
        corresponding-source archive); the geometry engine, image processing, 3D viewport, and STL/3MF export are
        unmodified from upstream.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-1">
        <a
          href="/lithobox-creator/LICENSE"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink hover:border-accent hover:text-accent transition-colors"
        >
          Read the AGPL-3.0-or-later licence text
        </a>
        <a
          href="https://github.com/Joly0/lithobox-creator"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink hover:border-accent hover:text-accent transition-colors"
        >
          View the original upstream source (GitHub)
        </a>
        <a
          href="/lithobox-creator/lithobox-creator-source.zip"
          className="rounded-lg border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink hover:border-accent hover:text-accent transition-colors"
        >
          Download the corresponding source for this exact version
        </a>
        <a
          href="/lithobox-creator/MODIFICATIONS.txt"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink hover:border-accent hover:text-accent transition-colors"
        >
          Read the list of modifications made by Giftora
        </a>
      </div>

      <p className="mt-8 text-xs text-muted">
        Giftora is not affiliated with the Lithobox Creator project or its author. This page exists to satisfy the
        AGPL-3.0-or-later's source-availability requirements for this embedded feature.
      </p>
    </div>
  )
}
