import type { LampPart } from '../../types'

export type ExportErrorCode = 'EMPTY' | 'INVALID_MESH' | 'TOO_LARGE'

export class ExportError extends Error {
  readonly code: ExportErrorCode

  constructor(code: ExportErrorCode, message: string) {
    super(message)
    this.name = 'ExportError'
    this.code = code
  }
}

// Above this the file is still written, but slicers and the shop's upload limit get slow.
export const WARN_TRIANGLES = 1_000_000
// Hard stop: a binary STL of this size is about 250 MB and would exhaust browser memory.
export const MAX_EXPORT_TRIANGLES = 5_000_000

export interface ExportCheck {
  triangleCount: number
  vertexCount: number
  warnings: string[]
}

// Validates the mesh data before anything is written. Throws ExportError with a readable message.
export function checkParts(parts: readonly LampPart[]): ExportCheck {
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new ExportError('EMPTY', 'There is no geometry to export.')
  }

  let triangleCount = 0
  let vertexCount = 0
  for (const part of parts) {
    const label = part && typeof part.name === 'string' ? part.name : 'unnamed'
    if (!part || !(part.positions instanceof Float32Array) || !(part.indices instanceof Uint32Array)) {
      throw new ExportError('INVALID_MESH', `The "${label}" part is not a triangle mesh.`)
    }
    if (part.positions.length === 0 || part.positions.length % 3 !== 0) {
      throw new ExportError('INVALID_MESH', `The "${label}" part has no vertices or a broken vertex list.`)
    }
    if (part.indices.length === 0 || part.indices.length % 3 !== 0) {
      throw new ExportError('INVALID_MESH', `The "${label}" part has no triangles or a broken triangle list.`)
    }
    triangleCount += part.indices.length / 3
    vertexCount += part.positions.length / 3
  }

  // Size check first so an oversized mesh is rejected before the slower per-value scans.
  if (triangleCount > MAX_EXPORT_TRIANGLES) {
    throw new ExportError(
      'TOO_LARGE',
      `This model has ${triangleCount.toLocaleString('en-US')} triangles, more than the ${MAX_EXPORT_TRIANGLES.toLocaleString('en-US')} that can be exported. Lower the detail setting.`,
    )
  }

  for (const part of parts) {
    const pos = part.positions
    for (let i = 0; i < pos.length; i++) {
      if (!Number.isFinite(pos[i])) {
        throw new ExportError('INVALID_MESH', `The "${part.name}" part contains an invalid coordinate.`)
      }
    }
    const vcount = pos.length / 3
    const idx = part.indices
    for (let i = 0; i < idx.length; i++) {
      if (idx[i] >= vcount) {
        throw new ExportError('INVALID_MESH', `The "${part.name}" part has a triangle pointing at a missing vertex.`)
      }
    }
  }

  const warnings: string[] = []
  if (triangleCount > WARN_TRIANGLES) {
    warnings.push(
      `This model has ${triangleCount.toLocaleString('en-US')} triangles. The file will be large and may be slow to open.`,
    )
  }
  return { triangleCount, vertexCount, warnings }
}
