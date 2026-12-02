// A flat picture of a nameplate (no 3D needed): the plate in its colours with its text lines, for the cart when the 3D
// view cannot be read (see utils/cartPreview.js).
import type { NameplateDesign } from './core/types'
import { getFontById } from './core/fonts'

const shade = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#1f2937')

export function flatNameplatePreview(design: NameplateDesign): string | null {
  const w = Math.max(40, design.widthMm || 180)
  const h = Math.max(20, design.heightMm || 50)
  const canvas = document.createElement('canvas')
  const W = 640
  const H = 640 // square like the cart's picture box, the plate fitted inside
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#0d0d0d'
  ctx.fillRect(0, 0, W, H)
  const pad = 32
  const pw = W - pad * 2
  const ph = Math.min(H - pad * 2, Math.round((pw * h) / w))
  const px = pad
  const py = Math.round((H - ph) / 2)
  const r = Math.min(ph / 2, Math.round(((design.cornerRadiusMm ?? 6) / w) * pw))
  const plate = (inset: number) => {
    ctx.beginPath()
    ctx.roundRect(px + inset, py + inset, pw - inset * 2, ph - inset * 2, Math.max(0, r - inset))
  }
  plate(0)
  ctx.fillStyle = shade(design.borderColor || design.baseColor)
  ctx.fill()
  const edge = design.borderEnabled === false ? 0 : Math.max(5, Math.round(ph * 0.05))
  plate(edge)
  ctx.fillStyle = shade(design.baseColor)
  ctx.fill()
  const lines = (design.lines || []).filter((l) => l.text && l.text.trim())
  const mmToPx = pw / w
  const total = lines.reduce((n, l) => n + Math.max(14, l.fontSize * mmToPx * 1.35) * 1.25, 0) || 1
  let y = py + (ph - Math.min(total, ph - edge * 2)) / 2
  for (const line of lines) {
    const size = Math.min(ph * 0.5, Math.max(14, line.fontSize * mmToPx * 1.35))
    const font = getFontById(line.fontId)
    ctx.font = `${line.italic ? 'italic ' : ''}${line.bold ? '700' : '600'} ${size}px "${font?.family ?? 'sans-serif'}", sans-serif`
    ctx.fillStyle = shade(line.color || '#d4af37')
    ctx.textBaseline = 'top'
    ctx.textAlign = line.align === 'left' ? 'left' : line.align === 'right' ? 'right' : 'center'
    const text = line.textTransform === 'uppercase' ? line.text.toUpperCase() : line.textTransform === 'lowercase' ? line.text.toLowerCase() : line.text
    const x = line.align === 'left' ? px + edge + 24 : line.align === 'right' ? px + pw - edge - 24 : px + pw / 2
    ctx.fillText(text, x, y, pw - edge * 2 - 48)
    y += size * 1.25
  }
  return canvas.toDataURL('image/png')
}
