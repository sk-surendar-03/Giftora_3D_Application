import React, { useEffect, useRef } from 'react'
import { renderTonePreview, DEFAULT_TRANSFORM } from '../engine/browserImage'
import { DEFAULT_TONE } from '../engine/tone'
import { SectionTitle, SliderField, ToggleField, SelectField } from './controls'

const ASPECT_OPTIONS = [
  { value: 'free', label: 'Keep photo shape' },
  { value: '1:1', label: 'Square 1:1' },
  { value: '4:3', label: 'Landscape 4:3' },
  { value: '3:4', label: 'Portrait 3:4' },
  { value: '16:9', label: 'Wide 16:9' },
  { value: '9:16', label: 'Tall 9:16' },
]

export default function ImageEditor({ photo, transform, tone, onTransform, onTone }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    if (!photo || !canvasRef.current) return
    renderTonePreview(photo, transform, tone, canvasRef.current, 360)
  }, [photo, transform, tone])

  if (!photo) return null

  const setT = (patch) => onTransform({ ...transform, ...patch })
  const setTone = (patch) => onTone({ ...tone, ...patch })
  const rotate90 = (dir) => setT({ rotationDeg: (((transform.rotationDeg + dir * 90) % 360) + 360) % 360 })

  return (
    <div>
      <SectionTitle>3. Crop and tone</SectionTitle>
      <div className="flex justify-center rounded-control border border-line bg-alt p-2">
        <canvas
          ref={canvasRef}
          aria-label="Greyscale preview of the photo as the lamp will show it"
          className="block h-auto max-h-[260px] w-auto max-w-full rounded-[4px]"
        />
      </div>
      <p className="mt-1 text-[11.5px] text-muted">Bright areas become thin and glow. Dark areas become thick.</p>

      <div className="mt-4 grid gap-3">
        <SelectField
          id="lamp-crop-aspect"
          label="Crop shape"
          value={transform.cropAspect}
          options={ASPECT_OPTIONS}
          onChange={(v) => setT({ cropAspect: v })}
        />
        <SliderField id="lamp-zoom" label="Zoom" value={transform.zoom} min={0.5} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => setT({ zoom: v })} />
        <SliderField id="lamp-pan-x" label="Move left or right" value={transform.panX} min={-100} max={100} step={1} unit="%" onChange={(v) => setT({ panX: v })} />
        <SliderField id="lamp-pan-y" label="Move up or down" value={transform.panY} min={-100} max={100} step={1} unit="%" onChange={(v) => setT({ panY: v })} />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => rotate90(-1)} className="h-9 rounded-control border border-line bg-surface px-3 text-[12.5px] font-medium text-ink hover:border-accent">
            Rotate left
          </button>
          <button type="button" onClick={() => rotate90(1)} className="h-9 rounded-control border border-line bg-surface px-3 text-[12.5px] font-medium text-ink hover:border-accent">
            Rotate right
          </button>
          <button type="button" onClick={() => setT({ flipH: !transform.flipH })} className={`h-9 rounded-control border px-3 text-[12.5px] font-medium ${transform.flipH ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-surface text-ink hover:border-accent'}`}>
            Flip across
          </button>
          <button type="button" onClick={() => setT({ flipV: !transform.flipV })} className={`h-9 rounded-control border px-3 text-[12.5px] font-medium ${transform.flipV ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-surface text-ink hover:border-accent'}`}>
            Flip up
          </button>
        </div>
        <SliderField id="lamp-rotate-fine" label="Tilt" value={transform.rotationDeg % 90 > 45 ? transform.rotationDeg % 90 - 90 : transform.rotationDeg % 90} min={-45} max={45} step={1} unit="°" onChange={(v) => setT({ rotationDeg: Math.round(transform.rotationDeg / 90) * 90 + v })} />

        <SliderField id="lamp-exposure" label="Exposure" value={tone.exposureStops} min={-3} max={3} step={0.1} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} stops`} onChange={(v) => setTone({ exposureStops: v })} />
        <SliderField id="lamp-brightness" label="Brightness" value={tone.brightness} min={-100} max={100} step={1} onChange={(v) => setTone({ brightness: v })} />
        <SliderField id="lamp-contrast" label="Contrast" value={tone.contrast} min={-100} max={100} step={1} onChange={(v) => setTone({ contrast: v })} />
        <SliderField id="lamp-gamma" label="Midtones" value={tone.gamma} min={0.3} max={3} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => setTone({ gamma: v })} />
        <ToggleField id="lamp-invert" label="Invert light and dark" checked={tone.invert} onChange={(v) => setTone({ invert: v })} />
        <button
          type="button"
          onClick={() => {
            onTransform({ ...DEFAULT_TRANSFORM })
            onTone({ ...DEFAULT_TONE })
          }}
          className="h-9 self-start rounded-control border border-line bg-surface px-3 text-[12.5px] font-medium text-muted hover:text-ink"
        >
          Reset photo settings
        </button>
      </div>
    </div>
  )
}
