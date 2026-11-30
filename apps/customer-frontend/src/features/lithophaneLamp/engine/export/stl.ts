import type { LampPart } from '../../types'
import { checkParts } from './validate'

export interface StlOptions {
  solidName?: string
}

const HEADER_BYTES = 80
const TRIANGLE_BYTES = 50

function writeHeader(view: DataView, solidName: string | undefined): void {
  // A binary STL header must not begin with "solid": some readers mistake the file for ASCII.
  const label = `GIFTORA LITHOPHANE LAMP STL (mm, z up) ${solidName ?? ''}`
  for (let i = 0; i < HEADER_BYTES; i++) {
    const code = i < label.length ? label.charCodeAt(i) : 0x20
    view.setUint8(i, code >= 0x20 && code <= 0x7e ? code : 0x5f)
  }
}

function writeTriangles(view: DataView, offset: number, pos: Float32Array, idx: Uint32Array): number {
  let off = offset
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3
    const b = idx[t + 1] * 3
    const c = idx[t + 2] * 3
    const ax = pos[a]
    const ay = pos[a + 1]
    const az = pos[a + 2]
    const bx = pos[b]
    const by = pos[b + 1]
    const bz = pos[b + 2]
    const cx = pos[c]
    const cy = pos[c + 1]
    const cz = pos[c + 2]

    // Normal from the winding (counter-clockwise = outward); zero vector for a degenerate triangle.
    const ux = bx - ax
    const uy = by - ay
    const uz = bz - az
    const vx = cx - ax
    const vy = cy - ay
    const vz = cz - az
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (len > 0) {
      nx /= len
      ny /= len
      nz /= len
    } else {
      nx = 0
      ny = 0
      nz = 0
    }

    view.setFloat32(off, nx, true)
    view.setFloat32(off + 4, ny, true)
    view.setFloat32(off + 8, nz, true)
    view.setFloat32(off + 12, ax, true)
    view.setFloat32(off + 16, ay, true)
    view.setFloat32(off + 20, az, true)
    view.setFloat32(off + 24, bx, true)
    view.setFloat32(off + 28, by, true)
    view.setFloat32(off + 32, bz, true)
    view.setFloat32(off + 36, cx, true)
    view.setFloat32(off + 40, cy, true)
    view.setFloat32(off + 44, cz, true)
    view.setUint16(off + 48, 0, true)
    off += TRIANGLE_BYTES
  }
  return off
}

// One binary STL holding every part exactly as given (millimetres, Z up).
export function buildBinaryStl(parts: LampPart[], opts: StlOptions = {}): Uint8Array {
  const { triangleCount } = checkParts(parts)
  // One preallocated buffer: no per-triangle objects, so large meshes stay within memory.
  const buffer = new ArrayBuffer(HEADER_BYTES + 4 + triangleCount * TRIANGLE_BYTES)
  const view = new DataView(buffer)
  writeHeader(view, opts.solidName)
  view.setUint32(HEADER_BYTES, triangleCount, true)
  let offset = HEADER_BYTES + 4
  for (const part of parts) {
    offset = writeTriangles(view, offset, part.positions, part.indices)
  }
  return new Uint8Array(buffer)
}
