import useScrollActivePill from '../hooks/useScrollActivePill'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Button from '../components/ui/Button'
import { LAMP_ENABLED_SHAPES } from '../config/features'
import api from '../services/api'
import { useAuth } from '../features/auth/useAuth'
import { fetchPhotoLampOptions } from '../features/photoLampStudio/api/photoLampDesignApi.js'
import { CLIENT_MAX_PANEL_STL_BYTES, PHONE_MAX_PANEL_STL_BYTES } from '../features/photoLampStudio/photoLampRules.js'
import { meshOrderPolicy } from '../features/photoLampStudio/photoLampOrder.js'
import { getShapeDefinition } from '../features/lithophaneLamp/shapes/registry'
import { defaultParams, resolveParams } from '../features/lithophaneLamp/engine/params'
import { DEFAULT_TONE } from '../features/lithophaneLamp/engine/tone'
import {
  DEFAULT_TRANSFORM,
  PhotoLoadError,
  buildThicknessSource,
  renderTonePreview,
  loadPhotoFile,
} from '../features/lithophaneLamp/engine/browserImage'
import {
  FullGenerateError,
  PREVIEW_SAMPLE_WIDTH,
  QUALITY_LABELS,
  livePreviewParams,
  normalizeExportQuality,
} from '../features/lithophaneLamp/engine/exportRun'
import { buildBinaryStl, buildPartStlZip, buildThreeMf, downloadBytes } from '../features/lithophaneLamp/engine/export'
import { useLampGenerator } from '../features/lithophaneLamp/hooks/useLampGenerator'
import { gridWithFaces, useFullLamp } from '../features/lithophaneLamp/hooks/useFullLamp'
import { PHASE_LABELS, useAddLampToCart } from '../features/lithophaneLamp/hooks/useAddLampToCart'
import SidePictures from '../features/lithophaneLamp/components/SidePictures'
import { estimatePanelBytes } from '../features/lithophaneLamp/engine/panelEstimate'
import {
  buildLampDesignConfig,
  computeImageDigest,
  estimateLampUnitPriceCents,
  lampPartsVolumeCm3,
  partitionLampParts,
} from '../features/lithophaneLamp/lampOrder.js'
import {
  checkLampParts,
  exportDecision,
  lampFilename,
  partStatusList,
  readableLampError,
} from '../features/lithophaneLamp/lampExport.js'
import { clearLampDraft, loadLampDraft, saveLampDraft } from '../features/lithophaneLamp/lampDraft.js'
import ShapePicker from '../features/lithophaneLamp/components/ShapePicker'
import UploadPanel from '../features/lithophaneLamp/components/UploadPanel'
import ImageEditor from '../features/lithophaneLamp/components/ImageEditor'
import ParamForm from '../features/lithophaneLamp/components/ParamForm'
import Preview3D from '../features/lithophaneLamp/components/Preview3D'
import CylinderStudio from '../features/lithophaneLamp/components/CylinderStudio'
import ResultsPanel from '../features/lithophaneLamp/components/ResultsPanel'
import { SelectField } from '../features/lithophaneLamp/components/controls'
import DraftControlsBar from '../components/customiser/DraftControlsBar'
import LampFactsCard from '../components/customiser/LampFactsCard'
import { useDraftPersistence } from '../features/customizerDraft/useDraftPersistence'
import { buildLampDraftData, sanitizeLampDraft } from '../features/lithophaneLamp/lampDraftData.js'

const LOGIN_RETURN_PATH = '/lithophane-lamp'
const DRAFT_PHOTO_MAX_SIDE = 1400
const LIVE_WAIT_MS = 5000

// Detail choices for the file that is downloaded or ordered. The live preview is always light.
const FILE_DETAIL_OPTIONS = ['fine', 'normal', 'draft'].map((value) => ({ value, label: QUALITY_LABELS[value] }))

let photoCounter = 0

// A touch screen that is small, or a device that reports little memory: the order file is kept small there.
function isPhone() {
  try {
    const small = Math.min(window.screen?.width || 9999, window.screen?.height || 9999) < 700
    const touch = (navigator.maxTouchPoints || 0) > 0
    const lowMemory = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4
    return (touch && small) || lowMemory
  } catch {
    return false
  }
}

function sessionStore() {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

// Before the customer adds a photo the preview still shows the lamp, with a plain sample picture
// (a plain white one). It is only for looking at the lamp: orders and downloads still need a real photo.
function samplePreviewGrid() {
  try {
    const c = document.createElement('canvas')
    c.width = 240
    c.height = 320
    const ctx = c.getContext('2d')
    if (!ctx) return null
    // an all-white picture is the thinnest wall: the lamp looks like clear glass, as Lithobox shows it
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 240, 320)
    const sample = { name: 'sample', originalWidth: 240, originalHeight: 320, source: c }
    return buildThicknessSource(sample, { ...DEFAULT_TRANSFORM }, { ...DEFAULT_TONE }, PREVIEW_SAMPLE_WIDTH).grid
  } catch {
    return null
  }
}

// A small JPEG copy of the working photo, kept only in this tab while the customer signs in.
function photoToDraft(photo, maxSide = DRAFT_PHOTO_MAX_SIDE, quality = 0.85) {
  try {
    const src = photo.source
    const scale = Math.min(1, maxSide / Math.max(src.width, src.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(src.width * scale))
    canvas.height = Math.max(1, Math.round(src.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    // JPEG has no transparency: a transparent PNG would otherwise come back black.
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height)
    return { name: photo.name, dataUrl: canvas.toDataURL('image/jpeg', quality) }
  } catch {
    return null
  }
}

// The small copy kept in the saved draft: the usual one, a smaller one if that is too big for the draft, else none.
function photoForSavedDraft(photo) {
  for (const [side, q] of [[DRAFT_PHOTO_MAX_SIDE, 0.85], [1000, 0.75], [700, 0.7]]) {
    const copy = photoToDraft(photo, side, q)
    if (copy && buildLampDraftData({ shapeId: 'x', photo: copy }).photo) return copy
  }
  return null
}

function shippingValue(method) {
  return String(method?.id ?? method?.code ?? method?.name ?? '')
}

function shippingLabel(method) {
  const raw = Number(method?.rate ?? method?.priceCents ?? method?.feeCents ?? 0)
  const fee = !Number.isFinite(raw) || raw <= 0 ? 0 : raw > 500 ? Math.round(raw / 100) : Math.round(raw)
  return `${method?.name ?? 'Delivery'} (${fee === 0 ? 'FREE' : `₹${fee}`})`
}

const rupees = (cents) => `₹${Math.round(cents / 100).toLocaleString('en-IN')}`

export default function LithophaneLampCreator() {
  useScrollActivePill()
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()

  const [shapeId, setShapeIdRaw] = useState(LAMP_ENABLED_SHAPES[0])
  // A saved draft or project file may name a shape that is not launched yet: use the first launched one.
  const setShapeId = (id) => setShapeIdRaw(LAMP_ENABLED_SHAPES.includes(id) ? id : LAMP_ENABLED_SHAPES[0])
  const [params, setParams] = useState(() => defaultParams(LAMP_ENABLED_SHAPES[0]))
  const [photo, setPhoto] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [transform, setTransform] = useState({ ...DEFAULT_TRANSFORM })
  const [tone, setTone] = useState({ ...DEFAULT_TONE })
  const [grid, setGrid] = useState(null)
  // several faces (a polygon's sides, a round lamp's pictures): the same photo on each, or a picture of its own
  const [sideMode, setSideMode] = useState('same')
  const [extras, setExtras] = useState([])

  const [previewReport, setPreviewReport] = useState(null)
  const [downloadBusy, setDownloadBusy] = useState(null)
  const [downloadMessage, setDownloadMessage] = useState('')
  const [downloadError, setDownloadError] = useState('')

  const [quantity, setQuantity] = useState(1)
  const [note, setNote] = useState('')
  const [ack, setAck] = useState(false)
  const [orderError, setOrderError] = useState('')
  const [shippingOptions, setShippingOptions] = useState([])
  const [shippingId, setShippingId] = useState('')
  const [priceOptions, setPriceOptions] = useState(null)

  const previewRef = useRef(null)
  // the small photo copy for the saved draft, made once per photo (not on every edit)
  const [photoCopy, setPhotoCopy] = useState(null)

  const shape = getShapeDefinition(shapeId)
  const resolved = useMemo(() => resolveParams(shapeId, params).params, [shapeId, params])
  const sideCount =
    shapeId === 'polygon'
      ? Math.max(1, Number(resolved.sides) || 6)
      : shapeId === 'cylinder'
        ? Math.max(1, Math.min(4, Number(resolved.pictureCount) || 1))
        : 1
  const extraPhotos = useMemo(
    () => (sideMode === 'different' && sideCount > 1 ? Array.from({ length: sideCount - 1 }, (_, i) => extras[i] ?? null) : []),
    [sideMode, sideCount, extras]
  )
  const wantedQuality = normalizeExportQuality(resolved.quality)

  // The live preview: the same lamp at the light preview detail. Its settings only change when the
  // lamp itself changes, not when only the file-detail choice does.
  const liveKey = JSON.stringify(livePreviewParams(resolved))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const liveParams = useMemo(() => livePreviewParams(resolved), [liveKey])

  const handleShape = useCallback((id) => {
    if (!LAMP_ENABLED_SHAPES.includes(id)) return
    setShapeId(id)
    setParams(defaultParams(id))
  }, [])

  const handleFile = useCallback(async (file) => {
    if (!file) return
    setUploading(true)
    setUploadError('')
    try {
      const loaded = await loadPhotoFile(file)
      setPhoto({ ...loaded, id: ++photoCounter })
      setTransform({ ...DEFAULT_TRANSFORM })
    } catch (err) {
      setUploadError(err instanceof PhotoLoadError ? err.message : 'We could not use that photo. Please try another one.')
    } finally {
      setUploading(false)
    }
  }, [])

  // Take the photo away again: the lamp goes back to the sample picture, and the other sides' pictures go with it.
  const removePhoto = useCallback(() => {
    setPhoto(null)
    setExtras([])
    setSideMode('same')
    setTransform({ ...DEFAULT_TRANSFORM })
    setUploadError('')
  }, [])

  const handleFaceFile = useCallback(async (index, file) => {
    if (!file) return
    setUploading(true)
    setUploadError('')
    try {
      const loaded = await loadPhotoFile(file)
      setExtras((prev) => {
        const next = [...prev]
        next[index] = { ...loaded, id: ++photoCounter }
        return next
      })
    } catch (err) {
      setUploadError(err instanceof PhotoLoadError ? err.message : 'We could not use that photo. Please try another one.')
    } finally {
      setUploading(false)
    }
  }, [])
  const clearFace = useCallback((index) => setExtras((prev) => prev.map((e, i) => (i === index ? null : e))), [])

  useEffect(() => {
    if (!photo) {
      setPhotoCopy(null)
      return undefined
    }
    const handle = setTimeout(() => setPhotoCopy(photoForSavedDraft(photo)), 300)
    return () => clearTimeout(handle)
  }, [photo])

  // ---- The saved draft (this browser, 7 days; the photo copy only when small enough) ---------------
  const draftSize = [resolved.diameterMm ?? resolved.panelWidth, resolved.heightMm ?? resolved.panelHeight].filter((v) => v != null)
  const draftTitle = draftSize.length ? `${shape.label} ${draftSize.join(" x ")} mm` : shape.label
  const draftData = useMemo(
    () => buildLampDraftData({ shapeId, params: resolved, tone, transform, photo: photoCopy, title: draftTitle }),
    [shapeId, resolved, tone, transform, photoCopy, draftTitle]
  )
  const draftDataNoPhoto = useMemo(() => ({ ...draftData, photo: null }), [draftData])
  const draft = useDraftPersistence({
    productType: 'lamp',
    currentData: draftData,
    fallbackData: draftDataNoPhoto,
    sanitizeFn: (data) => sanitizeLampDraft(data, LAMP_ENABLED_SHAPES),
  })

  const restoreDraft = () => {
    const d = draft.getRestoredData()
    if (!d) return
    setShapeIdRaw(d.shapeId)
    setParams({ ...defaultParams(d.shapeId), ...d.params })
    setTone({ ...DEFAULT_TONE, ...(d.tone || {}) })
    setTransform({ ...DEFAULT_TRANSFORM, ...(d.transform || {}) })
    setUploadError('')
    if (d.photo) {
      fetch(d.photo.dataUrl)
        .then((r) => r.blob())
        .then((blob) => loadPhotoFile(new File([blob], d.photo.name, { type: blob.type })))
        .then((loaded) => {
          setPhoto({ ...loaded, id: ++photoCounter })
          setTransform({ ...DEFAULT_TRANSFORM, ...(d.transform || {}) })
        })
        .catch(() => setUploadError('Your photo could not be restored. Please add it again.'))
    } else {
      setPhoto(null)
    }
  }

  // Give the lamp back after sign-in. The photo is restored from this tab only; nothing was uploaded.
  useEffect(() => {
    const draft = loadLampDraft(sessionStore())
    if (!draft) return undefined
    let cancelled = false
    clearLampDraft(sessionStore())
    const draftShape = LAMP_ENABLED_SHAPES.includes(draft.shapeId) ? draft.shapeId : LAMP_ENABLED_SHAPES[0]
    setShapeId(draftShape)
    setParams({ ...defaultParams(draftShape), ...(draftShape === draft.shapeId ? draft.params : {}) })
    if (draft.tone) setTone({ ...DEFAULT_TONE, ...draft.tone })
    if (draft.transform) setTransform({ ...DEFAULT_TRANSFORM, ...draft.transform })
    if (draft.photo) {
      fetch(draft.photo.dataUrl)
        .then((r) => r.blob())
        .then((blob) => loadPhotoFile(new File([blob], draft.photo.name, { type: blob.type })))
        .then((loaded) => {
          if (cancelled) return
          setPhoto({ ...loaded, id: ++photoCounter })
          if (draft.transform) setTransform({ ...DEFAULT_TRANSFORM, ...draft.transform })
        })
        .catch(() => {
          if (!cancelled) setUploadError('Your photo could not be restored. Please add it again.')
        })
    }
    return () => {
      cancelled = true
    }
  }, [])

  // Rebuild the (small) preview grid when the photo or its edits change.
  useEffect(() => {
    if (!photo) {
      setGrid(samplePreviewGrid())
      return undefined
    }
    const handle = setTimeout(() => {
      try {
        setGrid(gridWithFaces(photo, transform, tone, extraPhotos, PREVIEW_SAMPLE_WIDTH))
      } catch {
        setUploadError('Your browser could not process that photo.')
      }
    }, 150)
    return () => clearTimeout(handle)
  }, [photo, transform, tone, extraPhotos])

  const gen = useLampGenerator(shapeId, liveParams, grid, Boolean(grid))
  const genRef = useRef(gen)
  genRef.current = gen

  const full = useFullLamp({ photo, transform, tone, extras: extraPhotos })
  const fullBuild = full.current({ shapeId, params: resolved, wantedQuality })

  // The real 3D check of the light preview, shortly after it settles (kept off the typing path).
  useEffect(() => {
    if (!gen.result || gen.status !== 'ready') {
      setPreviewReport(null)
      return undefined
    }
    const handle = setTimeout(() => {
      try {
        setPreviewReport(checkLampParts(gen.result.parts))
      } catch {
        setPreviewReport(null)
      }
    }, 400)
    return () => clearTimeout(handle)
  }, [gen.result, gen.status])

  const fullReport = useMemo(() => (fullBuild ? checkLampParts(fullBuild.result.parts) : null), [fullBuild])
  const report = fullReport ?? previewReport
  const decision = exportDecision(report?.status)
  const orderPolicy = report ? meshOrderPolicy(report) : null

  // Prices: the same formula as the server, using its live settings when they load.
  useEffect(() => {
    let cancelled = false
    fetchPhotoLampOptions()
      .then((opts) => {
        if (!cancelled) setPriceOptions(opts ?? null)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    api
      .get('/settings/customizer/shipping')
      .then((res) => {
        if (cancelled) return
        const methods = Array.isArray(res.data?.methods) ? res.data.methods : []
        setShippingOptions(methods)
        if (methods.length > 0) setShippingId((current) => current || shippingValue(methods[0]))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const volumeSource = fullBuild?.result ?? gen.result
  const volumeCm3 = useMemo(
    () => (volumeSource ? lampPartsVolumeCm3(partitionLampParts(volumeSource.parts).panel) : 0),
    [volumeSource]
  )
  const unitPriceCents = useMemo(() => {
    if (!(volumeCm3 >= 1)) return null
    try {
      return estimateLampUnitPriceCents({
        shapeId,
        solidVolumeCm3: volumeCm3,
        designConfig: buildLampDesignConfig({ shapeId, params: resolved, tone, transform, lighting: { puckType: 'warm_white' } }),
        options: priceOptions,
      })
    } catch {
      return null
    }
  }, [shapeId, volumeCm3, resolved, tone, transform, priceOptions])

  const addLamp = useAddLampToCart()

  // Anything the customer changes makes an earlier "added" message and order error stale.
  useEffect(() => {
    addLamp.clearAdded()
    setOrderError('')
    setAck(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapeId, params, photo, transform, tone, quantity])

  const reset = () => {
    setShapeId('flat')
    setParams(defaultParams('flat'))
    setPhoto(null)
    setUploadError('')
    setTransform({ ...DEFAULT_TRANSFORM })
    setTone({ ...DEFAULT_TONE })
    setDownloadMessage('')
    setDownloadError('')
    setQuantity(1)
    setNote('')
  }

  const liveReady = Boolean(photo && gen.result && gen.status === 'ready')

  // ---- Downloads -------------------------------------------------------------------------------

  const runDownload = async (kind, partName) => {
    if (downloadBusy) return
    setDownloadBusy(kind)
    setDownloadError('')
    setDownloadMessage('')
    try {
      const built = await full.generate({ shapeId, params: resolved, wantedQuality })
      const builtReport = checkLampParts(built.result.parts)
      const verdict = exportDecision(builtReport.status)
      if (!verdict.allowed) {
        setDownloadMessage(verdict.notice)
        return
      }
      const lamp = built.result
      let bytes
      let mime
      let ext
      if (kind === 'part') {
        // one part of the lamp as its own STL (the cylinder screen's part buttons)
        const one = lamp.parts.filter((p) => p.name === partName)
        if (one.length === 0) throw new Error('That part is not in this lamp.')
        bytes = buildBinaryStl(one, { solidName: `Giftora Lamp - ${shape.label} - ${partName}` })
        mime = 'model/stl'
        ext = 'stl'
      } else if (kind === 'stl') {
        if (lamp.parts.length === 1) {
          bytes = buildBinaryStl(lamp.parts, { solidName: `Giftora Lamp - ${shape.label}` })
          mime = 'model/stl'
          ext = 'stl'
        } else {
          const stem = lampFilename(shapeId, lamp.dimensionsMm, verdict.suffix, 'stl').replace(/\.stl$/, '')
          bytes = buildPartStlZip(lamp.parts, stem)
          mime = 'application/zip'
          ext = 'zip'
        }
      } else {
        bytes = await buildThreeMf(lamp, {
          title: `Giftora ${shape.label}`,
          designer: 'Giftora',
          partRotationXDeg: lamp.printRotationXDeg,
        })
        mime = 'model/3mf'
        ext = '3mf'
      }
      const fileName = lampFilename(shapeId, lamp.dimensionsMm, verdict.suffix, ext)
      downloadBytes(bytes, kind === 'part' ? fileName.replace(/\.stl$/,`-${partName}.stl`) : fileName, mime)
      setDownloadMessage([built.note, verdict.notice, 'Your file has been downloaded.'].filter(Boolean).join(' '))
    } catch (err) {
      if (!(err instanceof FullGenerateError && err.code === 'CANCELLED')) {
        setDownloadError(readableLampError(err, 'The file could not be built. Please try again.'))
      }
    } finally {
      setDownloadBusy(null)
    }
  }

  let downloadReason = ''
  if (!photo) downloadReason = 'Add a photo to build your lamp first.'
  else if (!liveReady) downloadReason = 'Wait for your lamp to finish building.'
  else if (!report) downloadReason = 'Your lamp is still being checked. One moment.'
  else if (!decision.allowed) downloadReason = decision.notice
  const downloadEnabled = liveReady && Boolean(report) && decision.allowed

  // ---- Order -------------------------------------------------------------------------------------

  const waitForLivePreview = () =>
    new Promise((resolve) => {
      const started = Date.now()
      const tick = () => {
        const g = genRef.current
        if ((g.status === 'ready' && g.result) || Date.now() - started > LIVE_WAIT_MS) resolve()
        else setTimeout(tick, 100)
      }
      tick()
    })

  const handleAddToCart = async () => {
    setOrderError('')
    if (!isAuthenticated) {
      saveLampDraft(sessionStore(), {
        shapeId,
        params: resolved,
        tone,
        transform,
        photo: photo ? photoToDraft(photo) : null,
      })
      navigate('/login', { state: { from: LOGIN_RETURN_PATH } })
      return
    }
    try {
      await waitForLivePreview()
      const built = await full.generate({
        shapeId,
        params: resolved,
        wantedQuality,
        maxPanelBytes: isPhone() ? PHONE_MAX_PANEL_STL_BYTES : CLIENT_MAX_PANEL_STL_BYTES,
        // skip a file detail that is known to be over the order size limit instead of building it first
        estimateBytes: (quality) => estimatePanelBytes(genRef.current?.result?.lithobox, quality),
      })
      const imageDigest = await computeImageDigest(built.grid)
      await addLamp.addToCart({
        shapeId,
        title: shape.label,
        params: built.params,
        tone,
        transform,
        imageDigest,
        lighting: { puckType: 'warm_white' },
        parts: built.result.parts,
        // The cart picture: the 3D view when it can be read. If the browser has dropped the 3D view (a phone short of
        // memory) or it comes back empty, a picture of the customer's photo as the lamp will show it.
        capturePreview: () => {
          try {
            const shot = previewRef.current?.capturePreview?.()
            if (shot && shot.length > 3000) return shot
          } catch {
            /* fall back to the photo below */
          }
          try {
            if (!photo) return null
            const canvas = document.createElement('canvas')
            renderTonePreview(photo, transform, tone, canvas, 640)
            return canvas.toDataURL('image/png')
          } catch {
            return null
          }
        },
        meshAcknowledged: ack,
        quantity,
        shippingMethod: shippingId || undefined,
        note: note.trim() || undefined,
      })
      clearLampDraft(sessionStore())
    } catch (err) {
      // The cart hook already put its own message in addLamp.error; anything else is shown here.
      if (!(err instanceof FullGenerateError && err.code === 'CANCELLED')) {
        setOrderError(readableLampError(err, 'We could not add this lamp to your cart. Please try again.'))
      }
    }
  }

  let orderReason = ''
  if (!photo) orderReason = 'Add a photo to build your lamp first.'
  else if (!liveReady) orderReason = 'Wait for your lamp to finish building.'
  else if (!report) orderReason = 'Your lamp is still being checked. One moment.'
  else if (orderPolicy?.blocked) orderReason = orderPolicy.notice
  else if (orderPolicy?.requiresAcknowledgement && !ack) orderReason = 'Please confirm the review notice below.'
  const orderEnabled =
    liveReady && Boolean(report) && !orderPolicy?.blocked && !(orderPolicy?.requiresAcknowledgement && !ack) && !downloadBusy

  const shippingChoices = shippingOptions.map((m) => ({ value: shippingValue(m), label: shippingLabel(m) }))

  let message = null
  if (!photo) message = 'Add a photo to see your lamp.'
  else if (!shape.implemented) message = 'This shape is being built. It will appear here when it is ready.'
  else if (!gen.result && gen.status === 'generating') message = 'Building your lamp…'

  const results = (
    <ResultsPanel
      shape={shape}
      status={gen.status}
      progress={gen.progress}
      result={gen.result}
      error={gen.error && gen.error.code !== 'NOT_IMPLEMENTED' ? gen.error : null}
      photo={photo}
      check={{
        parts: partStatusList(report),
        source: fullReport ? 'file' : previewReport ? 'preview' : null,
      }}
      download={{
        busy: downloadBusy,
        progress: full.progress,
        enabled: downloadEnabled,
        reason: downloadReason,
        message: downloadMessage,
        error: downloadError,
        onStl: () => runDownload('stl'),
        on3mf: () => runDownload('3mf'),
      }}
      order={{
        quantity,
        onQuantity: setQuantity,
        unitPriceLabel: unitPriceCents != null ? rupees(unitPriceCents) : null,
        totalLabel: unitPriceCents != null ? rupees(unitPriceCents * quantity) : null,
        shippingOptions: shippingChoices,
        shippingValue: shippingId,
        onShipping: setShippingId,
        note,
        onNote: setNote,
        notice: orderPolicy?.notice && !orderPolicy.blocked ? orderPolicy.notice : null,
        requiresAck: Boolean(orderPolicy?.requiresAcknowledgement),
        ack,
        onAck: setAck,
        added: addLamp.added,
        error: addLamp.error || orderError || null,
        enabled: orderEnabled,
        reason: orderReason,
        // the full-detail lamp file is built first (it can take a while): show it, so the button never looks idle
        busy: addLamp.busy || Boolean(downloadBusy) || full.status === 'generating',
        phaseLabel:
          full.status === 'generating'
            ? `Building your lamp file… ${Math.round((full.progress || 0) * 100)}%`
            : downloadBusy
              ? 'Building the file…'
              : PHASE_LABELS[addLamp.phase] || 'Adding to cart...',
        signedIn: isAuthenticated,
        onAdd: handleAddToCart,
      }}
    />
  )

  const fileDetailField = (
    <SelectField
      id="lamp-file-detail"
      label="Detail of your lamp file"
      value={wantedQuality}
      options={FILE_DETAIL_OPTIONS}
      onChange={(value) => setParams({ ...params, quality: value })}
    />
  )

  const saveProject = () => {
    const blob = new Blob([JSON.stringify({ giftoraLampProject: 1, shapeId, params: resolved, tone, transform, photo: photo ? photoToDraft(photo) : null })], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'giftora-lamp-project.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const openProject = async (file) => {
    try {
      const data = JSON.parse(await file.text())
      if (data?.giftoraLampProject !== 1 || typeof data.shapeId !== 'string') throw new Error('bad')
      const projectShape = LAMP_ENABLED_SHAPES.includes(data.shapeId) ? data.shapeId : LAMP_ENABLED_SHAPES[0]
      setShapeId(projectShape)
      setParams({ ...defaultParams(projectShape), ...(projectShape === data.shapeId ? data.params || {} : {}) })
      if (data.tone) setTone({ ...DEFAULT_TONE, ...data.tone })
      if (data.transform) setTransform({ ...DEFAULT_TRANSFORM, ...data.transform })
      if (data.photo?.dataUrl) {
        const blob = await (await fetch(data.photo.dataUrl)).blob()
        const loaded = await loadPhotoFile(new File([blob], data.photo.name || 'photo.jpg', { type: blob.type }))
        setPhoto({ ...loaded, id: ++photoCounter })
        if (data.transform) setTransform({ ...DEFAULT_TRANSFORM, ...data.transform })
      }
    } catch {
      setUploadError('That is not a Giftora lamp project file.')
    }
  }

  if (LAMP_ENABLED_SHAPES.includes(shapeId)) {
    const building = gen.status === 'generating'
    const failed = Boolean(gen.error && gen.error.code !== 'NOT_IMPLEMENTED')
    return (
      <div className="mx-auto max-w-[1800px] px-10 max-[1040px]:px-7 max-[760px]:px-[18px] py-5">
        {/* Studio switcher pills */}
        <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
          <Link
            to="/3d-customisation"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-alt px-4 text-[13px] font-semibold text-muted hover:text-accent hover:border-accent transition-colors"
          >
            ← 3D Studios Hub
          </Link>
          <Link
            to="/customise"
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2L2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
            Name Keychain
          </Link>
          <Link
            to="/customise/nameplate"
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M7 8h10M7 12h10M7 16h6" />
            </svg>
            Nameplate
          </Link>
          <Link
            to="/customise/qr-stand"
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 text-[13px] font-medium text-muted hover:border-accent hover:text-accent transition-colors"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
            </svg>
            QR Stand
          </Link>
          <span data-active-pill className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border-2 border-accent bg-accent/10 px-4 text-[13px] font-semibold text-accent">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="5" />
              <line x1="12" y1="1" x2="12" y2="3" />
              <line x1="12" y1="21" x2="12" y2="23" />
              <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
              <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
              <line x1="1" y1="12" x2="3" y2="12" />
              <line x1="21" y1="12" x2="23" y2="12" />
              <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
              <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
            </svg>
            Lithophane Lamp
          </span>
        </div>


        <div className="mb-4 flex items-center justify-between">
          <Link to="/products" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:text-accent">
            ← Browse products
          </Link>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setParams(defaultParams(shapeId))} title="Reset all settings">
              Reset
            </Button>
            <Link to="/cart">
              <Button variant="secondary" size="sm" title="View your cart">
                Cart
              </Button>
            </Link>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line pb-2">
          <div className="min-w-0 max-w-full">
            <h1 className="m-0 whitespace-nowrap font-display text-[26px] font-semibold leading-tight text-ink max-[760px]:text-[clamp(17px,5.4vw,22px)]">
              Design Your Lithophane Lamp
            </h1>
            <p className="mt-1 font-sans text-[13px] text-muted">Turn a photo into a glowing 3D lamp. Your photo stays in your browser.</p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
              failed ? 'bg-[#fde8e4] text-[#9a2b1a]' : building ? 'bg-[#fdf3d9] text-[#7a5a0c]' : 'bg-[#e3f4ea] text-[#17683f]'
            }`}
            data-testid="lamp-status"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${failed ? 'bg-[#9a2b1a]' : building ? 'bg-[#7a5a0c]' : 'bg-[#17683f]'}`} />
            {failed ? 'Needs attention' : building ? 'Building' : 'Preview ready'}
          </span>
        </div>

        <CylinderStudio
            key={shapeId}
            shapeId={shapeId}
            previewRef={previewRef}
            previewProps={{ result: gen.result, message, params: resolved, grid: photo ? grid : null }}
            params={resolved}
            setParams={setParams}
            onShape={handleShape}
            onReset={() => setParams(defaultParams(shapeId))}
            photo={photo}
            uploading={uploading}
            uploadError={uploadError}
            onFile={handleFile}
            onRemovePhoto={removePhoto}
            extraPictures={
              photo ? (
                <SidePictures
                  shapeId={shapeId}
                  count={sideCount}
                  mode={sideMode}
                  onMode={setSideMode}
                  extras={extras}
                  busy={uploading}
                  onFile={handleFaceFile}
                  onClear={clearFace}
                  onCount={(n) => setParams((p) => ({ ...p, pictureCount: n }))}
                />
              ) : null
            }
            transform={transform}
            tone={tone}
            setTransform={setTransform}
            setTone={setTone}
            building={gen.status === 'generating'}
            error={gen.error && gen.error.code !== 'NOT_IMPLEMENTED' ? gen.error.message : null}
            cartHref="#lamp-order"
            onSave={saveProject}
            onOpen={openProject}
            download={{
              enabled: downloadEnabled,
              busy: downloadBusy,
              reason: downloadReason,
              message: downloadMessage,
              error: downloadError,
              onStl: () => runDownload('stl'),
              on3mf: () => runDownload('3mf'),
              onPart: (name) => runDownload('part', name),
            }}
          />
        <div className="mx-auto mt-6 max-w-[900px] space-y-5">
          <DraftControlsBar
            hasDraft={draft.hasDraft}
            savedAt={draft.savedAt}
            saveStatus={draft.saveStatus}
            onSave={draft.saveDraft}
            onRestore={restoreDraft}
            onDelete={draft.deleteDraft}
            productLabel="Lithophane Lamp"
          />
          <LampFactsCard />
        </div>
        <div id="lamp-order" className="mx-auto mt-5 max-w-[900px]">{results}</div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[1800px] px-10 py-5 max-[1040px]:px-7 max-[760px]:px-[18px]">
      <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
        <Link
          to="/3d-customisation"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-alt px-4 text-[13px] font-semibold text-muted transition-colors hover:border-accent hover:text-accent"
        >
          ← 3D Studios Hub
        </Link>
        <span data-active-pill className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border-2 border-accent bg-accent/10 px-4 text-[13px] font-semibold text-accent">
          Lithophane Lamp Creator
        </span>
      </div>

      <div className="mb-4 flex items-center justify-between">
        <Link to="/products" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:text-accent">
          ← Browse products
        </Link>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={reset} title="Start again">
            Reset
          </Button>
          <Link to="/cart">
            <Button variant="secondary" size="sm" title="View your cart">
              Cart
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid min-w-0 gap-6 min-[1041px]:grid-cols-[460px_minmax(0,1fr)] min-[1041px]:items-start min-[1041px]:gap-8 min-[1200px]:grid-cols-[480px_minmax(0,1fr)]">
        <aside className="order-2 min-w-0 space-y-5 min-[1041px]:order-1">
          <div className="divide-y divide-line rounded-card border border-line bg-surface px-5">
            <section className="py-5">
              <ShapePicker value={shapeId} onChange={handleShape} />
            </section>
            <section className="py-5">
              <UploadPanel photo={photo} busy={uploading} error={uploadError} onFile={handleFile} />
            </section>
            {photo ? (
              <section className="py-5">
                <ImageEditor photo={photo} transform={transform} tone={tone} onTransform={setTransform} onTone={setTone} />
              </section>
            ) : null}
            <section className="py-5">
              <ParamForm shapeId={shapeId} params={resolved} onChange={setParams} hideKeys={['quality']} footer={fileDetailField} />
            </section>
          </div>
          <div className="min-[1041px]:hidden">{results}</div>
        </aside>

        <main className="order-1 min-w-0 space-y-5 min-[1041px]:sticky min-[1041px]:top-5 min-[1041px]:order-2 max-[1040px]:sticky max-[1040px]:top-0 max-[1040px]:z-20 max-[1040px]:bg-surface max-[1040px]:pb-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line pb-2">
            <div className="min-w-0 max-w-full">
              <h1 className="m-0 whitespace-nowrap font-display text-[26px] font-semibold leading-tight text-ink max-[760px]:text-[clamp(17px,5.4vw,22px)]">
                Design Your Lithophane Lamp
              </h1>
              <p className="mt-1 font-sans text-[13px] text-muted">Turn a photo into a glowing 3D lamp. Your photo stays in your browser.</p>
            </div>
          </div>

          <div className="relative w-full overflow-hidden rounded-card border border-line bg-surface">
            <Preview3D ref={previewRef} result={gen.result} message={message} params={resolved} grid={photo ? grid : null} />
          </div>

          <div className="max-[1040px]:hidden">{results}</div>
        </main>
      </div>
    </div>
  )
}
