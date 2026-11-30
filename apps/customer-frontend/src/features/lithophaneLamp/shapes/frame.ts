import type { Manifold } from 'manifold-3d'
import type { GenerateFn } from '../types'
import { buildFlatPanel } from '../engine/panels'
import { getManifold, manifoldToMesh, roundedRectPoints, Scope, Solids } from '../engine/manifold'
import { GROOVE_HALF_WIDTH_PLAY_MM } from '../engine/lampBase'
import { makeSampler, planPitch } from '../engine/thickness'
import { finish, flag, num, part, thicknessSettings } from './common'

const PLATE_INSET_MM = 0.1
const MAX_TRIANGLES = 1_200_000

// Fixed frame construction (millimetres).
const LIP_MM = 2 // front lip thickness
const LIP_OVERLAP_MM = 3 // how far the lip covers the picture's border
const BACK_PLATE_MM = 2.4
const INSERT_WALL_MM = 2
const FRAME_CLEARANCE_MM = 0.25
const GROOVE_DEPTH_MM = 1 // LED strip groove depth into the insert wall
const NOTCH_WIDTH_MM = 12
const KEYHOLE_HOLE_R = 4
const KEYHOLE_SLOT_W = 4
const KEYHOLE_SLOT_H = 8
const KEYHOLE_DROP_MM = 15
const FOOT_HEIGHT_MM = 8
const FOOT_SLOT_DEPTH_MM = 5
const FOOT_REACH_MM = 20
const FOOT_SIDE_MM = 6
const STRIP_WIDTH_MM = 10

// Photo frame: the lithophane sits behind a front lip inside a hollow frame; a back plate with an
// insert presses it forward and carries the LED strip groove. Optional keyholes and a foot.
//   parts: lithophane, frame (front shell), lid (back plate + insert), base (foot).
export const generateFrame: GenerateFn = async (ctx) => {
  const p = ctx.params
  const th = thicknessSettings(ctx)
  const warnings: string[] = []
  const g = GROOVE_HALF_WIDTH_PLAY_MM // half of the slot play, per side
  const c = FRAME_CLEARANCE_MM

  const T = th.maxMm
  const W = num(p, 'widthMm')
  const H = num(p, 'heightMm')
  const rim = num(p, 'frameRimMm')
  const margin = Math.max(th.marginMm, LIP_OVERLAP_MM)
  if (margin !== th.marginMm) warnings.push('The picture border was widened to 3 mm so the frame lip does not cover the photo.')

  let D = num(p, 'frameDepthMm')
  const minDepth = LIP_MM + T + 8
  if (D < minDepth) {
    D = minDepth
    warnings.push('The frame was made deeper so the back insert fits behind the picture.')
  }

  const Wo = W + 2 * rim
  const Ho = H + 2 * rim
  const withFoot = flag(p, 'foot')
  const zb = withFoot ? FOOT_HEIGHT_MM - FOOT_SLOT_DEPTH_MM : 0
  const zc = zb + Ho / 2

  const areaW = Math.max(1, W - 2 * margin)
  const areaH = Math.max(1, H - 2 * margin)
  const plan = planPitch(th.pitchMm, W * H, MAX_TRIANGLES)
  if (plan.lowered) warnings.push('The detail was lowered a little to keep this lamp quick to build.')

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
    centreYMm: -D / 2 + LIP_MM + T / 2,
    centreZMm: zc,
  })
  const parts = [part('lithophane', panel)]

  ctx.onProgress(0.6, 'Building the frame')
  const wasm = await getManifold()
  const scope = new Scope()
  try {
    const s = new Solids(wasm, scope)

    // Front shell: block minus the window through the lip minus the cavity behind it.
    const block = s.box(-Wo / 2, Wo / 2, -D / 2, D / 2, zb, zb + Ho)
    const window = s.box(
      -(W / 2 - LIP_OVERLAP_MM),
      W / 2 - LIP_OVERLAP_MM,
      -D / 2 - 1,
      -D / 2 + LIP_MM + 1,
      zc - (H / 2 - LIP_OVERLAP_MM),
      zc + (H / 2 - LIP_OVERLAP_MM)
    )
    const cavity = s.box(-(W / 2 + g), W / 2 + g, -D / 2 + LIP_MM, D / 2 + 1, zc - (H / 2 + g), zc + (H / 2 + g))
    parts.push(part('frame', manifoldToMesh(s.cut(block, [window, cavity]))))

    // Back: plate with an insert that presses the picture against the lip.
    // Inset a hair so the plate edge does not sit exactly on the frame edge: two shells that
    // share an edge read as non-manifold in a slicer.
    const plate = s.box(-Wo / 2 + PLATE_INSET_MM, Wo / 2 - PLATE_INSET_MM, D / 2, D / 2 + BACK_PLATE_MM, zb + PLATE_INSET_MM, zb + Ho - PLATE_INSET_MM)
    const pictureBackY = -D / 2 + LIP_MM + T
    const insertLength = D / 2 - pictureBackY
    const outerW = W + 2 * g - 2 * c
    const outerH = H + 2 * g - 2 * c
    const insertOuter = s.box(-outerW / 2, outerW / 2, pictureBackY, D / 2 + 0.5, zc - outerH / 2, zc + outerH / 2)
    const innerW = outerW - 2 * INSERT_WALL_MM
    const innerH = outerH - 2 * INSERT_WALL_MM
    const insertInner = s.box(-innerW / 2, innerW / 2, pictureBackY - 1, D / 2, zc - innerH / 2, zc + innerH / 2)
    let lid = s.union(plate, s.subtract(insertOuter, insertInner))

    const cutters: Manifold[] = []
    if (flag(p, 'ledGroove')) {
      const strip = Math.max(2, Math.min(STRIP_WIDTH_MM, insertLength - 2))
      const yMid = (pictureBackY + D / 2) / 2
      cutters.push(
        s.box(
          -(innerW / 2 + GROOVE_DEPTH_MM),
          innerW / 2 + GROOVE_DEPTH_MM,
          yMid - strip / 2,
          yMid + strip / 2,
          zc - (innerH / 2 + GROOVE_DEPTH_MM),
          zc + (innerH / 2 + GROOVE_DEPTH_MM)
        )
      )
      // Cable notch: through the bottom wall of the insert into the groove.
      cutters.push(
        s.box(-NOTCH_WIDTH_MM / 2, NOTCH_WIDTH_MM / 2, yMid - strip / 2, yMid + strip / 2, zb - 1, zc - innerH / 2 + 0.2)
      )
    }
    if (flag(p, 'keyholes')) {
      const zk = zb + Ho - KEYHOLE_DROP_MM
      for (const x of [-Wo / 4, Wo / 4]) {
        const y0 = D / 2 + 0.5
        const y1 = D / 2 + BACK_PLATE_MM + 1
        cutters.push(s.cylinderY(x, zk, KEYHOLE_HOLE_R, y0, y1, 48))
        cutters.push(s.box(x - KEYHOLE_SLOT_W / 2, x + KEYHOLE_SLOT_W / 2, y0, y1, zk, zk + KEYHOLE_SLOT_H))
        cutters.push(s.cylinderY(x, zk + KEYHOLE_SLOT_H, KEYHOLE_SLOT_W / 2, y0, y1, 24))
      }
    }
    lid = s.cut(lid, cutters)
    parts.push(part('lid', manifoldToMesh(lid)))

    if (withFoot) {
      const halfX = Wo / 2 + FOOT_SIDE_MM
      const yFront = -D / 2 - FOOT_REACH_MM
      const yBack = D / 2 + BACK_PLATE_MM + FOOT_REACH_MM
      const body = s.prism(roundedRectPoints(-halfX, halfX, yFront, yBack, 4), 0, FOOT_HEIGHT_MM)
      const slot = s.box(
        -(Wo / 2 + 0.2),
        Wo / 2 + 0.2,
        -D / 2 - 0.2,
        D / 2 + BACK_PLATE_MM + 0.2,
        FOOT_HEIGHT_MM - FOOT_SLOT_DEPTH_MM,
        FOOT_HEIGHT_MM + 1
      )
      parts.push(part('base', manifoldToMesh(s.subtract(body, slot))))
    }
  } finally {
    scope.dispose()
  }

  ctx.onProgress(1, 'Done')
  // Printing: the frame lies face down (front lip on the bed), the back plate on its back.
  return finish('frame', parts, warnings, { frame: 90, lid: -90 })
}
