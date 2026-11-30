import type { LampParams, LampShapeId, ParamDef, ParamValue } from '../types'
import { getShapeDefinition } from '../shapes/registry'

export function defaultParams(shapeId: LampShapeId): LampParams {
  const out: LampParams = {}
  for (const def of getShapeDefinition(shapeId).params) out[def.key] = def.default
  return out
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function snap(n: number, min: number, step: number): number {
  const steps = Math.round((n - min) / step)
  const snapped = min + steps * step
  return Number(snapped.toFixed(6))
}

export interface ParamIssue {
  key: string
  message: string
}

function resolveOne(def: ParamDef, value: ParamValue | undefined): { value: ParamValue; issue?: string } {
  if (value === undefined) return { value: def.default }
  if (def.kind === 'number') {
    const n = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(n)) return { value: def.default, issue: `${def.label} must be a number.` }
    const clamped = clamp(n, def.min, def.max)
    return {
      value: snap(clamped, def.min, def.step),
      issue: clamped !== n ? `${def.label} was adjusted to stay between ${def.min} and ${def.max} ${def.unit}.` : undefined,
    }
  }
  if (def.kind === 'toggle') {
    if (typeof value !== 'boolean') return { value: def.default, issue: `${def.label} must be on or off.` }
    return { value }
  }
  if (def.kind === 'text') {
    const s = typeof value === 'string' ? value : def.default
    if (s.length <= def.maxLength) return { value: s }
    return { value: s.slice(0, def.maxLength), issue: `${def.label} was shortened to ${def.maxLength} characters.` }
  }
  const ok = def.options.some((o) => o.value === value)
  return ok ? { value } : { value: def.default, issue: `${def.label} has an unknown choice.` }
}

// Returns a complete, in-range parameter set for the shape plus a list of adjustments made.
// Unknown keys are dropped so nothing unexpected reaches a shape builder.
export function resolveParams(
  shapeId: LampShapeId,
  input: Partial<Record<string, ParamValue>> | undefined
): { params: LampParams; issues: ParamIssue[] } {
  const params: LampParams = {}
  const issues: ParamIssue[] = []
  for (const def of getShapeDefinition(shapeId).params) {
    const r = resolveOne(def, input?.[def.key])
    params[def.key] = r.value
    if (r.issue) issues.push({ key: def.key, message: r.issue })
  }
  if (
    typeof params.minThicknessMm === 'number' &&
    typeof params.maxThicknessMm === 'number' &&
    params.maxThicknessMm <= params.minThicknessMm
  ) {
    params.maxThicknessMm = Number((params.minThicknessMm + 0.4).toFixed(6))
    issues.push({ key: 'maxThicknessMm', message: 'Thickest area must be thicker than the thinnest area.' })
  }
  return { params, issues }
}
