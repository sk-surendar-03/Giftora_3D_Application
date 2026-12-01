import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Banner from '../../components/Banner.jsx'
import {
  fetchPhotoLampPricing,
  updatePhotoLampPricing,
  fetchCustomizerShipping,
  updateCustomizerShipping,
} from '../../features/settings/settingsApi.js'

function extractError(err) {
  return err.response?.data?.error ?? err.message ?? 'Something went wrong.'
}

// Only what the customer's lamp page can use: the three shapes that are on, the rate for the printed
// volume, and the LED light that comes with every lamp. Other stored templates and add-ons are left alone.
export const LAMP_SHAPES = [
  { id: 'lamp_flat', name: 'Flat picture', defaultRupees: 699, desc: 'A flat lithophane panel on a stand.' },
  { id: 'lamp_cylinder', name: 'Cylinder lamp', defaultRupees: 799, desc: 'The photo wraps around a round lamp.' },
  { id: 'lamp_polygon', name: 'Polygon lamp', defaultRupees: 1299, desc: 'A lamp with flat sides, one photo per side.' },
]
const DEFAULT_RATE = '0.40'
const DEFAULT_LED = '150'

function ShippingManager({ methods, onChange, onAutoSave }) {
  const [draft, setDraft] = useState({ name: '', price: '', days: '' })
  const [editIndex, setEditIndex] = useState(null)
  const [editDraft, setEditDraft] = useState(null)
  const [autoSaving, setAutoSaving] = useState(false)
  const [autoStatus, setAutoStatus] = useState(null)

  async function commit(newMethods) {
    onChange(newMethods)
    if (!onAutoSave) return
    setAutoSaving(true)
    setAutoStatus(null)
    try {
      await onAutoSave(newMethods)
      setAutoStatus('saved')
      setTimeout(() => setAutoStatus(null), 2500)
    } catch {
      setAutoStatus('error')
      setTimeout(() => setAutoStatus(null), 3500)
    } finally {
      setAutoSaving(false)
    }
  }

  function add() {
    const name = draft.name.trim()
    const price = parseFloat(draft.price)
    if (!name || isNaN(price) || price < 0) return
    const priceCents = Math.round(price * 100)
    const newMethods = [...methods, { name, priceCents, estimatedDays: draft.days.trim() || undefined }]
    setDraft({ name: '', price: '', days: '' })
    commit(newMethods)
  }

  function remove(index) {
    commit(methods.filter((_, i) => i !== index))
  }

  function startEdit(i) {
    setEditIndex(i)
    setEditDraft({
      name: methods[i].name,
      price: (methods[i].priceCents / 100).toFixed(2),
      days: methods[i].estimatedDays ?? '',
    })
  }

  function saveEdit() {
    const name = editDraft.name.trim()
    const price = parseFloat(editDraft.price)
    if (!name || isNaN(price) || price < 0) return
    const updated = methods.map((m, i) =>
      i === editIndex ? { name, priceCents: Math.round(price * 100), estimatedDays: editDraft.days.trim() || undefined } : m
    )
    setEditIndex(null)
    setEditDraft(null)
    commit(updated)
  }

  function cancelEdit() {
    setEditIndex(null)
    setEditDraft(null)
  }

  return (
    <div className="space-y-4">
      {methods.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-alt text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2.5">Method Name</th>
                <th className="px-4 py-2.5">Est. Delivery</th>
                <th className="px-4 py-2.5 text-right">Fee (₹)</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-alt">
              {methods.map((m, i) => (
                <tr key={i}>
                  {editIndex === i ? (
                    <>
                      <td className="px-4 py-2">
                        <input
                          type="text"
                          value={editDraft.name}
                          onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                          className="w-full rounded bg-alt border border-line px-2 py-1 text-sm text-ink focus:outline-none focus:border-accent"
                        />
                      </td>
                      <td className="px-4 py-2">
                        <input
                          type="text"
                          value={editDraft.days}
                          onChange={(e) => setEditDraft({ ...editDraft, days: e.target.value })}
                          className="w-full rounded bg-alt border border-line px-2 py-1 text-sm text-ink focus:outline-none focus:border-accent"
                        />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <span className="text-muted text-xs">₹</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={editDraft.price}
                            onChange={(e) => setEditDraft({ ...editDraft, price: e.target.value })}
                            className="w-20 rounded bg-alt border border-line px-2 py-1 text-sm text-ink text-right focus:outline-none focus:border-accent"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-2 text-right space-x-2">
                        <button
                          type="button"
                          onClick={saveEdit}
                          className="text-xs text-emerald-500 hover:text-emerald-500 font-medium"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="text-xs text-muted hover:text-ink font-medium"
                        >
                          Cancel
                        </button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-4 py-2.5 font-medium text-ink">{m.name}</td>
                      <td className="px-4 py-2.5 text-muted">{m.estimatedDays ?? '—'}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-accent">
                        ₹{(m.priceCents / 100).toFixed(2).replace(/\.00$/, '')}
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => startEdit(i)}
                          className="text-xs text-muted hover:text-accent font-medium transition-colors"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(i)}
                          className="text-xs text-danger hover:text-danger font-medium transition-colors"
                        >
                          Remove
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted italic">No customizer shipping methods defined. Customers will see free shipping.</p>
      )}

      {/* Add shipping form */}
      <div className="flex flex-wrap gap-2 items-end pt-1">
        <div className="flex-1 min-w-[140px]">
          <label className="block text-xs font-medium text-muted mb-1">Method Name</label>
          <input
            type="text"
            placeholder="e.g. Express Courier"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="w-full rounded bg-alt border border-line px-2.5 py-1.5 text-sm text-ink placeholder-muted focus:outline-none focus:border-accent"
          />
        </div>
        <div className="w-28 min-w-[100px]">
          <label className="block text-xs font-medium text-muted mb-1">Fee (₹)</label>
          <div className="flex items-center rounded bg-alt border border-line px-2 focus-within:border-accent">
            <span className="text-muted text-xs mr-1">₹</span>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={draft.price}
              onChange={(e) => setDraft({ ...draft, price: e.target.value })}
              className="w-full bg-transparent py-1.5 text-sm text-ink focus:outline-none"
            />
          </div>
        </div>
        <div className="w-32 min-w-[110px]">
          <label className="block text-xs font-medium text-muted mb-1">Est. Days</label>
          <input
            type="text"
            placeholder="e.g. 2-3 days"
            value={draft.days}
            onChange={(e) => setDraft({ ...draft, days: e.target.value })}
            className="w-full rounded bg-alt border border-line px-2.5 py-1.5 text-sm text-ink placeholder-muted focus:outline-none focus:border-accent"
          />
        </div>
        <button
          type="button"
          onClick={add}
          className="rounded bg-soft hover:bg-soft px-3 py-1.5 text-xs font-medium text-ink transition-colors h-[34px]"
        >
          Add Method
        </button>
      </div>

      {autoSaving && <p className="text-xs text-accent">Saving shipping methods...</p>}
      {autoStatus === 'saved' && <p className="text-xs text-emerald-500">Shipping methods saved.</p>}
      {autoStatus === 'error' && <p className="text-xs text-danger">Failed to save shipping methods.</p>}
    </div>
  )
}

export default function PhotoLampCustomizationSettings() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [prices, setPrices] = useState(() => Object.fromEntries(LAMP_SHAPES.map((t) => [t.id, String(t.defaultRupees)])))
  const [rate, setRate] = useState(DEFAULT_RATE)
  const [led, setLed] = useState(DEFAULT_LED)
  const [shippingMethods, setShippingMethods] = useState([])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [pricing, shipping] = await Promise.all([fetchPhotoLampPricing().catch(() => null), fetchCustomizerShipping().catch(() => [])])
        if (cancelled) return
        if (pricing) {
          if (pricing.pricePerCm3Cents !== undefined) setRate((pricing.pricePerCm3Cents / 100).toFixed(2))
          if (pricing.addOns?.ledPuckWarmWhiteCents !== undefined) setLed(String(pricing.addOns.ledPuckWarmWhiteCents / 100))
          if (pricing.templates) {
            setPrices((prev) => {
              const next = { ...prev }
              for (const t of LAMP_SHAPES) {
                const c = pricing.templates[t.id]?.basePriceCents
                if (c !== undefined) next[t.id] = String(c / 100)
              }
              return next
            })
          }
        }
        if (Array.isArray(shipping)) setShippingMethods(shipping)
      } catch (err) {
        if (!cancelled) setError(extractError(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const rateNum = parseFloat(rate)
      const ledNum = parseFloat(led)
      if (isNaN(rateNum) || rateNum < 0) throw new Error('Price per cm³ must be a number of 0 or more.')
      if (isNaN(ledNum) || ledNum < 0) throw new Error('The LED light price must be a number of 0 or more.')
      const templates = {}
      for (const t of LAMP_SHAPES) {
        const v = parseFloat(prices[t.id])
        if (isNaN(v) || v < 0) throw new Error(`The price for "${t.name}" must be a number of 0 or more.`)
        templates[t.id] = { basePriceCents: Math.round(v * 100) }
      }
      await updatePhotoLampPricing({
        pricePerCm3Cents: Math.round(rateNum * 100),
        templates,
        addOns: { ledPuckWarmWhiteCents: Math.round(ledNum * 100) },
      })
      setSuccess('Lithophane lamp prices saved.')
    } catch (err) {
      setError(extractError(err))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="p-8 text-center text-muted"><p>Loading lithophane lamp settings...</p></div>

  const field = 'flex items-center rounded border border-line bg-alt px-2 focus-within:border-accent'
  const input = 'w-24 bg-transparent py-1.5 text-right font-mono text-sm text-ink focus:outline-none'

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <div className="mb-2 flex items-center gap-2 text-xs text-muted">
          <Link to="/customization" className="transition-colors hover:text-accent">Customization Hub</Link>
          <span>/</span>
          <span className="font-medium text-ink">3D Lithophane Lamp</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-ink">3D Lithophane Lamp Settings</h1>
            <p className="mt-1 text-sm text-muted">Prices for the lamp shapes customers can order. Price = shape price + printed volume × rate + LED light.</p>
          </div>
          <a
            href="https://www.jasvel3dmakers.co.in/lithophane-lamp"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-control border border-line bg-alt px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
          >
            Open Customer Studio <span aria-hidden="true">&rarr;</span>
          </a>
        </div>
      </div>

      {error && <Banner tone="error">{error}</Banner>}
      {success && <Banner tone="success">{success}</Banner>}

      <form onSubmit={handleSave} className="space-y-6">
        <div className="space-y-4 rounded-card border border-line bg-surface p-5">
          <div>
            <h2 className="text-sm font-semibold text-ink">1. Shape prices</h2>
            <p className="mt-0.5 text-xs text-muted">The starting price of each shape that is on the customer page.</p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {LAMP_SHAPES.map((t) => (
              <div key={t.id} className="flex flex-col justify-between space-y-2 rounded-lg border border-line bg-alt p-3.5">
                <div>
                  <span className="text-xs font-bold text-ink">{t.name}</span>
                  <p className="mt-1 text-[11px] text-muted">{t.desc}</p>
                </div>
                <div className="flex items-center justify-between border-t border-line pt-2">
                  <span className="text-xs text-muted">Price:</span>
                  <div className={field}>
                    <span className="mr-1 text-xs text-muted">₹</span>
                    <input type="number" min="0" step="1" value={prices[t.id] ?? ''} onChange={(e) => setPrices({ ...prices, [t.id]: e.target.value })} className={input} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-card border border-line bg-surface p-5">
          <div>
            <h2 className="text-sm font-semibold text-ink">2. Material and LED</h2>
            <p className="mt-0.5 text-xs text-muted">Total = shape price + (printed volume × rate per cm³) + LED light.</p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 rounded-lg border border-line bg-alt p-3.5">
              <label className="block text-xs font-medium text-ink">Rate per cm³ (₹)</label>
              <p className="text-[11px] text-muted">Charged for the printed volume of the lamp</p>
              <div className={`${field} mt-2`}>
                <span className="mr-1 text-xs text-muted">₹</span>
                <input type="number" min="0" step="0.05" value={rate} onChange={(e) => setRate(e.target.value)} className={`${input} w-full text-left`} />
              </div>
            </div>
            <div className="space-y-1.5 rounded-lg border border-line bg-alt p-3.5">
              <label className="block text-xs font-medium text-ink">LED light (₹)</label>
              <p className="text-[11px] text-muted">Warm white LED light that comes with every lamp</p>
              <div className={`${field} mt-2`}>
                <span className="mr-1 text-xs text-muted">₹</span>
                <input type="number" min="0" step="1" value={led} onChange={(e) => setLed(e.target.value)} className={`${input} w-full text-left`} />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="cursor-pointer rounded-control bg-accent px-4 py-2 text-xs font-bold text-on-accent shadow-sm transition-colors hover:bg-accent-dark disabled:opacity-50">
            {saving ? 'Saving…' : 'Save Lamp Prices'}
          </button>
        </div>
      </form>

      <div className="space-y-4 rounded-card border border-line bg-surface p-5">
        <div>
          <h2 className="text-sm font-semibold text-ink">3. Shipping methods</h2>
          <p className="mt-0.5 text-xs text-muted">Delivery choices shown at checkout for customised products.</p>
        </div>
        <ShippingManager methods={shippingMethods} onChange={setShippingMethods} onAutoSave={updateCustomizerShipping} />
      </div>
    </div>
  )
}
