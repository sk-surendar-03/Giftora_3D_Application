// Independent helpers for the export tests. Nothing here imports the code under test:
// the readers below parse the written bytes from scratch so a writer bug cannot hide behind a shared helper.
import { inflateRawSync } from 'node:zlib'
import * as THREE from 'three'
import type { LampPart, LampPartName } from '../types'

export function makeBox(w: number, d: number, h: number, name: LampPartName = 'lithophane', colorHint = '#E8E0D0'): LampPart {
  // Corners 0..7, counter-clockwise outward.
  const x = w / 2
  const y = d / 2
  const positions = new Float32Array([
    -x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0, -x, -y, h, x, -y, h, x, y, h, -x, y, h,
  ])
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2, // bottom (normal -z)
    4, 5, 6, 4, 6, 7, // top (+z)
    0, 1, 5, 0, 5, 4, // -y
    1, 2, 6, 1, 6, 5, // +x
    2, 3, 7, 2, 7, 6, // +y
    3, 0, 4, 3, 4, 7, // -x
  ])
  return { name, positions, indices, colorHint }
}

// Closed cylinder (z from 0 to h) built by hand with shared vertices and cap centres.
export function makeCylinder(r: number, h: number, seg: number, name: LampPartName = 'base', colorHint = '#303030'): LampPart {
  return makeCylinderGrid(r, h, seg, 1, name, colorHint)
}

// Closed cylinder with `rings` stacked bands: 2*seg*rings + 2*seg triangles.
export function makeCylinderGrid(
  r: number,
  h: number,
  seg: number,
  rings: number,
  name: LampPartName = 'base',
  colorHint = '#303030',
): LampPart {
  const vcount = seg * (rings + 1) + 2
  const positions = new Float32Array(vcount * 3)
  let v = 0
  for (let ring = 0; ring <= rings; ring++) {
    const z = (h * ring) / rings
    for (let s = 0; s < seg; s++) {
      const a = (2 * Math.PI * s) / seg
      positions[v++] = r * Math.cos(a)
      positions[v++] = r * Math.sin(a)
      positions[v++] = z
    }
  }
  const bottomCentre = seg * (rings + 1)
  const topCentre = bottomCentre + 1
  positions[bottomCentre * 3 + 2] = 0
  positions[topCentre * 3 + 2] = h

  const tris: number[] = []
  for (let ring = 0; ring < rings; ring++) {
    for (let s = 0; s < seg; s++) {
      const s2 = (s + 1) % seg
      const a = ring * seg + s
      const b = ring * seg + s2
      const c = (ring + 1) * seg + s2
      const d = (ring + 1) * seg + s
      tris.push(a, b, c, a, c, d)
    }
  }
  for (let s = 0; s < seg; s++) {
    const s2 = (s + 1) % seg
    tris.push(bottomCentre, s2, s) // bottom cap faces down
    tris.push(topCentre, rings * seg + s, rings * seg + s2) // top cap faces up
  }
  return { name, positions, indices: new Uint32Array(tris), colorHint }
}

export interface ParsedStl {
  header: Uint8Array
  triangleCount: number
  normals: Float32Array
  vertices: Float32Array // 9 floats per triangle
  attributes: Uint16Array
  byteLength: number
}

export function parseStl(bytes: Uint8Array): ParsedStl {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const triangleCount = view.getUint32(80, true)
  const expected = 84 + triangleCount * 50
  if (bytes.byteLength !== expected) {
    throw new Error(`STL length ${bytes.byteLength} does not match header count (${expected})`)
  }
  const normals = new Float32Array(triangleCount * 3)
  const vertices = new Float32Array(triangleCount * 9)
  const attributes = new Uint16Array(triangleCount)
  for (let t = 0; t < triangleCount; t++) {
    const off = 84 + t * 50
    for (let i = 0; i < 3; i++) normals[t * 3 + i] = view.getFloat32(off + i * 4, true)
    for (let i = 0; i < 9; i++) vertices[t * 9 + i] = view.getFloat32(off + 12 + i * 4, true)
    attributes[t] = view.getUint16(off + 48, true)
  }
  return { header: bytes.slice(0, 80), triangleCount, normals, vertices, attributes, byteLength: bytes.byteLength }
}

export interface Bounds {
  min: [number, number, number]
  max: [number, number, number]
}

export function boundsOf(positions: ArrayLike<number>): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const value = positions[i + k]
      if (value < min[k]) min[k] = value
      if (value > max[k]) max[k] = value
    }
  }
  return { min, max }
}

// Signed volume of a triangle soup (positive = outward counter-clockwise winding).
export function signedVolumeSoup(vertices: ArrayLike<number>): number {
  let volume = 0
  for (let i = 0; i < vertices.length; i += 9) {
    const ax = vertices[i], ay = vertices[i + 1], az = vertices[i + 2]
    const bx = vertices[i + 3], by = vertices[i + 4], bz = vertices[i + 5]
    const cx = vertices[i + 6], cy = vertices[i + 7], cz = vertices[i + 8]
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
  }
  return volume
}

export function signedVolumeIndexed(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
  let volume = 0
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2]
    const bx = positions[b], by = positions[b + 1], bz = positions[b + 2]
    const cx = positions[c], cy = positions[c + 1], cz = positions[c + 2]
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
  }
  return volume
}

export function toGeometry(positions: Float32Array, indices?: Uint32Array | number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  if (indices) geometry.setIndex(Array.from(indices))
  return geometry
}

// ---------- ZIP reader (central directory, stored or deflated, CRC checked) ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export interface ZipFile {
  path: string
  data: Uint8Array
  method: number
}

export function readZip(bytes: Uint8Array): ZipFile[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('ZIP end-of-central-directory record not found')
  const count = view.getUint16(eocd + 10, true)
  let cd = view.getUint32(eocd + 16, true)
  const files: ZipFile[] = []
  for (let n = 0; n < count; n++) {
    if (view.getUint32(cd, true) !== 0x02014b50) throw new Error('Bad central directory entry')
    const method = view.getUint16(cd + 10, true)
    const crc = view.getUint32(cd + 16, true)
    const compSize = view.getUint32(cd + 20, true)
    const size = view.getUint32(cd + 24, true)
    const nameLen = view.getUint16(cd + 28, true)
    const extraLen = view.getUint16(cd + 30, true)
    const commentLen = view.getUint16(cd + 32, true)
    const localOffset = view.getUint32(cd + 42, true)
    const path = new TextDecoder().decode(bytes.subarray(cd + 46, cd + 46 + nameLen))
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`Bad local header for ${path}`)
    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)
    const start = localOffset + 30 + localNameLen + localExtraLen
    const raw = bytes.subarray(start, start + compSize)
    let data: Uint8Array
    if (method === 0) data = raw.slice()
    else if (method === 8) data = new Uint8Array(inflateRawSync(raw))
    else throw new Error(`Unsupported ZIP method ${method} for ${path}`)
    if (data.length !== size) throw new Error(`Size mismatch for ${path}`)
    if (crc32(data) !== crc) throw new Error(`CRC mismatch for ${path}`)
    files.push({ path, data, method })
    cd += 46 + nameLen + extraLen + commentLen
  }
  return files
}

// ---------- Strict XML parser (throws on anything malformed) ----------

export interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const ENTITY = /&(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g
const NAME = '[A-Za-z_][\\w.:-]*'

export function parseXml(xml: string): XmlNode {
  let i = 0
  const n = xml.length
  if (xml.charCodeAt(0) === 0xfeff) i = 1
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(xml)) throw new Error('XML contains illegal control characters')
  if (xml.startsWith('<?xml', i)) {
    const end = xml.indexOf('?>', i)
    if (end < 0) throw new Error('Unterminated XML declaration')
    i = end + 2
  }
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  const attrRe = new RegExp(`\\s+(${NAME})\\s*=\\s*("([^"<]*)"|'([^'<]*)')`, 'y')

  const checkText = (text: string): void => {
    const stripped = text.replace(ENTITY, '')
    if (stripped.includes('&')) throw new Error(`Bare ampersand in text near "${text.slice(0, 40)}"`)
  }

  while (i < n) {
    const lt = xml.indexOf('<', i)
    if (lt < 0) {
      const tail = xml.slice(i)
      if (tail.trim()) throw new Error('Text after the root element')
      break
    }
    if (lt > i) {
      const text = xml.slice(i, lt)
      checkText(text)
      stack[stack.length - 1].text += text
    }
    i = lt
    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4)
      if (end < 0) throw new Error('Unterminated comment')
      i = end + 3
      continue
    }
    if (xml.startsWith('</', i)) {
      const end = xml.indexOf('>', i)
      if (end < 0) throw new Error('Unterminated end tag')
      const name = xml.slice(i + 2, end).trim()
      const open = stack.pop()
      if (!open || open.name === '#document' || open.name !== name) {
        throw new Error(`Mismatched end tag </${name}>`)
      }
      i = end + 1
      continue
    }
    const nameMatch = new RegExp(`<(${NAME})`, 'y')
    nameMatch.lastIndex = i
    const m = nameMatch.exec(xml)
    if (!m) throw new Error(`Bad tag at offset ${i}`)
    const node: XmlNode = { name: m[1], attrs: {}, children: [], text: '' }
    i += m[0].length
    for (;;) {
      attrRe.lastIndex = i
      const a = attrRe.exec(xml)
      if (!a) break
      const value = a[3] ?? a[4] ?? ''
      checkText(value)
      if (a[1] in node.attrs) throw new Error(`Duplicate attribute ${a[1]} on <${node.name}>`)
      node.attrs[a[1]] = value
      i += a[0].length
    }
    while (i < n && /\s/.test(xml[i])) i++
    stack[stack.length - 1].children.push(node)
    if (xml.startsWith('/>', i)) {
      i += 2
    } else if (xml[i] === '>') {
      i += 1
      stack.push(node)
    } else {
      throw new Error(`Malformed tag <${node.name}> near offset ${i}`)
    }
  }
  if (stack.length !== 1) throw new Error(`Unclosed element <${stack[stack.length - 1].name}>`)
  if (root.children.length !== 1) throw new Error('A document needs exactly one root element')
  return root.children[0]
}

export function findAll(node: XmlNode, name: string): XmlNode[] {
  const found: XmlNode[] = []
  const walk = (n: XmlNode): void => {
    if (n.name === name) found.push(n)
    n.children.forEach(walk)
  }
  walk(node)
  return found
}

export function child(node: XmlNode, name: string): XmlNode | undefined {
  return node.children.find((c) => c.name === name)
}

// Applies a 3MF transform (12 numbers, row-vector convention) to a flat position array.
export function applyTransform(positions: ArrayLike<number>, m: number[]): Float64Array {
  const out = new Float64Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2]
    out[i] = x * m[0] + y * m[3] + z * m[6] + m[9]
    out[i + 1] = x * m[1] + y * m[4] + z * m[7] + m[10]
    out[i + 2] = x * m[2] + y * m[5] + z * m[8] + m[11]
  }
  return out
}
