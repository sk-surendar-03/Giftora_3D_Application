import React, { useRef, useState } from 'react'
import { SectionTitle } from './controls'

export default function UploadPanel({ photo, busy, error, onFile, onRemove }) {
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)

  const pick = (files) => {
    const file = files && files[0]
    onFile(file ?? null)
  }

  return (
    <div>
      <SectionTitle right={photo ? photo.name : 'JPG, PNG or WebP'}>2. Your photo</SectionTitle>
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          pick(e.dataTransfer.files)
        }}
        className={`rounded-control border-2 border-dashed p-4 text-center transition-colors ${
          dragging ? 'border-accent bg-accent/10' : 'border-line bg-alt'
        }`}
      >
        <p className="text-[13px] font-medium text-ink">{photo ? 'Replace your photo' : 'Drop a photo here'}</p>
        <p className="mt-0.5 text-[11.5px] text-muted">Up to 15 MB. Your photo stays in your browser.</p>
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current && inputRef.current.click()}
          className="mt-3 inline-flex h-10 items-center justify-center rounded-control bg-accent px-5 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-dark disabled:opacity-60"
        >
          {busy ? 'Reading photo…' : photo ? 'Choose another' : 'Choose photo'}
        </button>
        {photo && onRemove ? (
          <button
            type="button"
            disabled={busy}
            onClick={onRemove}
            className="ml-2 mt-3 inline-flex h-10 items-center justify-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-ink transition-colors hover:border-accent disabled:opacity-60"
          >
            Remove photo
          </button>
        ) : null}
        <input
          ref={inputRef}
          type="file"
          data-testid="lamp-photo-input"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(e) => {
            pick(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="mt-2 rounded-control bg-[#fbe6e2] px-3 py-2 text-[12.5px] font-semibold text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}
