// A flat picture of a QR stand (no 3D needed): its QR code and caption on the stand's colours, for the cart when the 3D
// view cannot be read (see utils/cartPreview.js).
import type { StandDesign } from './types/studio'
import { buildQRPayload, generateQRMatrix } from './core/qrGenerator'

const shade = (hex: string, fallback: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback)

export function flatQrStandPreview(design: StandDesign): string | null {
  const qr = design.qrCodes?.find((q) => q.visible !== false) ?? design.qrCodes?.[0]
  if (!qr) return null
  const matrix = generateQRMatrix(buildQRPayload(qr.type, qr.fields), qr.errorCorrection)
  const S = 640
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#0d0d0d'
  ctx.fillRect(0, 0, S, S)
  // the stand
  const cw = 440
  const ch = 560
  const cx = (S - cw) / 2
  const cy = (S - ch) / 2
  ctx.beginPath()
  ctx.roundRect(cx, cy, cw, ch, 28)
  ctx.fillStyle = shade(design.colors?.standColor, '#e5e7eb')
  ctx.fill()
  // the QR code on its own quiet square
  const quiet = 3
  const cells = matrix.size + quiet * 2
  const qrSize = 320
  const cell = qrSize / cells
  const qx = (S - qrSize) / 2
  const qy = cy + 40
  ctx.fillStyle = shade(qr.bgColor, '#ffffff')
  ctx.fillRect(qx, qy, qrSize, qrSize)
  ctx.fillStyle = shade(qr.fgColor, '#000000')
  matrix.modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) ctx.fillRect(qx + (x + quiet) * cell, qy + (y + quiet) * cell, Math.ceil(cell), Math.ceil(cell))
    })
  )
  // the caption under it
  const text = design.texts?.find((t) => t.visible !== false && t.content)?.content
  if (text) {
    ctx.fillStyle = shade(design.colors?.textColor, '#111827')
    ctx.font = '700 30px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, S / 2, qy + qrSize + 70, cw - 40)
  }
  return canvas.toDataURL('image/png')
}
