import { useState } from 'react'
import {
  fetchOrderItemStlBlob,
  fetchOrderItemBaseStlBlob,
  fetchOrderItemCapStlBlob,
  fetchOrderItem3mfBlob,
  fetchOrderItemPreviewBlob,
} from '../../features/orders/ordersApi.js'
import {
  buildPhotoLampParts,
  overallMeshBanner,
  partFileName,
  statusBadgeClass,
} from './photoLampFiles.js'

const BANNER_TONES = {
  danger: 'border-red-500/50 bg-red-500/10 text-red-700',
  warning: 'border-amber-500/50 bg-amber-500/10 text-amber-700',
  info: 'border-line bg-soft text-ink',
  neutral: 'border-line bg-soft text-muted',
}

const FETCHERS = {
  panel: fetchOrderItemStlBlob,
  base: fetchOrderItemBaseStlBlob,
  cap: fetchOrderItemCapStlBlob,
}

function formatBytes(bytes) {
  if (!bytes) return null
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1)
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${sizes[i]}`
}

// Blob requests return their error body as a Blob, so read the JSON message out of it.
async function readableError(err, fallback) {
  const status = err?.response?.status
  const data = err?.response?.data
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text())
      if (parsed?.error) return parsed.error
    } catch {
      // fall through
    }
  } else if (data?.error) {
    return data.error
  }
  if (status === 404) return 'That file was not found for this order.'
  if (status === 401 || status === 403) return 'You do not have permission to download this file.'
  return err?.message ? `${fallback} (${err.message})` : fallback
}

function saveBlob(blob, filename) {
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.URL.revokeObjectURL(url)
}

function DownloadIcon() {
  return (
    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
    </svg>
  )
}

export default function PhotoLampPackage({ orderId, orderNumber, itemId, lithophane }) {
  const [busyKey, setBusyKey] = useState(null)
  const [errors, setErrors] = useState({})

  const banner = overallMeshBanner(lithophane)
  const parts = buildPhotoLampParts(lithophane)
  const pkg = lithophane?.manufacturingPackage || {}
  const designId = lithophane?.id

  async function run(key, fetcher, filename) {
    setErrors((prev) => ({ ...prev, [key]: null }))
    setBusyKey(key)
    try {
      saveBlob(await fetcher(orderId, itemId), filename)
    } catch (err) {
      const message = await readableError(err, 'Download failed.')
      setErrors((prev) => ({ ...prev, [key]: message }))
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className={`rounded-control border px-3.5 py-2.5 text-xs font-semibold ${BANNER_TONES[banner.tone]}`} role="status">
        {banner.title}
        {banner.discrepancies.length > 0 && (
          <ul className="mt-1.5 list-disc pl-4 font-medium">
            {banner.discrepancies.map((d) => (
              <li key={d.part}>
                {d.part}: browser reported {d.clientStatus || 'n/a'}, server measured {d.serverStatus || 'n/a'}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-control border border-amber-500/50 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-800">
        {banner.notVerifiedNotice}
      </div>

      <ul className="divide-y divide-line/60 rounded-control border border-line/70 bg-surface">
        {parts.map((part) => {
          const details = [formatBytes(part.sizeBytes), part.triangleCount ? `${part.triangleCount.toLocaleString()} triangles` : null]
            .filter(Boolean)
            .join(' · ')
          return (
            <li key={part.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5 text-xs">
              <div className="min-w-0 flex-1">
                <p className="m-0 font-semibold text-ink">{part.label}</p>
                <p className="m-0 mt-0.5 text-muted">
                  {part.available ? details || 'Stored' : part.absentText}
                </p>
                {errors[part.key] && <p className="m-0 mt-1 font-semibold text-danger">{errors[part.key]}</p>}
              </div>
              {part.available && (
                <span
                  className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(part.meshStatus)}`}
                  title="Server-side mesh topology check of this file"
                >
                  {part.meshStatus ? `Mesh ${part.meshStatus}` : 'Mesh not recorded'}
                </span>
              )}
              <button
                type="button"
                disabled={!part.available || busyKey !== null}
                onClick={() => run(part.key, FETCHERS[part.key], partFileName(orderNumber, designId, part.key))}
                className="inline-flex items-center gap-1.5 rounded-control bg-accent px-3 py-1.5 text-xs font-bold text-on-accent hover:opacity-90 transition-opacity disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer shadow-sm"
              >
                <DownloadIcon />
                {busyKey === part.key ? 'Downloading…' : part.available ? 'Download' : 'Not available'}
              </button>
            </li>
          )
        })}

        <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5 text-xs">
          <div className="min-w-0 flex-1">
            <p className="m-0 font-semibold text-ink">Assembly 3MF</p>
            <p className="m-0 mt-0.5 text-muted">Panel and base together, for reference</p>
            {errors.threeMf && <p className="m-0 mt-1 font-semibold text-danger">{errors.threeMf}</p>}
          </div>
          <button
            type="button"
            disabled={!parts[0].available || busyKey !== null}
            onClick={() => run('threeMf', fetchOrderItem3mfBlob, partFileName(orderNumber, designId, 'assembly', '3mf'))}
            className="inline-flex items-center gap-1.5 rounded-control border border-line bg-alt px-3 py-1.5 text-xs font-bold text-ink hover:border-accent hover:text-accent transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer shadow-sm"
          >
            <DownloadIcon />
            {busyKey === 'threeMf' ? 'Downloading…' : 'Download'}
          </button>
        </li>

        <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5 text-xs">
          <div className="min-w-0 flex-1">
            <p className="m-0 font-semibold text-ink">Preview image</p>
            <p className="m-0 mt-0.5 text-muted">
              {lithophane?.hasPreview ? 'Captured by the customer at checkout' : 'No preview image stored'}
            </p>
            {errors.preview && <p className="m-0 mt-1 font-semibold text-danger">{errors.preview}</p>}
          </div>
          <button
            type="button"
            disabled={!lithophane?.hasPreview || busyKey !== null}
            onClick={() => run('preview', fetchOrderItemPreviewBlob, partFileName(orderNumber, designId, 'preview', 'png'))}
            className="inline-flex items-center gap-1.5 rounded-control border border-line bg-alt px-3 py-1.5 text-xs font-bold text-ink hover:border-accent hover:text-accent transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer shadow-sm"
          >
            <DownloadIcon />
            {busyKey === 'preview' ? 'Downloading…' : 'Download'}
          </button>
        </li>

        <li className="px-3.5 py-2.5 text-xs">
          <p className="m-0 font-semibold text-ink">Customer photos</p>
          <p className="m-0 mt-0.5 text-muted">
            {pkg.photoFiles ?? lithophane?.photoKeys?.length ?? 0} original file(s) stored
            {pkg.modelledPhotoCount ? ` · ${pkg.modelledPhotoCount} used in the 3D model` : ''}. Thumbnails are listed below.
          </p>
        </li>
      </ul>
    </div>
  )
}
