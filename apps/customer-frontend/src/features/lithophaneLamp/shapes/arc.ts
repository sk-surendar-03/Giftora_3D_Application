import type { GenerateFn } from '../types'
import { buildWrappedPanel } from '../engine/panels'
import { getManifold, manifoldToMesh, Scope, Solids } from '../engine/manifold'
import { buildArcBase, fitBaseSettings, GROOVE_HALF_PLAY_MM } from '../engine/lampBase'
import { makeSampler, planPitch } from '../engine/thickness'
import { baseSettings, choice, finish, num, part, thicknessSettings } from './common'

const MAX_TRIANGLES = 1_200_000

// Arc lamp: a lithophane bent into a circular arc, relief facing the viewer. The picture width is
// measured along the arc at mid thickness. Optional base with a sector groove and the light
// recess just behind the middle of the arc.
export const generateArc: GenerateFn = async (ctx) => {
  const p = ctx.params
  const th = thicknessSettings(ctx)
  const warnings: string[] = []
  const g = GROOVE_HALF_PLAY_MM

  const T = th.maxMm
  const Ro = Math.max(num(p, 'outerRadiusMm'), T + 5)
  const Ri = Ro - T
  const Rm = Ro - T / 2
  const tMin = Math.min(th.minMm, T - 0.2)
  const H = num(p, 'heightMm')

  let W = num(p, 'widthMm')
  let half = W / (2 * Rm)
  if (half > Math.PI / 2) {
    half = Math.PI / 2
    W = 2 * half * Rm
    warnings.push('The arc cannot be wider than a half circle, so the width was reduced.')
  }
  const areaW = Math.max(1, W - 2 * th.marginMm)
  const areaH = Math.max(1, H - 2 * th.marginMm)

  const withBase = choice(p, 'lighting') === 'base'
  const baseFit = withBase ? fitBaseSettings(baseSettings(p), Ri - g - 2.5) : null
  if (baseFit) warnings.push(...baseFit.warnings)
  const zBottom = baseFit ? baseFit.settings.baseHeightMm - baseFit.settings.grooveDepthMm : 0

  const plan = planPitch(th.pitchMm, W * H, MAX_TRIANGLES)
  if (plan.lowered) warnings.push('The detail was lowered a little to keep this lamp quick to build.')

  ctx.onProgress(0.1, 'Bending the picture')
  const panel = buildWrappedPanel({
    mode: 'arc',
    halfAngleRad: half,
    backRadiusMm: Ri,
    thicknessMm: T,
    minThicknessMm: tMin,
    marginMm: th.marginMm,
    pitchMm: plan.pitchMm,
    curve: th.curve,
    sampler: makeSampler(ctx.thickness, areaW, areaH, th.fit),
    isCancelled: ctx.isCancelled,
    heightMm: H,
    zTopMm: zBottom + H,
  })
  const parts = [part('lithophane', panel)]

  if (baseFit) {
    ctx.onProgress(0.7, 'Building the base')
    const wasm = await getManifold()
    const scope = new Scope()
    try {
      const solids = new Solids(wasm, scope)
      const base = buildArcBase(solids, { outerRadiusMm: Ro, innerRadiusMm: Ri, halfAngleRad: half, cfg: baseFit.settings })
      parts.push(part('base', manifoldToMesh(base.solid)))
    } finally {
      scope.dispose()
    }
  }

  ctx.onProgress(1, 'Done')
  return finish('arc', parts, warnings)
}
