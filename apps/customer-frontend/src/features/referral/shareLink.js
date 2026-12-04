// The link a customer shares always carries the brand's own domain, whichever address the page is being viewed on.
const SITE_URL = (import.meta.env.VITE_SITE_URL || 'https://www.jasvel3dmakers.co.in').replace(/\/+$/, '')

export function buildReferralLink(code) {
  return `${SITE_URL}/?ref=${encodeURIComponent(code)}`
}

export function buildShareMessage(code, friendCredits) {
  const bonus = friendCredits > 0 ? ` We both get ${friendCredits} reward credits.` : ''
  return `Personalised 3D printed gifts from JAS 3D Printing: names, nameplates, photo lamps and more.${bonus} Use my link: ${buildReferralLink(code)}`
}

export function whatsappShareUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}
