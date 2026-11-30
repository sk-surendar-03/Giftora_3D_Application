import { HttpError } from '../../utils/httpError.js'

// Ordered best to worst. The browser reports one of these; the backend also
// measures every uploaded STL itself and the WORSE of the two always wins:
// a client can escalate a status but can never weaken the server's verdict.
export const MESH_STATUS_ORDER = ['VALID', 'WARNING', 'NEEDS_REVIEW', 'INVALID']

// Policy switch (matches ALLOW_INVALID_MESH_WITH_ACK in the customer frontend's photoLampOrder.js).
// Default false: an INVALID mesh (browser-reported or measured here) is refused with one plain message.
// Set PHOTO_LAMP_ALLOW_INVALID_MESH=true to accept INVALID lamps flagged for manual engineering review
// instead (they are stored with meshStatus INVALID and requiresManualReview true, never as production-ready).
export function isInvalidMeshAllowed(env = process.env) {
  return env.PHOTO_LAMP_ALLOW_INVALID_MESH === 'true'
}

export const INVALID_MESH_MESSAGE =
  'The 3D model failed the print-readiness check (it has open or broken surfaces), so this lamp cannot be ordered yet. Please adjust the design or contact support.'

export function meshStatusRank(status) {
  return MESH_STATUS_ORDER.indexOf(status)
}

export function worseMeshStatus(a, b) {
  if (meshStatusRank(a) < 0) return b
  if (meshStatusRank(b) < 0) return a
  return meshStatusRank(a) >= meshStatusRank(b) ? a : b
}

/**
 * The server's own verdict for one measured part. The analyzer already returns
 * the four-level status using the same thresholds as the browser; anything that
 * is not a recognised status (missing measurement, legacy "SKIPPED") fails
 * closed as INVALID.
 */
export function classifyServerTopology(topology) {
  return meshStatusRank(topology?.status) >= 0 ? topology.status : 'INVALID'
}

/**
 * Rules for the browser-reported report at design creation:
 *  VALID / WARNING  -> accepted (the report is stored).
 *  NEEDS_REVIEW     -> accepted only when the request set requiresManualReview.
 *  INVALID          -> rejected (INVALID_MESH_MESSAGE) unless isInvalidMeshAllowed(), in which
 *                      case it is stored flagged for manual engineering review.
 */
export function enforceClientMeshReport(report) {
  if (!report) return
  if (report.status === 'INVALID' && !isInvalidMeshAllowed()) {
    throw new HttpError(400, INVALID_MESH_MESSAGE)
  }
  if (report.status === 'NEEDS_REVIEW' && report.requiresManualReview !== true) {
    throw new HttpError(
      400,
      'The 3D model needs manual engineering review. Confirm the manual review (requiresManualReview) to continue, or adjust the design.'
    )
  }
}

// Recomputes every derived field from the two sources of truth: the client's
// stored report (config.meshValidation) and the server's per-part measurements
// (config.serverMeshCheck). The effective status is the worst of all of them.
//
// requiresManualReview: set when the client asked for it OR the effective status is
// NEEDS_REVIEW/INVALID. If the client omitted the flag for a mesh the server found
// needs review, the server sets it itself and records that (reviewFlaggedBy
// 'server'); the order is not rejected for the missing flag because the customer
// is already past the point where the browser showed the review notice, and a
// rejection would strand a design the server can safely route to engineering.
function summarise(config) {
  const serverMeshCheck = config.serverMeshCheck ?? {}
  const client = config.meshValidation ?? null
  const clientStatus = meshStatusRank(client?.status) >= 0 ? client.status : null

  let serverStatus = null
  const discrepancies = []
  for (const [part, entry] of Object.entries(serverMeshCheck)) {
    const status = entry?.classification
    if (!status) continue
    serverStatus = serverStatus ? worseMeshStatus(serverStatus, status) : status
    if (meshStatusRank(status) > meshStatusRank(clientStatus ?? 'VALID')) {
      discrepancies.push({ part, clientStatus, serverStatus: status })
    }
  }

  if (!clientStatus && !serverStatus) return config

  let effectiveStatus = clientStatus ?? 'VALID'
  if (serverStatus) effectiveStatus = worseMeshStatus(effectiveStatus, serverStatus)

  const clientAskedReview = client?.requiresManualReview === true || config.requiresManualReview === true
  const severe = meshStatusRank(effectiveStatus) >= meshStatusRank('NEEDS_REVIEW')
  const requiresManualReview = clientAskedReview || severe

  let reviewFlaggedBy
  if (requiresManualReview) {
    reviewFlaggedBy = client?.requiresManualReview === true ? (severe ? 'client+server' : 'client') : 'server'
  }

  return {
    ...config,
    meshStatus: effectiveStatus,
    clientStatus,
    serverStatus,
    requiresManualReview,
    reviewFlaggedBy,
    meshDiscrepancies: discrepancies.length > 0 ? discrepancies : undefined,
  }
}

/** Stores the browser's report with a design (creation or refresh) and recomputes the effective status. */
export function applyClientMeshReport(designConfig, meshValidation) {
  const config = designConfig && typeof designConfig === 'object' ? designConfig : {}
  if (!meshValidation) return config
  return summarise({ ...config, meshValidation })
}

/**
 * Combines the client's report with the backend's own measurement for one
 * part (panel, base or cap). Returns the updated designConfig.
 * Throws when the backend's own check is INVALID (unless the explicit policy
 * switch is on): a client claim of VALID can never override a failed backend check.
 * A missing measurement is INVALID (fail closed), never a pass.
 */
export function applyServerMeshCheck(designConfig, part, topology) {
  const config = designConfig && typeof designConfig === 'object' ? designConfig : {}
  const serverStatus = classifyServerTopology(topology)

  if (serverStatus === 'INVALID' && !isInvalidMeshAllowed()) {
    throw new HttpError(
      400,
      `The uploaded ${part} model has open or broken surfaces and was rejected. Please regenerate the lamp or contact support.`
    )
  }

  return summarise({
    ...config,
    serverMeshCheck: {
      ...(config.serverMeshCheck ?? {}),
      [part]: { ...topology, classification: serverStatus },
    },
  })
}
