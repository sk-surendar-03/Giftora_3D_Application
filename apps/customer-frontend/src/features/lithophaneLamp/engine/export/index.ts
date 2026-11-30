import type { LampPart } from '../../types'
import { buildBinaryStl } from './stl'
import { safeFilename } from './download'
import { zipFiles } from './zip'

export { buildBinaryStl, type StlOptions } from './stl'
export { buildThreeMf, planLayout, type ThreeMfOptions, type LayoutPlan, type PartPlacement } from './threeMf'
export { downloadBytes, safeFilename } from './download'
export { zipFiles, type ZipEntry } from './zip'
export {
  checkParts,
  ExportError,
  MAX_EXPORT_TRIANGLES,
  WARN_TRIANGLES,
  type ExportCheck,
  type ExportErrorCode,
} from './validate'

// One STL per part, packed into a ZIP (for printing parts separately).
export function buildPartStlZip(parts: LampPart[], baseName = 'lithophane-lamp'): Uint8Array {
  const used = new Map<string, number>()
  const entries = parts.map((part) => {
    const n = (used.get(part.name) ?? 0) + 1
    used.set(part.name, n)
    const stem = n === 1 ? part.name : `${part.name}-${n}`
    return {
      path: safeFilename(`${baseName}-${stem}`, 'stl'),
      data: buildBinaryStl([part], { solidName: part.name }),
    }
  })
  return zipFiles(entries, { level: 4 })
}
