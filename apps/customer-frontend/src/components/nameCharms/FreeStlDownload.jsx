import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth.js'
import { saveCharmDraft, CHARM_PAGE_PATH } from '../../features/nameCharms/charmDraft.js'
import Button from '../ui/Button'
import ExportButtons from '../customiser/ExportButtons'

/**
 * Free STL download for the customiser. Signed-in customers get the file;
 * guests are sent to sign in first (their design is kept as a draft), so we
 * know who downloads and can offer to print it for them.
 */
function charmFilenameBase(params) {
  const slug = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const parts = ['charm', slug(params?.templateId), slug(params?.text)].filter(Boolean)
  return parts.join('-').slice(0, 60)
}

export default function FreeStlDownload({ design, quantity, engineClient, engineParams, fontDefinition, subtitleFontDefinition, canExport, allowDisconnected, colorHex, textColorHex, accentColorHex }) {
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()

  function handleSignIn() {
    saveCharmDraft({ ...design, quantity })
    navigate('/login', { state: { from: CHARM_PAGE_PATH } })
  }

  return (
    <section className="rounded-card border border-line bg-surface p-5" aria-label="Free STL download">
      <h2 className="font-sans text-[12px] font-bold uppercase tracking-[0.14em] text-accent">Free STL download</h2>
      <p className="mt-2 text-[12.5px] text-muted">
        Print it yourself on your own 3D printer. Free with an account, for personal use only. STL is the whole charm as one file; 3MF keeps every colour as its own part, ready for a multi-colour printer. Prefer us to print it? Use Add Custom Design to Cart.
      </p>
      <div className="mt-3">
        {isAuthenticated ? (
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
        ) : (
          <Button variant="secondary" onClick={handleSignIn}>Sign in to download STL</Button>
        )}
      </div>
    </section>
  )
}
