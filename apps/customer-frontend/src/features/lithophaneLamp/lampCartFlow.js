// The Lithophane Lamp Creator's "Add to cart" sequence as a plain async function with injected
// dependencies, so the ordering, the mesh policy and every failure path can be tested in node.
// The React hook (hooks/useAddLampToCart.js) only adds state on top of it.
//
// Sequence: check mesh policy (nothing is sent when blocked) -> export STL files -> create the
// design -> upload panel / base / cap -> upload preview (never fatal) -> add to the existing cart.
// The customer's photo is never uploaded: the design is identified by lamp.imageDigest.
import {
  CLIENT_MAX_BASE_STL_BYTES,
  CLIENT_MAX_PANEL_STL_BYTES,
  checkStlSize,
} from '../photoLampStudio/photoLampRules.js'
import { buildMeshValidationPayload, meshOrderPolicy } from '../photoLampStudio/photoLampOrder.js'
import { uploadPreviewNonFatal } from '../photoLampStudio/photoLampPreview.js'
import {
  LAMP_MAX_SOLID_VOLUME_CM3,
  LAMP_MIN_SOLID_VOLUME_CM3,
  buildLampCreateInput,
  buildLampDesignConfig,
  lampPartsVolumeCm3,
  mergeLampParts,
  partitionLampParts,
  templateIdForLampShape,
} from './lampOrder.js'

export const LAMP_PHASES = {
  idle: 'Add to cart',
  checking: 'Checking the 3D model...',
  'building-files': 'Building 3D files...',
  'creating-design': 'Creating design...',
  'uploading-panel': 'Uploading lamp...',
  'uploading-base': 'Uploading base...',
  'uploading-cap': 'Uploading lid and frame...',
  'uploading-preview': 'Uploading preview...',
  'adding-to-cart': 'Adding to cart...',
  done: 'Added to cart',
}

const noop = () => {}

/**
 * @param deps   { validate(partsByKey) -> report, buildStl(parts, {solidName}) -> Uint8Array,
 *                 sha256Hex(Uint8Array) -> Promise<string>, api: { createDesign, uploadPanel,
 *                 uploadBase, uploadCap, uploadPreview, addToCart }, toBlob(dataUrl) -> Blob,
 *                 setPhase?, onWarn? }
 * @param payload { shapeId, title, params, tone, transform, imageDigest, lighting, parts,
 *                  capturePreview?, meshAcknowledged?, quantity?, shippingMethod?, note?, generatorVersion? }
 */
export async function submitLampOrder(deps, payload) {
  const { validate, buildStl, sha256Hex, api, toBlob, setPhase = noop, onWarn = noop } = deps
  const {
    shapeId,
    title,
    params,
    tone,
    transform,
    imageDigest,
    lighting,
    parts,
    capturePreview,
    meshAcknowledged = false,
    quantity = 1,
    shippingMethod,
    note,
    generatorVersion,
  } = payload

  const templateId = templateIdForLampShape(shapeId)
  if (!/^[a-f0-9]{64}$/.test(String(imageDigest ?? ''))) {
    throw new Error('The edited photo is not ready yet. Please wait for the lamp to finish generating.')
  }

  // 1. Group the generated parts into the three files the existing order flow stores.
  setPhase('checking')
  const groups = partitionLampParts(parts)
  const panel = mergeLampParts(groups.panel, 'lithophane')
  const base = mergeLampParts(groups.base, 'base')
  const cap = mergeLampParts(groups.cap, 'lid')
  if (!panel) throw new Error('The lamp has no lithophane panel yet. Please wait for the 3D model to generate.')

  // 2. Real mesh check, never assumed. A blocked mesh stops here: nothing has been sent anywhere.
  const report = validate({ panel, base, cap })
  const policy = meshOrderPolicy(report)
  if (policy.blocked) throw new Error(policy.notice)
  if (policy.requiresAcknowledgement && !meshAcknowledged) {
    throw new Error('Please confirm the manual engineering review notice before ordering this lamp.')
  }

  const volumeCm3 = lampPartsVolumeCm3([panel])
  if (!(volumeCm3 >= LAMP_MIN_SOLID_VOLUME_CM3) || volumeCm3 > LAMP_MAX_SOLID_VOLUME_CM3) {
    throw new Error('The 3D model size could not be measured reliably. Please change a setting so the lamp regenerates, then try again.')
  }

  // 3. Export and size-check the files before creating anything on the server.
  setPhase('building-files')
  const panelBytes = buildStl([panel], { solidName: `Giftora Lamp - ${templateId}` })
  const panelProblem = checkStlSize(panelBytes.byteLength, { label: 'lamp', maxBytes: CLIENT_MAX_PANEL_STL_BYTES })
  if (panelProblem) throw new Error(panelProblem)

  let baseBytes = null
  if (base) {
    baseBytes = buildStl([base], { solidName: `Giftora Lamp Base - ${templateId}` })
    const problem = checkStlSize(baseBytes.byteLength, { label: 'base', maxBytes: CLIENT_MAX_BASE_STL_BYTES })
    if (problem) throw new Error(problem)
  }

  let capBytes = null
  if (cap) {
    capBytes = buildStl([cap], { solidName: `Giftora Lamp Cap - ${templateId}` })
    const problem = checkStlSize(capBytes.byteLength, { label: 'lid and frame', maxBytes: CLIENT_MAX_BASE_STL_BYTES })
    if (problem) {
      // The cap is optional for the order: skip it with a warning instead of failing the lamp.
      onWarn(problem)
      capBytes = null
    }
  }

  // 4. Create the design (no photo is referenced) and upload the files.
  setPhase('creating-design')
  const designConfig = buildLampDesignConfig({ shapeId, params, tone, transform, imageDigest, lighting, generatorVersion })
  const design = await api.createDesign(
    buildLampCreateInput({ title, shapeId, designConfig, meshValidation: buildMeshValidationPayload(report) })
  )
  const designId = design?.id
  if (!designId) throw new Error('Server did not return a valid design ID.')

  setPhase('uploading-panel')
  await api.uploadPanel(designId, new Blob([panelBytes], { type: 'application/octet-stream' }), await sha256Hex(panelBytes))

  if (baseBytes) {
    setPhase('uploading-base')
    await api.uploadBase(designId, new Blob([baseBytes], { type: 'application/octet-stream' }), await sha256Hex(baseBytes))
  }

  // The lid / frame file is part of the lamp but optional for the order: a failure is reported, not fatal.
  let capUploaded = false
  if (capBytes) {
    try {
      setPhase('uploading-cap')
      await api.uploadCap(designId, new Blob([capBytes], { type: 'application/octet-stream' }), await sha256Hex(capBytes))
      capUploaded = true
    } catch (err) {
      onWarn(`Lid and frame upload skipped: ${err?.message ?? err}`)
    }
  }

  // 5. Preview: attaches to the id the server returned (the existing record for a repeat order).
  setPhase('uploading-preview')
  const preview = await uploadPreviewNonFatal({
    designId,
    capturePreview,
    toBlob,
    upload: api.uploadPreview,
    onWarn,
  })

  // 6. The existing cart; the server recomputes the price from the stored volume.
  setPhase('adding-to-cart')
  const cartRes = await api.addToCart({ lithophaneDesignId: designId, quantity, shippingMethod, note })
  setPhase('done')
  return { designId, cart: cartRes?.cart, capUploaded, previewUploaded: preview.uploaded, meshStatus: policy.status }
}
