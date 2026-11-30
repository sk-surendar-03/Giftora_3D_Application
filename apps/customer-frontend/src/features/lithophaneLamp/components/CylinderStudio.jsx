/*
 * The cylinder lamp screen. The screen itself is Lithobox Creator's (https://github.com/Joly0/lithobox-creator,
 * AGPL-3.0-or-later; see ../LICENSE-AGPL and ../THIRD_PARTY.md), mounted by lithobox/studio.ts: its markup,
 * stylesheet, settings panel, presets, viewer and lamp view. This component only mounts it, feeds it
 * Giftora's state (settings, build, photo, downloads) and puts Giftora's photo upload and editor into step 2.
 */
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SHAPE_DEFINITIONS } from '../shapes/registry'
import { LAMP_ENABLED_SHAPES } from '../../../config/features'
import { mountStudio } from '../lithobox/studio'
import UploadPanel from './UploadPanel'
import ImageEditor from './ImageEditor'

// Lithobox's part ids -> Giftora's part names (one STL each)
const PART_NAMES = { base: 'base', ring: 'lid', 'litho-round': 'lithophane', 'litho-top': 'lithophane' }

export default function CylinderStudio({
  previewRef, previewProps, params, setParams, onShape, onReset,
  photo, uploading, uploadError, onFile, transform, tone, setTransform, setTone,
  download, cartHref, onSave, onOpen, building, error,
}) {
  const hostRef = useRef(null)
  const studioRef = useRef(null)
  const live = useRef({})
  const [picturesHost, setPicturesHost] = useState(null)
  // always the newest callbacks, whatever the studio was mounted with
  live.current = { params, setParams, onShape, onReset, onSave, onOpen, download }

  useEffect(() => {
    document.body.classList.add('lamp-studio')
    const studio = mountStudio(hostRef.current, {
      shapes: SHAPE_DEFINITIONS.filter((s) => LAMP_ENABLED_SHAPES.includes(s.id)).map((s) => ({ id: s.id, label: s.label })),
      // the settings come back in Giftora's names; keys the screen does not own (photo fit) stay as they are
      onParams: (p) => live.current.setParams({ ...live.current.params, ...p }),
      onReset: () => live.current.onReset(),
      onShape: (id) => live.current.onShape(id),
      onSave: () => live.current.onSave(),
      onOpen: (f) => live.current.onOpen(f),
      onDownload: (kind, part) => {
        const d = live.current.download
        if (kind === 'stl') d.onStl()
        else if (kind === '3mf') d.on3mf()
        else d.onPart?.(PART_NAMES[part] || part)
      },
    })
    studioRef.current = studio
    setPicturesHost(studio.picturesHost)
    if (previewRef) previewRef.current = { capturePreview: () => studio.capture() }
    return () => {
      if (previewRef) previewRef.current = null
      studio.destroy()
      studioRef.current = null
      setPicturesHost(null)
      document.body.classList.remove('lamp-studio')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    studioRef.current?.update({
      params,
      result: previewProps.result,
      photo: previewProps.grid || null,
      building: Boolean(building),
      error: error || null,
      download,
      orderHref: cartHref,
    })
  })

  return (
    <section className="lbs-host" data-testid="lamp-studio" style={{ height: '100dvh', display: 'flex', flexDirection: 'column', minHeight: 0, color: 'var(--fg)', background: 'var(--bg)' }}>
      <div ref={hostRef} style={{ display: 'contents' }} />
      {picturesHost
        ? createPortal(
            <>
              <UploadPanel photo={photo} busy={uploading} error={uploadError} onFile={onFile} />
              {photo ? <ImageEditor photo={photo} transform={transform} tone={tone} onTransform={setTransform} onTone={setTone} /> : null}
            </>,
            picturesHost
          )
        : null}
    </section>
  )
}
