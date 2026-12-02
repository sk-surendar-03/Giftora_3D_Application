// The picture an item shows in the cart. Each studio takes it from its 3D view, but a phone that is short of memory (or has
// dropped the 3D view) hands back a BLANK picture without any error, and that blank picture is what the cart then showed.
// This checks the picture and, when it is blank or missing, uses a flat picture drawn from the design instead.

/** True when the image is empty: fully transparent, or one single colour all over (a white or black square). */
export async function isBlankImage(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return true
  try {
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    const size = 32
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return false
    ctx.drawImage(img, 0, 0, size, size)
    const px = ctx.getImageData(0, 0, size, size).data
    let maxAlpha = 0
    const lo = [255, 255, 255]
    const hi = [0, 0, 0]
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] > maxAlpha) maxAlpha = px[i + 3]
      for (let c = 0; c < 3; c++) {
        if (px[i + c] < lo[c]) lo[c] = px[i + c]
        if (px[i + c] > hi[c]) hi[c] = px[i + c]
      }
    }
    if (maxAlpha < 12) return true
    return hi.every((h, c) => h - lo[c] < 8) // no difference anywhere: a plain square
  } catch {
    return false // cannot tell: keep the picture
  }
}

/**
 * The 3D view's picture when it is a real picture, otherwise `fallback()`.
 * `capture` and `fallback` return a PNG data URL (or null); both may be async.
 */
export async function previewOrFallback(capture, fallback) {
  let shot = null
  try {
    shot = await capture()
  } catch {
    shot = null
  }
  if (shot && !(await isBlankImage(shot))) return shot
  try {
    const flat = await fallback()
    if (flat) return flat
  } catch {
    /* nothing to fall back on */
  }
  return shot || null
}
