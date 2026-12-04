// Razorpay's pay window (their own script, loaded only when a payment is started).
const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js'
let loading = null

export function loadRazorpay() {
  if (typeof window === 'undefined') return Promise.resolve(false)
  if (window.Razorpay) return Promise.resolve(true)
  if (loading) return loading
  loading = new Promise((resolve) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.onload = () => resolve(Boolean(window.Razorpay))
    script.onerror = () => {
      loading = null // allow another try
      resolve(false)
    }
    document.body.appendChild(script)
  })
  return loading
}

/**
 * Opens the pay window. Resolves with:
 *   { status: 'paid', response }   the customer finished paying (response holds the ids and signature to verify)
 *   { status: 'dismissed' }        the customer closed the window without paying
 *   { status: 'unavailable' }      the window could not be opened (no internet, blocked script)
 */
export async function openRazorpayWindow({ keyId, gatewayOrderId, amountCents, orderNumber, user }) {
  const ready = await loadRazorpay()
  if (!ready) return { status: 'unavailable' }
  return new Promise((resolve) => {
    try {
      const window_ = new window.Razorpay({
        key: keyId,
        order_id: gatewayOrderId,
        amount: amountCents,
        currency: 'INR',
        name: 'JAS 3D PRINTING',
        description: `Order ${orderNumber}`,
        prefill: { name: user?.name ?? '', email: user?.email ?? '', contact: user?.phone ?? '' },
        theme: { color: '#D9AE4E' },
        handler: (response) => resolve({ status: 'paid', response }),
        modal: { ondismiss: () => resolve({ status: 'dismissed' }) },
      })
      window_.open()
    } catch {
      resolve({ status: 'unavailable' })
    }
  })
}
