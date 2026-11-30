import type { LampPart, LampPartName, LampResult } from '../../types'
import { checkParts } from './validate'
import { zipFiles, type ZipEntry } from './zip'

const NS_CORE = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'
const NS_PRODUCTION = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06'
const REL_MODEL = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel'
const NS_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const NS_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types'
const CT_RELS = 'application/vnd.openxmlformats-package.relationships+xml'
const CT_MODEL = 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml'
const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>\n'
const CHUNK = 20000
const DEFAULT_COLOUR = '#C8C8C8FF'

export interface ThreeMfOptions {
  title?: string
  designer?: string
  // Written as Metadata/project_settings.config ONLY when supplied (the user's own slicer profile).
  projectSettingsJson?: string
  // Rotation about the X axis, in degrees, that puts each part into its print orientation. Default 0.
  partRotationXDeg?: Partial<Record<LampPartName, number>>
  // Gap between parts on the plate (plain layout). Default 10 mm.
  gapMm?: number
  // Square bed edge used to centre the arrangement. Default 256 mm.
  bedSizeMm?: number
  // 'plain' = standard 3MF core package (default). 'bambu' = opt-in slicer-style package; NOT verified in a slicer.
  layout?: 'plain' | 'bambu'
  // Extra per-object slicer settings (key/value) written to the slicer config in 'bambu' layout only.
  objectSettings?: Record<string, string>
  creationDate?: string // YYYY-MM-DD; default today
}

export interface PartPlacement {
  index: number
  name: string
  rotationXDeg: number
  size: { x: number; y: number; z: number }
  translation: { x: number; y: number; z: number }
  // 12 numbers in 3MF order: 3x3 rotation rows then translation (row-vector convention).
  matrix: number[]
  plate: number
}

export interface LayoutPlan {
  placements: PartPlacement[]
  warnings: string[]
  bedSizeMm: number
  layout: 'plain' | 'bambu'
}

const encoder = new TextEncoder()

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Strip characters that are illegal in XML 1.0.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
}

function fmt(n: number): string {
  const rounded = Math.round(n * 100000) / 100000
  return rounded === 0 ? '0' : String(rounded)
}

function colourOf(hint: string): string {
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(hint ?? '')
  if (!match) return DEFAULT_COLOUR
  return `#${match[1].toUpperCase()}${(match[2] ?? 'FF').toUpperCase()}`
}

function uniqueNames(parts: readonly LampPart[]): string[] {
  const seen = new Map<string, number>()
  return parts.map((part) => {
    const base = part.name || 'part'
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : `${base} ${n}`
  })
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0
  for (const c of chunks) total += c.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

function rotationOf(deg: number): { c: number; s: number } {
  const norm = ((deg % 360) + 360) % 360
  if (norm === 0) return { c: 1, s: 0 }
  if (norm === 90) return { c: 0, s: 1 }
  if (norm === 180) return { c: -1, s: 0 }
  if (norm === 270) return { c: 0, s: -1 }
  const rad = (deg * Math.PI) / 180
  return { c: Math.cos(rad), s: Math.sin(rad) }
}

// Where each part goes on the plate, in print orientation, resting on z = 0 and centred on the bed.
export function planLayout(parts: readonly LampPart[], opts: ThreeMfOptions = {}): LayoutPlan {
  const layout = opts.layout ?? 'plain'
  const bed = opts.bedSizeMm ?? 256
  const gap = opts.gapMm ?? 10
  const names = uniqueNames(parts)
  const warnings: string[] = []

  const measured = parts.map((part, index) => {
    const deg = opts.partRotationXDeg?.[part.name] ?? 0
    const { c, s } = rotationOf(deg)
    const pos = part.positions
    let minX = Infinity
    let minY = Infinity
    let minZ = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let maxZ = -Infinity
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]
      const y = pos[i + 1] * c - pos[i + 2] * s
      const z = pos[i + 1] * s + pos[i + 2] * c
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (z < minZ) minZ = z
      if (z > maxZ) maxZ = z
    }
    return { index, deg, c, s, minX, minY, minZ, sx: maxX - minX, sy: maxY - minY, sz: maxZ - minZ }
  })

  const placements: PartPlacement[] = []
  if (layout === 'bambu') {
    // One plate per object, plates on a grid with columns = ceil(sqrt(count)), 1.2 x bed apart.
    const cols = Math.ceil(Math.sqrt(parts.length))
    measured.forEach((m, i) => {
      const col = i % cols
      const row = Math.floor(i / cols)
      const originX = col * 1.2 * bed
      const originY = -row * 1.2 * bed
      const px = originX + bed / 2 - m.sx / 2
      const py = originY + bed / 2 - m.sy / 2
      if (m.sx > bed || m.sy > bed) {
        warnings.push(`The "${names[i]}" part is larger than a ${bed} mm bed.`)
      }
      placements.push(makePlacement(m, names[i], px - m.minX, py - m.minY, -m.minZ, i + 1))
    })
  } else {
    let totalWidth = gap * Math.max(0, measured.length - 1)
    for (const m of measured) totalWidth += m.sx
    let cursor = bed / 2 - totalWidth / 2
    measured.forEach((m, i) => {
      const py = bed / 2 - m.sy / 2
      placements.push(makePlacement(m, names[i], cursor - m.minX, py - m.minY, -m.minZ, 1))
      cursor += m.sx + gap
      if (m.sy > bed) warnings.push(`The "${names[i]}" part is deeper than a ${bed} mm bed.`)
    })
    if (totalWidth > bed) {
      warnings.push(`The parts together are ${fmt(totalWidth)} mm wide, more than a ${bed} mm bed. Arrange them on separate plates in the slicer.`)
    }
  }
  return { placements, warnings, bedSizeMm: bed, layout }
}

function makePlacement(
  m: { index: number; deg: number; c: number; s: number; sx: number; sy: number; sz: number },
  name: string,
  tx: number,
  ty: number,
  tz: number,
  plate: number,
): PartPlacement {
  return {
    index: m.index,
    name,
    rotationXDeg: m.deg,
    size: { x: m.sx, y: m.sy, z: m.sz },
    translation: { x: tx, y: ty, z: tz },
    // Row-vector convention: p' = p * M + t, with M = [[1,0,0],[0,c,s],[0,-s,c]].
    matrix: [1, 0, 0, 0, m.c, m.s, 0, -m.s, m.c, tx, ty, tz],
    plate,
  }
}

function matrixAttr(matrix: number[]): string {
  return matrix.map(fmt).join(' ')
}

// <mesh> element for one part, written in chunks so no giant string is ever held.
function meshBytes(part: LampPart): Uint8Array {
  const chunks: Uint8Array[] = [encoder.encode('<mesh><vertices>')]
  const pos = part.positions
  const vcount = pos.length / 3
  for (let start = 0; start < vcount; start += CHUNK) {
    const end = Math.min(vcount, start + CHUNK)
    const lines: string[] = []
    for (let v = start; v < end; v++) {
      lines.push(`<vertex x="${fmt(pos[v * 3])}" y="${fmt(pos[v * 3 + 1])}" z="${fmt(pos[v * 3 + 2])}"/>`)
    }
    chunks.push(encoder.encode(lines.join('')))
  }
  chunks.push(encoder.encode('</vertices><triangles>'))
  const idx = part.indices
  const tcount = idx.length / 3
  for (let start = 0; start < tcount; start += CHUNK) {
    const end = Math.min(tcount, start + CHUNK)
    const lines: string[] = []
    for (let t = start; t < end; t++) {
      lines.push(`<triangle v1="${idx[t * 3]}" v2="${idx[t * 3 + 1]}" v3="${idx[t * 3 + 2]}"/>`)
    }
    chunks.push(encoder.encode(lines.join('')))
  }
  chunks.push(encoder.encode('</triangles></mesh>'))
  return concatBytes(chunks)
}

function uuid(n: number): string {
  return `${n.toString(16).padStart(8, '0')}-61cb-4c03-9d28-80fed5dfa1dc`
}

function contentTypesXml(extraOverrides: Array<{ part: string; type: string }>): string {
  const overrides = extraOverrides
    .map((o) => `<Override PartName="${esc(o.part)}" ContentType="${esc(o.type)}"/>`)
    .join('')
  return `${XML_DECL}<Types xmlns="${NS_TYPES}"><Default Extension="rels" ContentType="${CT_RELS}"/><Default Extension="model" ContentType="${CT_MODEL}"/>${overrides}</Types>`
}

function rootRelsXml(): string {
  return `${XML_DECL}<Relationships xmlns="${NS_RELS}"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="${REL_MODEL}"/></Relationships>`
}

function metadataXml(opts: ThreeMfOptions): string {
  const date = opts.creationDate ?? new Date().toISOString().slice(0, 10)
  return (
    `<metadata name="Title">${esc(opts.title ?? 'Lithophane lamp')}</metadata>` +
    `<metadata name="Designer">${esc(opts.designer ?? 'Giftora Lithophane Lamp Creator')}</metadata>` +
    `<metadata name="Application">Giftora Lithophane Lamp Creator</metadata>` +
    `<metadata name="CreationDate">${esc(date)}</metadata>`
  )
}

function buildPlain(parts: readonly LampPart[], plan: LayoutPlan, opts: ThreeMfOptions): ZipEntry[] {
  const names = plan.placements.map((p) => p.name)
  const chunks: Uint8Array[] = []
  chunks.push(
    encoder.encode(
      `${XML_DECL}<model unit="millimeter" xml:lang="en-US" xmlns="${NS_CORE}">${metadataXml(opts)}<resources>`,
    ),
  )
  // Colours per part, taken from the part's colour hint.
  const bases = parts.map((p, i) => `<base name="${esc(names[i])}" displaycolor="${colourOf(p.colorHint)}"/>`).join('')
  chunks.push(encoder.encode(`<basematerials id="1">${bases}</basematerials>`))
  parts.forEach((part, i) => {
    chunks.push(encoder.encode(`<object id="${i + 2}" type="model" pid="1" pindex="${i}" name="${esc(names[i])}">`))
    chunks.push(meshBytes(part))
    chunks.push(encoder.encode('</object>'))
  })
  const items = plan.placements
    .map((p) => `<item objectid="${p.index + 2}" transform="${matrixAttr(p.matrix)}" printable="1"/>`)
    .join('')
  chunks.push(encoder.encode(`</resources><build>${items}</build></model>`))

  const overrides: Array<{ part: string; type: string }> = []
  const entries: ZipEntry[] = []
  if (opts.projectSettingsJson) {
    overrides.push({ part: '/Metadata/project_settings.config', type: 'application/json' })
  }
  entries.push({ path: '[Content_Types].xml', data: contentTypesXml(overrides) })
  entries.push({ path: '_rels/.rels', data: rootRelsXml() })
  entries.push({ path: '3D/3dmodel.model', data: concatBytes(chunks) })
  if (opts.projectSettingsJson) {
    entries.push({ path: 'Metadata/project_settings.config', data: opts.projectSettingsJson })
  }
  return entries
}

function buildBambu(parts: readonly LampPart[], plan: LayoutPlan, opts: ThreeMfOptions): ZipEntry[] {
  const names = plan.placements.map((p) => p.name)
  const entries: ZipEntry[] = []
  const overrides: Array<{ part: string; type: string }> = [
    { part: '/Metadata/model_settings.config', type: 'text/xml' },
  ]
  if (opts.projectSettingsJson) {
    overrides.push({ part: '/Metadata/project_settings.config', type: 'application/json' })
  }

  // Each part's mesh lives in its own model file; the root object references it as a component.
  const objectFiles: ZipEntry[] = []
  const rels: string[] = []
  parts.forEach((part, i) => {
    const file = `3D/Objects/object_${i + 1}.model`
    const head = encoder.encode(
      `${XML_DECL}<model unit="millimeter" xml:lang="en-US" xmlns="${NS_CORE}" xmlns:p="${NS_PRODUCTION}" requiredextensions="p"><resources><object id="1" p:UUID="${uuid(i + 1)}" type="model">`,
    )
    const tail = encoder.encode('</object></resources><build/></model>')
    objectFiles.push({ path: file, data: concatBytes([head, meshBytes(part), tail]) })
    rels.push(`<Relationship Target="/${file}" Id="rel-${i + 1}" Type="${REL_MODEL}"/>`)
  })

  const rootObjects = plan.placements
    .map(
      (p, i) =>
        `<object id="${i + 1}" p:UUID="${uuid(100 + i)}" type="model"><components><component p:path="/3D/Objects/object_${i + 1}.model" objectid="1" p:UUID="${uuid(200 + i)}"/></components></object>`,
    )
    .join('')
  const items = plan.placements
    .map(
      (p, i) =>
        `<item objectid="${i + 1}" p:UUID="${uuid(300 + i)}" transform="${matrixAttr(p.matrix)}" printable="1"/>`,
    )
    .join('')
  const rootModel =
    `${XML_DECL}<model unit="millimeter" xml:lang="en-US" xmlns="${NS_CORE}" xmlns:p="${NS_PRODUCTION}" requiredextensions="p">` +
    `${metadataXml(opts)}<resources>${rootObjects}</resources><build p:UUID="${uuid(1000)}">${items}</build></model>`

  const settingLines = Object.entries(opts.objectSettings ?? {})
    .map(([k, v]) => `<metadata key="${esc(k)}" value="${esc(v)}"/>`)
    .join('')
  const objectBlocks = plan.placements
    .map(
      (p, i) =>
        `<object id="${i + 1}"><metadata key="name" value="${esc(names[i])}"/><metadata key="extruder" value="1"/>${settingLines}` +
        `<part id="1" subtype="normal_part"><metadata key="name" value="${esc(names[i])}"/>` +
        `<metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/><metadata key="extruder" value="1"/></part></object>`,
    )
    .join('')
  const plateBlocks = plan.placements
    .map(
      (p, i) =>
        `<plate><metadata key="plater_id" value="${i + 1}"/><metadata key="plater_name" value="${esc(names[i])}"/>` +
        `<model_instance><metadata key="object_id" value="${i + 1}"/><metadata key="instance_id" value="0"/></model_instance></plate>`,
    )
    .join('')
  const modelSettings = `${XML_DECL}<config>${objectBlocks}${plateBlocks}</config>`

  entries.push({ path: '[Content_Types].xml', data: contentTypesXml(overrides) })
  entries.push({ path: '_rels/.rels', data: rootRelsXml() })
  entries.push({ path: '3D/3dmodel.model', data: rootModel })
  entries.push({
    path: '3D/_rels/3dmodel.model.rels',
    data: `${XML_DECL}<Relationships xmlns="${NS_RELS}">${rels.join('')}</Relationships>`,
  })
  entries.push(...objectFiles)
  entries.push({ path: 'Metadata/model_settings.config', data: modelSettings })
  if (opts.projectSettingsJson) {
    entries.push({ path: 'Metadata/project_settings.config', data: opts.projectSettingsJson })
  }
  return entries
}

// A valid 3MF package (units millimetres) with one object per part, placed side by side on the plate.
export async function buildThreeMf(result: LampResult, opts: ThreeMfOptions = {}): Promise<Uint8Array> {
  const parts = result.parts
  checkParts(parts)
  const plan = planLayout(parts, opts)
  const entries = plan.layout === 'bambu' ? buildBambu(parts, plan, opts) : buildPlain(parts, plan, opts)
  return zipFiles(entries, { level: 4 })
}
