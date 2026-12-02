// A flat picture of the lamp in its own shape (no 3D needed), for the cart when the 3D view cannot be read:
// a round lamp with the photo wrapped round it, a polygon lamp with its sides, a framed picture for the flat one.
// The photo is shown as the lamp shows it: dark parts print thick, bright parts let the light through.
import { DEFAULT_TRANSFORM, renderTonePreview } from './engine/browserImage'

type Photo = Parameters<typeof renderTonePreview>[0]
type Transform = Parameters<typeof renderTonePreview>[1]
type Tone = Parameters<typeof renderTonePreview>[2]

export interface FlatLampInput {
  shapeId: string
  params: Record<string, unknown>
  photo: Photo
  transform: Transform
  tone: Tone
  /** The pictures of the other faces (index 0 = the 2nd), when each has its own. */
  extras?: (Photo | null)[]
}

const S = 640
const AMBER = '#c8801f'
const BASE = '#4b5563'

function picture(photo: Photo, transform: Transform, tone: Tone): HTMLCanvasElement {
  const c = document.createElement('canvas')
  renderTonePreview(photo, transform, tone, c, 600)
  return c
}

// the picture fills the face (centre crop), like the lamp's own picture area
function cover(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  if (!img.width || !img.height) return
  const r = Math.max(w / img.width, h / img.height)
  const sw = w / r
  const sh = h / r
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h)
}

// the warm light of a lit lamp over what was just drawn (kept inside the current clip)
function lit(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save()
  ctx.globalCompositeOperation = 'multiply'
  ctx.fillStyle = '#ffe2ad'
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

const num = (v: unknown, fallback: number) => (Number(v) > 0 ? Number(v) : fallback)

export function flatLampPreview(input: FlatLampInput): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#0d0d0d'
  ctx.fillRect(0, 0, S, S)

  const first = picture(input.photo, input.transform, input.tone)
  const own = { ...DEFAULT_TRANSFORM, cropAspect: input.transform.cropAspect }
  const pics = (count: number): HTMLCanvasElement[] =>
    Array.from({ length: count }, (_, i) => {
      const extra = i === 0 ? null : input.extras?.[i - 1]
      return extra ? picture(extra, own, input.tone) : first
    })

  if (input.shapeId === 'cylinder') drawCylinder(ctx, input, pics)
  else if (input.shapeId === 'polygon') drawPolygon(ctx, input, pics)
  else drawFramed(ctx, input, first)
  return canvas.toDataURL('image/png')
}

function drawCylinder(ctx: CanvasRenderingContext2D, input: FlatLampInput, pics: (n: number) => HTMLCanvasElement[]) {
  const d = num(input.params.diameterMm, 100)
  const hgt = num(input.params.heightMm, 130)
  const count = Math.max(1, Math.min(4, Math.round(num(input.params.pictureCount, 1))))
  const scale = Math.min(430 / d, 400 / hgt)
  const bw = d * scale
  const bh = hgt * scale
  const ry = Math.max(10, bw * 0.1)
  const x = (S - bw) / 2
  const top = (S - bh - ry * 2) / 2 + ry
  const bottom = top + bh
  const cx = S / 2
  // the base under the lamp
  ctx.beginPath()
  ctx.ellipse(cx, bottom + ry * 0.35, bw / 2 + 12, ry + 6, 0, 0, Math.PI * 2)
  ctx.fillStyle = BASE
  ctx.fill()
  // the wall with the photo wrapped round it
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(x, top)
  ctx.lineTo(x, bottom)
  ctx.ellipse(cx, bottom, bw / 2, ry, 0, Math.PI, 0, true)
  ctx.lineTo(x + bw, top)
  ctx.ellipse(cx, top, bw / 2, ry, 0, 0, Math.PI, false)
  ctx.closePath()
  ctx.clip()
  const strips = pics(count)
  const sw = bw / count
  strips.forEach((img, i) => cover(ctx, img, x + i * sw, top - ry, sw, bh + ry * 2))
  lit(ctx, x, top - ry, bw, bh + ry * 2)
  // the curve: darker towards the edges
  const g = ctx.createLinearGradient(x, 0, x + bw, 0)
  g.addColorStop(0, 'rgba(0,0,0,0.6)')
  g.addColorStop(0.25, 'rgba(0,0,0,0.05)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.08)')
  g.addColorStop(0.75, 'rgba(0,0,0,0.05)')
  g.addColorStop(1, 'rgba(0,0,0,0.6)')
  ctx.fillStyle = g
  ctx.fillRect(x, top - ry, bw, bh + ry * 2)
  ctx.restore()
  // the lid ring on top
  ctx.beginPath()
  ctx.ellipse(cx, top, bw / 2 + 6, ry + 3, 0, 0, Math.PI * 2)
  ctx.fillStyle = AMBER
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(cx, top, bw / 2 - 10, Math.max(4, ry - 5), 0, 0, Math.PI * 2)
  ctx.fillStyle = '#2a1a06'
  ctx.fill()
}

function drawPolygon(ctx: CanvasRenderingContext2D, input: FlatLampInput, pics: (n: number) => HTMLCanvasElement[]) {
  const n = Math.max(3, Math.min(12, Math.round(num(input.params.sides, 6))))
  const pw = num(input.params.widthMm, 80)
  const ph = num(input.params.heightMm, 100)
  const all = pics(n)
  // the faces turned towards us: side 1 in the middle, its neighbours on either side
  const faces = Array.from({ length: n }, (_, i) => {
    let a = (i * 360) / n
    if (a > 180) a -= 360
    return { i, a, c: Math.cos((a * Math.PI) / 180) }
  })
    .filter((f) => f.c > 0.15)
    .sort((p, q) => p.a - q.a)
  const gap = 6
  const natural = faces.reduce((t, f) => t + pw * f.c, 0)
  const scale = Math.min((470 - gap * (faces.length - 1)) / natural, 380 / ph)
  const total = natural * scale + gap * (faces.length - 1)
  const h = ph * scale
  const left = (S - total) / 2
  const top = (S - h) / 2
  // base, then the faces side by side
  ctx.fillStyle = BASE
  ctx.fillRect(left - 10, top + h, total + 20, 22)
  let x = left
  const edges: number[] = [left - 5]
  for (const f of faces) {
    const w = pw * scale * f.c
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, top, w, h)
    ctx.clip()
    cover(ctx, all[f.i], x, top, w, h)
    lit(ctx, x, top, w, h)
    ctx.fillStyle = 'rgba(0,0,0,' + (1 - f.c) * 0.7 + ')'
    ctx.fillRect(x, top, w, h)
    ctx.restore()
    edges.push(x + w + gap / 2 - 3)
    x += w + gap
  }
  edges[edges.length - 1] = left + total - 2
  // the posts between the faces, then the rim on top
  ctx.fillStyle = '#374151'
  for (const px of edges) ctx.fillRect(px, top - 6, 7, h + 6)
  ctx.fillStyle = AMBER
  ctx.fillRect(left - 10, top - 18, total + 20, 16)
}

function drawFramed(ctx: CanvasRenderingContext2D, input: FlatLampInput, first: HTMLCanvasElement) {
  const w = num(input.params.widthMm, 150)
  const h = num(input.params.heightMm, 150)
  const scale = Math.min(440 / w, 400 / h)
  const fw = w * scale
  const fh = h * scale
  const x = (S - fw) / 2
  const y = (S - fh - 24) / 2
  const rim = 14
  ctx.fillStyle = AMBER
  ctx.fillRect(x - rim, y - rim, fw + rim * 2, fh + rim * 2)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, fw, fh)
  ctx.clip()
  cover(ctx, first, x, y, fw, fh)
  lit(ctx, x, y, fw, fh)
  ctx.restore()
  ctx.fillStyle = BASE
  ctx.fillRect(x - rim - 10, y + fh + rim, fw + rim * 2 + 20, 18)
}
