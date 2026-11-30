// Turns a customer-facing title into a safe file name (letters, digits, dot, dash, underscore).
export function safeFilename(base: string, ext: string): string {
  const cleanExt = String(ext ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  const stem =
    String(base ?? '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 60)
      .replace(/^[-.]+|[-.]+$/g, '') || 'lithophane-lamp'
  return cleanExt ? `${stem}.${cleanExt}` : stem
}

// Browser download of bytes already in memory. Nothing is uploaded anywhere.
export function downloadBytes(bytes: Uint8Array, filename: string, mime: string): void {
  const blob = new Blob([bytes as BlobPart], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    // Revoke on a later tick so the browser has started the download first.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
