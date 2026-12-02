import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Banner from '../../components/Banner.jsx'
import { fetchCustomer, setCustomerActive } from '../../features/customers/customersApi.js'
import CustomerWalletCard from '../../components/CustomerWalletCard.jsx'

function extractError(err) {
  return err.response?.data?.error ?? err.message ?? 'Something went wrong.'
}

function formatPrice(cents) {
  return `₹${(cents / 100).toFixed(2)}`
}

function formatDate(isoString) {
  return new Date(isoString).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export default function CustomerDetail() {
  const { id } = useParams()
  const [customer, setCustomer] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState(null)
  const [updating, setUpdating] = useState(false)

  function load() {
    const timer = setTimeout(() => {
      setIsLoading(true)
      setError(null)
      fetchCustomer(id)
        .then(setCustomer)
        .catch((err) => setError(extractError(err)))
        .finally(() => setIsLoading(false))
    }, 0)
    return () => clearTimeout(timer)
  }

  useEffect(load, [id])

  async function handleToggleActive() {
    setUpdating(true)
    setError(null)
    setSuccessMessage(null)
    try {
      const updated = await setCustomerActive(id, !customer.isActive)
      setCustomer((prev) => ({ ...prev, isActive: updated.isActive }))
      setSuccessMessage(updated.isActive ? 'Account reactivated.' : 'Account deactivated.')
    } catch (err) {
      setError(extractError(err))
    } finally {
      setUpdating(false)
    }
  }

  if (isLoading) return <p className="text-sm text-muted">Loading customer…</p>

  if (error && !customer) {
    return (
      <div>
        <Banner tone="error">{error}</Banner>
        <Link to="/customers" className="text-sm text-muted hover:underline">
          ← Back to customers
        </Link>
      </div>
    )
  }

  if (!customer) return null

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-ink">{customer.name}</h1>
          <p className="text-sm text-muted">{customer.email}</p>
        </div>
        <Link to="/customers" className="text-sm text-muted hover:underline">
          ← Back to customers
        </Link>
      </div>

      <Banner tone="error">{error}</Banner>
      <Banner tone="success">{successMessage}</Banner>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div className="rounded-lg border border-line bg-surface p-5">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Order history</h2>
            {customer.orders.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No orders yet.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted uppercase">
                  <tr>
                    <th className="py-1.5">Order</th>
                    <th className="py-1.5">Date</th>
                    <th className="py-1.5">Status</th>
                    <th className="py-1.5">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {customer.orders.map((order) => (
                    <tr key={order.id} className="border-t border-line">
                      <td className="py-2 pr-4">
                        <Link to={`/orders/${order.id}`} className="font-medium text-ink hover:underline whitespace-nowrap">
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="py-2 pr-4 text-muted whitespace-nowrap">{formatDate(order.createdAt)}</td>
                      <td className="py-2 pr-4 text-muted whitespace-nowrap">{order.status}</td>
                      <td className="py-2 text-ink whitespace-nowrap">{formatPrice(order.totalCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-line bg-surface p-5">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Saved addresses</h2>
            {customer.addresses.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No saved addresses.</p>
            ) : (
              <div className="mt-3 space-y-3">
                {customer.addresses.map((address) => (
                  <div key={address.id} className="rounded-md border border-line p-3 text-sm">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-ink">{address.fullName}</p>
                      {address.isDefault && <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-medium text-muted">Default</span>}
                    </div>
                    <p className="mt-0.5 text-muted">{address.phone}</p>
                    <p className="mt-1 text-ink">
                      {address.line1}
                      {address.line2 ? `, ${address.line2}` : ''}, {address.city}, {address.state} {address.postalCode}, {address.country}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <CustomerWalletCard userId={id} />

          <div className="rounded-lg border border-line bg-surface p-5">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Summary</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Joined</dt>
                <dd className="text-ink">{formatDate(customer.createdAt)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Total orders</dt>
                <dd className="text-ink">{customer.orderCount}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Total order value</dt>
                <dd className="text-ink">{formatPrice(customer.totalOrderValueCents)}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-lg border border-line bg-surface p-5">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Account status</h2>
            <p className="mt-2 text-sm">
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${customer.isActive ? 'bg-green-100 text-green-700' : 'bg-soft text-muted'}`}>
                {customer.isActive ? 'Active' : 'Deactivated'}
              </span>
            </p>
            <button
              type="button"
              disabled={updating}
              onClick={handleToggleActive}
              className="mt-3 w-full rounded-md border border-line px-4 py-2 text-sm font-medium text-ink hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50"
            >
              {updating ? 'Updating…' : customer.isActive ? 'Deactivate account' : 'Reactivate account'}
            </button>
            {!customer.isActive && (
              <p className="mt-2 text-xs text-muted">A deactivated customer can't log in or place orders until reactivated.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
