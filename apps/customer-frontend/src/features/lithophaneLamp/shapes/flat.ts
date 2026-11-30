import type { GenerateFn } from '../types'
import { buildFlatPanel } from '../engine/panels'
import { getManifold, manifoldToMesh, Scope, Solids } from '../engine/manifold'
import { buildFlatFoot, fitBaseSettings } from '../engine/lampBase'
import { makeSampler, planPitch } from '../engine/thickness'
import { choice, finish, flag, num, part, thicknessSettings } from './common'

const MAX_TRIANGLES = 1_200_000

// Flat lithophane: a solid border, the relief picture, a flat back, optionally a standing foot.
// The panel stands upright facing the viewer at -Y, its bottom edge at the floor (or in the foot).
export const generateFlat: GenerateFn = async (ctx) => {
  const p = ctx.params
  const th = thicknessSettings(ctx)
  const warnings: string[] = []
  const T = th.maxMm
  const W = num(p, 'widthMm')
  const margin = th.marginMm
  const areaW = Math.max(1, W - 2 * margin)

  let H = num(p, 'heightMm')
  if (flag(p, 'matchPhotoAspect')) {
    const wanted = (areaW * ctx.thickness.height) / ctx.thickness.width + 2 * margin
    H = Math.min(300, Math.max(40, wanted))
    if (H !== wanted) warnings.push('The panel height was limited to between 40 and 300 mm, so the photo is cropped a little.')
  }
  const areaH = Math.max(1, H - 2 * margin)

  const plan = planPitch(th.pitchMm, W * H, MAX_TRIANGLES)
  if (plan.lowered) warnings.push('The detail was lowered a little to keep this lamp quick to build.')

  const withFoot = choice(p, 'mount') === 'foot'
  const baseH = num(p, 'baseHeightMm')
  const baseCfg = withFoot
    ? fitBaseSettings(
        {
          baseHeightMm: baseH,
          lampDiameterMm: 20,
          lampSeatDepthMm: 0,
          grooveDepthMm: num(p, 'grooveDepthMm'),
          baseRimMm: num(p, 'baseRimMm'),
          cableMode: 'none',
          cableChannel: false,
        },
        50
      )
    : null
  if (baseCfg) warnings.push(...baseCfg.warnings)
  const zBottom = baseCfg ? baseCfg.settings.baseHeightMm - baseCfg.settings.grooveDepthMm : 0

  ctx.onProgress(0.1, 'Building the picture')
  const panel = buildFlatPanel({
    widthMm: W,
    heightMm: H,
    thicknessMm: T,
    minThicknessMm: th.minMm,
    marginMm: margin,
    pitchMm: plan.pitchMm,
    curve: th.curve,
    sampler: makeSampler(ctx.thickness, areaW, areaH, th.fit),
    isCancelled: ctx.isCancelled,
    centreYMm: 0,
    centreZMm: zBottom + H / 2,
  })
  const parts = [part('lithophane', panel)]

  if (baseCfg) {
    ctx.onProgress(0.7, 'Building the foot')
    const wasm = await getManifold()
    const scope = new Scope()
    try {
      const solids = new Solids(wasm, scope)
      const foot = buildFlatFoot(solids, {
        panelWidthMm: W,
        panelThicknessMm: T,
        baseHeightMm: baseCfg.settings.baseHeightMm,
        grooveDepthMm: baseCfg.settings.grooveDepthMm,
        baseRimMm: baseCfg.settings.baseRimMm,
      })
      parts.push(part('base', manifoldToMesh(foot)))
    } finally {
      scope.dispose()
    }
  }

  ctx.onProgress(1, 'Done')
  return finish('flat', parts, warnings)
}
