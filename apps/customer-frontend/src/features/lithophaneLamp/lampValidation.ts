import * as THREE from 'three'
import { analyzeMesh, worstMeshStatus } from '../photoLampStudio/geometry/meshValidator'
import type { MeshIssue, MeshStatus } from '../photoLampStudio/types/lithophane'
import type { LampPart } from './types'

export type LampPartKey = 'panel' | 'base' | 'cap'

export interface LampMeshReport {
  status: MeshStatus
  openEdgeCount: number
  nonManifoldEdgeCount: number
  degenerateTriangleCount: number
  triangleCount: number
  issues: MeshIssue[]
  parts: Partial<Record<LampPartKey, MeshStatus>>
}

function toGeometry(part: LampPart): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(part.indices, 1))
  return geometry
}

/**
 * Runs the existing Giftora mesh validator on each manufacturing file (panel, base, cap) and
 * returns one report in the shape the order flow sends: the worst status of the files, summed
 * defect counts, and the issues labelled with the file they came from. Nothing is hardcoded:
 * a lamp is only VALID when every file passes the real topology check.
 */
export function validateLampMesh(parts: Partial<Record<LampPartKey, LampPart | null>>): LampMeshReport {
  const statuses: MeshStatus[] = []
  const perPart: Partial<Record<LampPartKey, MeshStatus>> = {}
  const issues: MeshIssue[] = []
  let openEdgeCount = 0
  let nonManifoldEdgeCount = 0
  let degenerateTriangleCount = 0
  let triangleCount = 0

  for (const key of ['panel', 'base', 'cap'] as LampPartKey[]) {
    const part = parts[key]
    if (!part) continue
    const geometry = toGeometry(part)
    try {
      const analysis = analyzeMesh(geometry)
      statuses.push(analysis.status)
      perPart[key] = analysis.status
      openEdgeCount += analysis.openEdgeCount
      nonManifoldEdgeCount += analysis.nonManifoldEdgeCount
      degenerateTriangleCount += analysis.degenerateTriangleCount
      triangleCount += analysis.triangleCount
      for (const issue of analysis.issues) issues.push({ ...issue, message: `${key}: ${issue.message}` })
    } finally {
      geometry.dispose()
    }
  }

  // No file to check is not a pass: report INVALID so it can never be ordered by mistake.
  const status: MeshStatus = statuses.length === 0 ? 'INVALID' : worstMeshStatus(statuses)
  if (statuses.length === 0) {
    issues.push({ code: 'no_parts', severity: 'error', message: 'There is no 3D shape to check.' })
  }
  return { status, openEdgeCount, nonManifoldEdgeCount, degenerateTriangleCount, triangleCount, issues, parts: perPart }
}
