import * as THREE from 'three'
import { analyzeMesh, worstMeshStatus } from '../photoLampStudio/geometry/meshValidator'
import type { MeshIssue, MeshStatus } from '../photoLampStudio/types/lithophane'
import type { LampPart } from './types'

export interface LampMeshGroupInput {
  /** Multiple lithophane panels to validate individually (polygon lamp sides). */
  panels: LampPart[]
  base: LampPart | null
  cap: LampPart | null
}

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

/**
 * Validates a polygon-lamp's N side panels individually (each is a valid separate solid)
 * rather than merging them first.  Merging N watertight solids produces N components and
 * a spurious multiple_components WARNING; checking each one alone gives the true status.
 * The base and cap are still checked as merged single parts.
 */
export function validateLampMeshGroups(input: LampMeshGroupInput): LampMeshReport {
  const { panels, base, cap } = input

  // Per-panel pass: each panel is checked on its own.
  const panelStatuses: MeshStatus[] = []
  let openEdgeCount = 0
  let nonManifoldEdgeCount = 0
  let degenerateTriangleCount = 0
  let triangleCount = 0
  const issues: MeshIssue[] = []

  for (let i = 0; i < panels.length; i++) {
    const geo = toGeometry(panels[i])
    try {
      const a = analyzeMesh(geo)
      panelStatuses.push(a.status)
      openEdgeCount += a.openEdgeCount
      nonManifoldEdgeCount += a.nonManifoldEdgeCount
      degenerateTriangleCount += a.degenerateTriangleCount
      triangleCount += a.triangleCount
      for (const issue of a.issues) issues.push({ ...issue, message: `panel ${i + 1}: ${issue.message}` })
    } finally {
      geo.dispose()
    }
  }

  const panelStatus: MeshStatus = panelStatuses.length === 0 ? 'INVALID' : worstMeshStatus(panelStatuses)
  if (panelStatuses.length === 0) {
    issues.push({ code: 'no_parts', severity: 'error', message: 'There is no 3D shape to check.' })
  }

  // Base + cap pass via the existing validator.
  const bcReport = validateLampMesh({ base, cap })

  const status = worstMeshStatus([panelStatus, bcReport.status])
  return {
    status,
    openEdgeCount: openEdgeCount + bcReport.openEdgeCount,
    nonManifoldEdgeCount: nonManifoldEdgeCount + bcReport.nonManifoldEdgeCount,
    degenerateTriangleCount: degenerateTriangleCount + bcReport.degenerateTriangleCount,
    triangleCount: triangleCount + bcReport.triangleCount,
    issues: [...issues, ...bcReport.issues],
    parts: { panel: panelStatus, ...bcReport.parts },
  }
}
