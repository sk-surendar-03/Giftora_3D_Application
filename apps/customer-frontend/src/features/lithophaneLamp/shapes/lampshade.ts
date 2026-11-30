import type { Manifold } from 'manifold-3d'
import type { GenerateFn, ShapeDefinition } from '../types'
import { circleSegments, getManifold, manifoldToMesh, Scope, Solids } from '../engine/manifold'
import { fitBaseSettings, GROOVE_HALF_PLAY_MM, lampCutters, type LampBaseSettings } from '../engine/lampBase'
import { makeSampler, planPitch } from '../engine/thickness'
import { baseSettings, choice, croppedShare, finish, num, part, thicknessSettings } from './common'
import { buildConePanel, coneGeometry, type ConeGeometry } from './lampshadePanel'
import { lampBaseParamDefs, lithophaneParams, num as numParam, sel as selParam } from './shadeOrnamentKit'

const MAX_TRIANGLES = 1_200_000
// The spec asks for at least 1 mm. A bit more keeps neighbouring vertices of the inner ring further
// apart than the slicers' weld distance, so no triangle collapses to nothing.
const MIN_INNER_RADIUS_MM = 4
const RIM_THICKNESS_MM = 2
const RIM_WIDTH_MM = 5
const SPIDER_HEIGHT_MM = 3
const SPIDER_RING_WIDTH_MM = 5
const SPIDER_HUB_WALL_MM = 6
const SPIDER_SPOKE_WIDTH_MM = 6
const SPIDER_CLEARANCE_MM = 0.5
const MIN_SOCKET_RADIUS_MM = 5
const MAX_PRINT_LEAN = 1 // slope of 1 is a wall leaning 45 degrees from the upright

export const definition: ShapeDefinition = {
  id: 'lampshade',
  label: 'Lampshade',
  description: 'A cone-shaped shade that slopes from a narrow top to a wide bottom.',
  implemented: true,
  params: [
    numParam('topDiameterMm', 'Top diameter', 'size', 'mm', 30, 200, 1, 60),
    numParam('bottomDiameterMm', 'Bottom diameter', 'size', 'mm', 40, 250, 1, 120),
    numParam('heightMm', 'Height', 'size', 'mm', 40, 250, 1, 100),
    selParam(
      'mount',
      'Mount',
      'base',
      [
        ['table', 'Table base with a light'],
        ['pendant', 'Hanging, with a spider'],
        ['plain', 'Shade only'],
      ],
      'table'
    ),
    numParam('socketDiameterMm', 'Socket hole', 'opening', 'mm', 10, 60, 1, 26, 'Hole in the hanging spider for the socket'),
    numParam('spokes', 'Spider spokes', 'opening', '', 3, 4, 1, 3),
    ...lampBaseParamDefs(5, 14),
    ...lithophaneParams(),
  ],
}

// A frustum (cone with its top cut off): radius r0 at height z0 growing or shrinking to r1 at z1.
function frustum(solids: Solids, r0: number, r1: number, z0: number, z1: number): Manifold {
  const radius = Math.max(r0, r1)
  const c = solids.scope.track(
    solids.wasm.Manifold.cylinder(z1 - z0, Math.max(0.05, r0), Math.max(0.05, r1), circleSegments(radius), false)
  )
  return solids.scope.track(c.translate([0, 0, z0]))
}

// Round base with a cone-shaped groove the shade's lower edge stands in, the light recess and the
// cable cuts. The groove follows the wall's slope, so the shade is held at its own angle.
function buildShadeBase(solids: Solids, cone: ConeGeometry, cfg: LampBaseSettings, zBottom: number): Manifold {
  const g = GROOVE_HALF_PLAY_MM
  const top = cfg.baseHeightMm
  const baseRadius = Math.max(cone.outerRadiusAt(zBottom), cone.outerRadiusAt(top)) + g + cfg.baseRimMm
  const disc = solids.cylinder(0, 0, baseRadius, 0, top)
  // The groove runs one millimetre past the top of the base, and the inner cutter past both ends of
  // the outer one, so no two faces ever coincide.
  const outerCutter = frustum(solids, cone.outerRadiusAt(zBottom) + g, cone.outerRadiusAt(top + 1) + g, zBottom, top + 1)
  const innerCutter = frustum(
    solids,
    Math.max(0.5, cone.innerRadiusAt(zBottom - 1) - g),
    Math.max(0.5, cone.innerRadiusAt(top + 2) - g),
    zBottom - 1,
    top + 2
  )
  const groove = solids.subtract(outerCutter, innerCutter)
  return solids.cut(disc, [groove, ...lampCutters(solids, cfg, 0, 0, baseRadius)])
}

interface SpiderInput {
  cone: ConeGeometry
  zRimUnderside: number // the spider's ring sits directly under the shade's rim
  socketDiameterMm: number
  spokes: number
}

interface Spider {
  solid: Manifold
  socketDiameterMm: number
}

// Spider for a hanging shade: an outer ring that carries the rim, a hub round the socket hole and
// three or four spokes between them, all one printed piece.
function buildSpider(solids: Solids, input: SpiderInput): Spider | null {
  const { cone } = input
  const zTop = input.zRimUnderside
  const zBot = zTop - SPIDER_HEIGHT_MM
  const outerR = Math.min(cone.innerRadiusAt(zTop), cone.innerRadiusAt(zBot)) - SPIDER_CLEARANCE_MM
  const ringInner = outerR - SPIDER_RING_WIDTH_MM
  // Leave at least 2 mm of spoke between the hub and the ring.
  const holeR = Math.min(input.socketDiameterMm / 2, ringInner - SPIDER_HUB_WALL_MM - 2)
  if (holeR < MIN_SOCKET_RADIUS_MM) return null
  const hubOuter = holeR + SPIDER_HUB_WALL_MM

  const ring = solids.subtract(solids.cylinder(0, 0, outerR, zBot, zTop), solids.cylinder(0, 0, ringInner, zBot - 1, zTop + 1))
  const hub = solids.subtract(solids.cylinder(0, 0, hubOuter, zBot, zTop), solids.cylinder(0, 0, holeR, zBot - 1, zTop + 1))
  let spider = solids.union(ring, hub)
  const half = SPIDER_SPOKE_WIDTH_MM / 2
  for (let k = 0; k < input.spokes; k++) {
    const spoke = solids.box(hubOuter - 1, ringInner + 1, -half, half, zBot, zTop)
    const turned = solids.scope.track(spoke.rotate([0, 0, (360 * k) / input.spokes]))
    spider = solids.union(spider, turned)
  }
  return { solid: spider, socketDiameterMm: holeR * 2 }
}

// Lampshade: a cone (or cylinder) lithophane with the relief outside. The picture is as wide as
// the circumference at the middle of the wall, half way up, and its rows run along the slant.
export const generate: GenerateFn = async (ctx) => {
  const p = ctx.params
  const th = thicknessSettings(ctx)
  const warnings: string[] = []
  const g = GROOVE_HALF_PLAY_MM

  const Rt = num(p, 'topDiameterMm') / 2
  const Rb = num(p, 'bottomDiameterMm') / 2
  const H = num(p, 'heightMm')
  const mount = choice(p, 'mount')
  const slope = (Rt - Rb) / H
  const s = Math.sqrt(1 + slope * slope)

  // The wall is T thick at right angles, so the smallest inner radius must stay at least 1 mm.
  let T = th.maxMm
  const widest = (Math.min(Rt, Rb) - MIN_INNER_RADIUS_MM) / s
  if (T > widest) {
    T = Math.max(1, widest)
    warnings.push('The wall was made thinner so the shade keeps an open middle.')
  }
  const tMin = Math.min(th.minMm, T - 0.2)

  const withBase = mount === 'table'
  const hanging = mount === 'pendant'

  // Place the shade: with a base it stands in the groove; otherwise its lower edge is at z = 0.
  const wallLowest = Math.min(Rt, Rb) - T * s // smallest inner radius (top or bottom)
  const baseFit = withBase ? fitBaseSettings(baseSettings(p), wallLowest - g - 2) : null
  if (baseFit) warnings.push(...baseFit.warnings)
  const zBottom = baseFit ? baseFit.settings.baseHeightMm - baseFit.settings.grooveDepthMm : 0
  const zTop = zBottom + H
  const cone = coneGeometry(Rt, Rb, H, zBottom, T)

  // The base's light recess also has to clear the shade's inner wall where it enters the groove.
  if (baseFit) {
    const reach = Math.min(cone.innerRadiusAt(zBottom), cone.innerRadiusAt(baseFit.settings.baseHeightMm)) - g - 2
    const refit = fitBaseSettings(baseFit.settings, reach)
    baseFit.settings = refit.settings
    for (const w of refit.warnings) if (!warnings.includes(w)) warnings.push(w)
  }

  // Printing: a table or plain shade prints standing as built. A hanging shade prints upside down
  // (rim on the bed), so what leans outward there is a wall that narrows towards the bed.
  const leanOut = hanging ? -slope : slope
  if (leanOut > MAX_PRINT_LEAN) {
    warnings.push('The wall leans out steeply when printing, so it may need supports. A shallower slope prints cleaner.')
  }

  const areaW = 2 * Math.PI * (cone.outerRadiusAt(zBottom + H / 2) - (T * s) / 2)
  const slant = H * s
  const areaH = Math.max(1, slant - 2 * th.marginMm)
  if (th.fit === 'cover' && croppedShare(ctx.thickness.width / ctx.thickness.height, areaW / areaH) > 0.4) {
    warnings.push(
      'The picture wraps all the way round, so only a band of your photo is shown. Use a wide crop, or choose "Whole photo".'
    )
  }

  const plan = planPitch(th.pitchMm, areaW * slant, MAX_TRIANGLES)
  if (plan.lowered) warnings.push('The detail was lowered a little to keep this lamp quick to build.')

  // Rim for hanging: width grows with the slope so its underside stays a flat 5 mm ledge.
  let rim: { widthMm: number; thicknessMm: number } | undefined
  if (hanging) {
    const wanted = RIM_WIDTH_MM + Math.max(0, slope) * RIM_THICKNESS_MM
    const room = cone.innerRadiusAt(zTop) - 2
    const width = Math.min(wanted, room)
    if (width >= 1.5 && H > 2 * RIM_THICKNESS_MM) rim = { widthMm: width, thicknessMm: RIM_THICKNESS_MM }
    else warnings.push('The shade is too small at the top for a hanging rim.')
  }

  ctx.onProgress(0.1, 'Wrapping the picture')
  const panel = buildConePanel({
    topRadiusMm: Rt,
    bottomRadiusMm: Rb,
    heightMm: H,
    zTopMm: zTop,
    thicknessMm: T,
    minThicknessMm: tMin,
    marginMm: th.marginMm,
    pitchMm: plan.pitchMm,
    curve: th.curve,
    sampler: makeSampler(ctx.thickness, areaW, areaH, th.fit),
    isCancelled: ctx.isCancelled,
    rim,
  })
  const parts = [part('lithophane', panel)]
  const rotations: NonNullable<Parameters<typeof finish>[3]> = {}

  if (hanging && rim) rotations.lithophane = 180

  if (baseFit || (hanging && rim)) {
    ctx.onProgress(0.7, hanging ? 'Building the spider' : 'Building the base')
    const wasm = await getManifold()
    const scope = new Scope()
    try {
      const solids = new Solids(wasm, scope)
      if (baseFit) {
        parts.push(part('base', manifoldToMesh(buildShadeBase(solids, cone, baseFit.settings, zBottom))))
      }
      if (hanging && rim) {
        const spider = buildSpider(solids, {
          cone,
          zRimUnderside: zTop - rim.thicknessMm,
          socketDiameterMm: num(p, 'socketDiameterMm'),
          spokes: Math.round(num(p, 'spokes')),
        })
        if (spider) {
          parts.push(part('frame', manifoldToMesh(spider.solid)))
          if (spider.socketDiameterMm < num(p, 'socketDiameterMm') - 0.05) {
            warnings.push(`The socket hole was made smaller (${spider.socketDiameterMm.toFixed(0)} mm) so it fits inside the shade.`)
          }
        } else {
          warnings.push('The top of the shade is too small for a spider with a socket hole. Make the top wider.')
        }
      }
    } finally {
      scope.dispose()
    }
  }

  ctx.onProgress(1, 'Done')
  return finish('lampshade', parts, warnings, Object.keys(rotations).length ? rotations : undefined)
}
