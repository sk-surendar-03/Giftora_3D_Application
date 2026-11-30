import type { Manifold } from 'manifold-3d'
import { Solids } from './manifold'

// Fit clearances (millimetres): the picture is allowed this much play in its groove.
export const SLOT_PLAY_MM = 0.7 // across the thickness; half per side
export const SLOT_WIDTH_PLAY_MM = 0.7 // along the width; half per side
export const GROOVE_HALF_PLAY_MM = SLOT_PLAY_MM / 2
export const GROOVE_HALF_WIDTH_PLAY_MM = SLOT_WIDTH_PLAY_MM / 2

export type CableMode = 'bottom' | 'side' | 'none'

export interface LampBaseSettings {
  baseHeightMm: number
  lampDiameterMm: number
  lampSeatDepthMm: number
  grooveDepthMm: number
  baseRimMm: number
  cableMode: CableMode
  cableChannel: boolean
}

const CABLE_CHANNEL_WIDTH_MM = 8
const CABLE_CHANNEL_DEPTH_MM = 5
const BOTTOM_SLOT_WIDTH_MM = 9
const SIDE_SLOT_WIDTH_MM = 13
const MIN_FLOOR_MM = 2

export interface BaseFit {
  settings: LampBaseSettings
  warnings: string[]
}

// Keeps the base dimensions workable: the groove plus the lamp seat must leave a floor.
export function fitBaseSettings(input: LampBaseSettings, maxLampRadiusMm: number): BaseFit {
  const warnings: string[] = []
  const s = { ...input }
  const maxDiameter = Math.max(10, 2 * maxLampRadiusMm)
  if (s.lampDiameterMm > maxDiameter) {
    s.lampDiameterMm = Number(maxDiameter.toFixed(1))
    warnings.push('The light recess was made smaller so it fits inside the lamp.')
  }
  const room = s.baseHeightMm - s.lampSeatDepthMm - MIN_FLOOR_MM
  if (s.grooveDepthMm > room) {
    s.grooveDepthMm = Math.max(1, Number(room.toFixed(1)))
    warnings.push('The groove was made shallower so the base keeps a solid floor.')
  }
  return { settings: s, warnings }
}

// Recess for the light, the cable hole through the floor, and the channel under the base.
// `centreX/centreY` is the middle of the light; the cable runs towards +Y (the back).
export function lampCutters(s: Solids, cfg: LampBaseSettings, centreX: number, centreY: number, backEdgeY: number): Manifold[] {
  const cutters: Manifold[] = []
  const lampR = cfg.lampDiameterMm / 2
  const top = cfg.baseHeightMm

  if (cfg.lampSeatDepthMm > 0) {
    cutters.push(s.cylinder(centreX, centreY, lampR, top - cfg.lampSeatDepthMm, top + 1))
  }
  if (cfg.cableMode === 'none') return cutters

  const width = cfg.cableMode === 'bottom' ? BOTTOM_SLOT_WIDTH_MM : SIDE_SLOT_WIDTH_MM
  const y0 = centreY + (cfg.cableMode === 'bottom' ? 0.4 : 0.5) * lampR
  const y1 = centreY + (cfg.cableMode === 'bottom' ? 0.94 * lampR : lampR + 16)
  cutters.push(s.box(centreX - width / 2, centreX + width / 2, y0, y1, -1, top + 1))

  if (cfg.cableChannel) {
    const half = CABLE_CHANNEL_WIDTH_MM / 2
    // Starts one millimetre inside the slot so the two cutters never share a face.
    cutters.push(s.box(centreX - half, centreX + half, y0 + 1, Math.max(y1, backEdgeY + 1), -1, CABLE_CHANNEL_DEPTH_MM))
  }
  return cutters
}

export interface RoundBaseInput {
  outerRadiusMm: number // outer radius of the standing wall (Ro)
  innerRadiusMm: number // inner radius of the standing wall (Ri)
  cfg: LampBaseSettings
  groovePlayMm?: number // play per side in the groove (half the total slot clearance)
}

// A round base for a tube: a disc with a ring groove the wall stands in, the light recess,
// the cable hole and the channel underneath.
export function buildRoundBase(s: Solids, input: RoundBaseInput): Manifold {
  const { outerRadiusMm: Ro, innerRadiusMm: Ri, cfg } = input
  const g = input.groovePlayMm ?? GROOVE_HALF_PLAY_MM
  const baseRadius = Ro + g + cfg.baseRimMm
  const top = cfg.baseHeightMm

  const disc = s.cylinder(0, 0, baseRadius, 0, top)
  const grooveOuter = s.cylinder(0, 0, Ro + g, top - cfg.grooveDepthMm, top + 1)
  const grooveInner = s.cylinder(0, 0, Ri - g, top - cfg.grooveDepthMm - 1, top + 2)
  const groove = s.subtract(grooveOuter, grooveInner)

  return s.cut(disc, [groove, ...lampCutters(s, cfg, 0, 0, baseRadius)])
}

export interface ArcBaseInput {
  outerRadiusMm: number
  innerRadiusMm: number
  halfAngleRad: number
  cfg: LampBaseSettings
}

export interface ArcBase {
  solid: Manifold
  lampCentreY: number
}

// A base for an arc: a disc cut straight at the back and the sides, with an annular-sector groove
// for the picture's lower edge and the light recess just behind the middle of the arc.
export function buildArcBase(s: Solids, input: ArcBaseInput): ArcBase {
  const { outerRadiusMm: Ro, innerRadiusMm: Ri, halfAngleRad: half, cfg } = input
  const g = GROOVE_HALF_PLAY_MM
  const gw = GROOVE_HALF_WIDTH_PLAY_MM
  const rim = cfg.baseRimMm
  const top = cfg.baseHeightMm
  const lampR = cfg.lampDiameterMm / 2
  const Rm = (Ro + Ri) / 2

  const baseRadius = Ro + g + rim
  const lampCentreY = -Math.max(0, Ri - g - 2.5 - lampR)
  const backY = lampCentreY + lampR + rim
  const sideHalf = Math.min(baseRadius, Ro * Math.sin(Math.min(half, Math.PI / 2)) + gw + rim)

  const disc = s.cylinder(0, 0, baseRadius, 0, top)
  const keep = s.box(-sideHalf, sideHalf, -baseRadius - 1, backY, -1, top + 1)
  const footprint = s.intersect(disc, keep)

  // Groove: annular sector from Ri - g to Ro + g, slightly wider than the picture.
  const halfGroove = Math.min(Math.PI - 0.05, half + gw / Rm)
  const steps = Math.max(24, Math.ceil((2 * halfGroove * Ro) / 1.0))
  const outer: [number, number][] = []
  const inner: [number, number][] = []
  for (let k = 0; k <= steps; k++) {
    const a = -halfGroove + (2 * halfGroove * k) / steps
    outer.push([(Ro + g) * Math.sin(a), -(Ro + g) * Math.cos(a)])
    inner.push([(Ri - g) * Math.sin(a), -(Ri - g) * Math.cos(a)])
  }
  const sector = s.prism([...outer, ...inner.reverse()], top - cfg.grooveDepthMm, top + 1)

  const solid = s.cut(footprint, [sector, ...lampCutters(s, cfg, 0, lampCentreY, backY)])
  return { solid, lampCentreY }
}

export interface FootInput {
  panelWidthMm: number
  panelThicknessMm: number
  baseHeightMm: number
  grooveDepthMm: number
  baseRimMm: number
}

// A simple standing foot for a flat panel: a block with a slot the panel's lower edge sits in.
export function buildFlatFoot(s: Solids, input: FootInput): Manifold {
  const g = GROOVE_HALF_PLAY_MM
  const gw = GROOVE_HALF_WIDTH_PLAY_MM
  const halfX = input.panelWidthMm / 2 + input.baseRimMm
  const halfY = input.panelThicknessMm / 2 + g + input.baseRimMm
  const block = s.box(-halfX, halfX, -halfY, halfY, 0, input.baseHeightMm)
  const slot = s.box(
    -(input.panelWidthMm / 2 + gw),
    input.panelWidthMm / 2 + gw,
    -(input.panelThicknessMm / 2 + g),
    input.panelThicknessMm / 2 + g,
    input.baseHeightMm - input.grooveDepthMm,
    input.baseHeightMm + 1
  )
  return s.subtract(block, slot)
}
