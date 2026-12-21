import ExportButtons from '../customiser/ExportButtons'

/**
 * Free STL / 3MF download for the charm customiser. No account is needed.
 */
function charmFilenameBase(params) {
  const slug = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const parts = ['charm', slug(params?.templateId), slug(params?.text)].filter(Boolean)
  return parts.join('-').slice(0, 60)
}

export default function FreeStlDownload({ engineClient, engineParams, fontDefinition, subtitleFontDefinition, canExport, allowDisconnected, colorHex, textColorHex, accentColorHex }) {
  return (
    <section className="rounded-card border border-line bg-surface p-5" aria-label="Free download">
      <h2 className="font-sans text-[12px] font-bold uppercase tracking-[0.14em] text-accent">Free download</h2>
      <p className="mt-2 text-[12.5px] text-muted">
        Print it yourself on your own 3D printer, free and with no sign-in, for personal use only. STL is the whole charm as one file; 3MF keeps every colour as its own part, ready for a multi-colour printer. Prefer us to print it? Use Add Custom Design to Cart.
      </p>
      <div className="mt-3">
        <ExportButtons
          client={engineClient}
          params={engineParams}
          fontDefinition={fontDefinition}
          subtitleFontDefinition={subtitleFontDefinition}
          canExport={canExport}
          allowDisconnected={allowDisconnected}
          colorHex={colorHex}
          textColorHex={textColorHex}
          accentColorHex={accentColorHex}
          filenameBase={charmFilenameBase(engineParams)}
          formats={['stl', '3mf']}
        />
      </div>
    </section>
  )
}
