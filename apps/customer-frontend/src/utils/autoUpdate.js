// An open tab keeps running the version it loaded, so a phone that left the shop open shows the old site after a
// deploy. This asks the server which version is current whenever the tab comes back (and every few minutes)
// and reloads when it is a different one. Drafts are saved as you type, so nothing is lost.
const CHECK_EVERY_MS = 5 * 60 * 1000

const mainScript = (html) => (html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/) || [])[0] || null

export function startAutoUpdate() {
  if (typeof window === 'undefined' || import.meta.env.DEV) return
  const current = (document.querySelector('script[src*="/assets/index-"]')?.getAttribute('src') || '').match(/\/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0]
  if (!current) return
  let busy = false
  const check = async () => {
    if (busy || document.visibilityState !== 'visible') return
    busy = true
    try {
      const res = await fetch(`/?v=${Date.now()}`, { cache: 'no-store' })
      const latest = mainScript(await res.text())
      if (latest && latest !== current) window.location.reload()
    } catch {
      /* offline: try again later */
    } finally {
      busy = false
    }
  }
  document.addEventListener('visibilitychange', check)
  window.addEventListener('focus', check)
  window.addEventListener('pageshow', (e) => { if (e.persisted) check() })
  setInterval(check, CHECK_EVERY_MS)
  check()
}
