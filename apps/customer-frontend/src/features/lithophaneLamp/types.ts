// Contract shared by the Lithophane Lamp Creator UI, the generator worker and the shape builders.
// Everything here is plain data so it can cross the worker boundary.

import type { Message, PanelSlot, PartOutput } from './lithobox/core/types'

export type LampShapeId =
  | 'flat'
  | 'frame'
  | 'cylinder'
  | 'box'
  | 'arc'
  | 'polygon'
  | 'lampshade'
  | 'ball'
  | 'ornament'
  | 'heart'

export const LAMP_SHAPE_IDS: readonly LampShapeId[] = [
  'flat',
  'frame',
  'cylinder',
  'box',
  'arc',
  'polygon',
  'lampshade',
  'ball',
  'ornament',
  'heart',
]

export type ParamKind = 'number' | 'select' | 'toggle' | 'text'

export type ParamGroup = 'size' | 'lithophane' | 'base' | 'opening' | 'shape' | 'clearance' | 'internal'

export interface ParamOption {
  value: string
  label: string
}

interface ParamBase {
  key: string
  label: string
  group: ParamGroup
  help?: string
}

export interface NumberParam extends ParamBase {
  kind: 'number'
  unit: string
  min: number
  max: number
  step: number
  default: number
}

export interface SelectParam extends ParamBase {
  kind: 'select'
  options: ParamOption[]
  default: string
}

export interface ToggleParam extends ParamBase {
  kind: 'toggle'
  default: boolean
}

export interface TextParam extends ParamBase {
  kind: 'text'
  default: string
  maxLength: number
  multiline?: boolean
}

export type ParamDef = NumberParam | SelectParam | ToggleParam | TextParam

export type ParamValue = number | string | boolean
export type LampParams = Record<string, ParamValue>

export interface ShapeDefinition {
  id: LampShapeId
  label: string
  description: string
  // False until a generator exists for this shape. The UI shows 'being built'
  // and the worker answers NOT_IMPLEMENTED; no placeholder geometry is ever made.
  implemented: boolean
  params: ParamDef[]
}

// Normalised thickness grid built from the edited photo.
// Row-major, index = y * width + x, values 0..1:
// 0 = thinnest (brightest photo pixel, most light passes), 1 = thickest (darkest pixel).
// The shape builder maps it to millimetres with minThicknessMm / maxThicknessMm.
export interface ThicknessGrid {
  width: number
  height: number
  data: Float32Array
  // Pictures for the 2nd, 3rd... face of a lamp with several (a polygon's sides, a wrap's strips): more[0] is the
  // 2nd. A face without its own picture (null / missing) shows this grid's picture, the first.
  more?: (ThicknessGrid | null)[]
}

export type LampPartName = 'lithophane' | 'base' | 'lid' | 'frame' | 'shade' | 'loop' | 'lamp' | 'holder' | 'back' | 'text' | 'power'

// Triangle mesh in millimetres. Z is up. Counter-clockwise winding seen from outside.
export interface LampPart {
  name: LampPartName
  positions: Float32Array
  indices: Uint32Array
  colorHint: string
  // 'top' marks the round lithophane in the top ring (the viewer lights only the wall)
  tag?: string
}

export interface LampDimensions {
  widthMm: number
  depthMm: number
  heightMm: number
}

export interface LampResult {
  shapeId: LampShapeId
  parts: LampPart[]
  dimensionsMm: LampDimensions
  triangleCount: number
  warnings: string[]
  // Rotation about the X axis, in degrees, that puts a part into its print position (the export
  // module's partRotationXDeg). Parts are built in the assembled pose; a part that is missing here
  // prints as built. Spec: panels print upright (as built), a ring prints upside down (180), a frame
  // prints face down (90), a back plate prints lying on its back (-90).
  printRotationXDeg?: Partial<Record<LampPartName, number>>
  // Parts shown only in the 3D preview (the LED puck): never exported, ordered or counted.
  previewParts?: LampPart[]
  // Facts the viewer needs to show the photo lit from inside (cylinder only), in millimetres.
  lit?: LampLitInfo
  // The live preview of the cylinder lamp carries Lithobox own build (parts with matrices, slots, messages,
  // the settings it was built from) for its viewer.
  lithobox?: { parts: PartOutput[]; slots: PanelSlot[]; warnings: Message[]; info: Message[]; params: Record<string, ParamValue> }
}

// Derived from Lithobox Creator's lamp view (AGPL-3.0-or-later); see LICENSE-AGPL.md.
export interface LampLitInfo {
  kind: 'cylinder'
  innerRadiusMm: number
  thicknessMm: number
  minThicknessMm: number
  zBottomMm: number
  zTopMm: number
  marginMm: number
  // Where the light is (on the axis).
  lampZMm: number
  pictureCount: number
}

export interface GenerateContext {
  shapeId: LampShapeId
  params: LampParams
  thickness: ThicknessGrid
  onProgress: (fraction: number, label: string) => void
  isCancelled: () => boolean
}

export type GenerateFn = (ctx: GenerateContext) => Promise<LampResult> | LampResult

export type GenerateErrorCode =
  | 'NOT_IMPLEMENTED'
  | 'CANCELLED'
  | 'INVALID_PARAMS'
  | 'GENERATION_FAILED'

export interface GenerateRequestMessage {
  type: 'generate'
  id: number
  shapeId: LampShapeId
  params: LampParams
  thickness: ThicknessGrid
}

export interface CancelRequestMessage {
  type: 'cancel'
  id: number
}

export type WorkerRequest = GenerateRequestMessage | CancelRequestMessage

export interface ProgressMessage {
  type: 'progress'
  id: number
  fraction: number
  label: string
}

export interface ResultMessage {
  type: 'result'
  id: number
  result: LampResult
}

export interface ErrorMessage {
  type: 'error'
  id: number
  code: GenerateErrorCode
  message: string
}

export type WorkerResponse = ProgressMessage | ResultMessage | ErrorMessage

// Photo adjustments owned by the page (see engine/imagePipeline.ts).
export type CropAspect = 'free' | '1:1' | '4:3' | '3:4' | '16:9' | '9:16'

export interface ImageTransform {
  rotationDeg: number // any angle; 90 degree steps plus a fine adjustment
  flipH: boolean
  flipV: boolean
  zoom: number // 0.5 .. 4
  panX: number // -100 .. 100, percent of half the output width
  panY: number // -100 .. 100, percent of half the output height
  cropAspect: CropAspect
}

export interface ToneSettings {
  brightness: number // -100 .. 100
  contrast: number // -100 .. 100
  exposureStops: number // -3 .. 3, in photographic stops
  gamma: number // 0.3 .. 3
  invert: boolean
}
