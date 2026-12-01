import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchOrders } from '../features/orders/ordersApi.js'

// Chrome (browser) notification for every new order while the admin is open in a tab.
// The admin turns it on once with the bell button (the browser only allows asking after a click).
const SEEN_KEY = 'giftora_admin_last_order_at'
const ENABLED_KEY = 'giftora_admin_order_alerts'
const POLL_MS = 20000

const supported = typeof window !== 'undefined' && 'Notification' in window

function read(key) {
  try { return window.localStorage.getItem(key) } catch { return null }
}
function write(key, value) {
  try { window.localStorage.setItem(key, value) } catch { /* private window: the alerts still work for this visit */ }
}

async function show(order) {
  const rupees = typeof order.totalCents === 'number' ? ` · ₹${(order.totalCents / 100).toFixed(2).replace(/\.00$/, '')}` : ''
  const count = Array.isArray(order.items) ? ` · ${order.items.length} item${order.items.length === 1 ? '' : 's'}` : ''
  const title = `New order ${order.orderNumber || ''}`.trim()
  const options = {
    body: `${order.customerName || order.user?.name || 'A customer'} placed an order${rupees}${count}`,
    icon: '/jas-logo.png',
    tag: `order-${order.id}`,
    data: { url: `/orders/${order.id}` },
  }
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null
    if (reg) return reg.showNotification(title, options)
  } catch { /* fall back to the page notification below */ }
  const n = new Notification(title, options)
  n.onclick = () => {
    window.focus()
    window.location.assign(options.data.url)
    n.close()
  }
}

export default function useOrderNotifications() {
  const [permission, setPermission] = useState(supported ? Notification.permission : 'unsupported')
  const [enabled, setEnabled] = useState(() => read(ENABLED_KEY) !== 'off')
  const busy = useRef(false)

  const active = supported && permission === 'granted' && enabled

  const check = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const result = await fetchOrders({ pageSize: 10 })
      const orders = (result?.orders || []).filter((o) => o.createdAt)
      if (orders.length === 0) return
      const newest = Math.max(...orders.map((o) => new Date(o.createdAt).getTime()))
      const lastSeen = Number(read(SEEN_KEY))
      if (!lastSeen) {
        // first visit: remember where we are, do not announce old orders
        write(SEEN_KEY, String(newest))
        return
      }
      const fresh = orders
        .filter((o) => new Date(o.createdAt).getTime() > lastSeen)
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      if (fresh.length > 0) {
        write(SEEN_KEY, String(newest))
        for (const order of fresh) await show(order)
      }
    } catch { /* offline or signed out: try again on the next poll */ } finally {
      busy.current = false
    }
  }, [])

  useEffect(() => {
    if (!active) return undefined
    check()
    const timer = setInterval(check, POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active, check])

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
  }, [])

  const toggle = useCallback(async () => {
    if (!supported) return
    if (Notification.permission === 'default') {
      const result = await Notification.requestPermission()
      setPermission(result)
      if (result === 'granted') {
        write(ENABLED_KEY, 'on')
        setEnabled(true)
        write(SEEN_KEY, String(Date.now()))
        try {
          const reg = await navigator.serviceWorker?.getRegistration()
          const opts = { body: 'You will be told here when a new order comes in.', icon: '/jas-logo.png' }
          if (reg) await reg.showNotification('Order alerts are on', opts)
          else new Notification('Order alerts are on', opts)
        } catch { /* the permission is what matters */ }
      }
      return
    }
    if (Notification.permission === 'granted') {
      const next = !enabled
      write(ENABLED_KEY, next ? 'on' : 'off')
      setEnabled(next)
      if (next) write(SEEN_KEY, String(Date.now()))
    }
  }, [enabled])

  return { supported, permission, active, toggle }
}
