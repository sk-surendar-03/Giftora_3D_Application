import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../services/api.js'
import { fetchOrders } from '../features/orders/ordersApi.js'

// Alerts for new orders.
//  1. Push (works with the app closed): the phone's browser is subscribed to the server's push service, and the
//     server sends "New order" when an order is placed. The service worker (public/sw.js) shows it.
//  2. Fallback while the app is open: check for new orders every 20 s (used when the server has no push keys yet).
// The admin turns it on once with the bell button (the browser only allows asking after a tap).
const SEEN_KEY = 'giftora_admin_last_order_at'
const ENABLED_KEY = 'giftora_admin_order_alerts'
const POLL_MS = 20000

const notificationsSupported = typeof window !== 'undefined' && 'Notification' in window
const pushSupported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window

function read(key) {
  try { return window.localStorage.getItem(key) } catch { return null }
}
function write(key, value) {
  try { window.localStorage.setItem(key, value) } catch { /* private window: alerts still work for this visit */ }
}

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = window.atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

async function registration() {
  if (!('serviceWorker' in navigator)) return null
  try {
    return (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('/sw.js'))
  } catch {
    return null
  }
}

async function showLocal(title, options) {
  try {
    const reg = await registration()
    if (reg) return await reg.showNotification(title, options)
  } catch { /* fall back to the page notification below */ }
  const n = new Notification(title, options)
  n.onclick = () => {
    window.focus()
    window.location.assign(options.data?.url || '/orders')
    n.close()
  }
}

function showOrder(order) {
  const rupees = typeof order.totalCents === 'number' ? ` · ₹${(order.totalCents / 100).toFixed(2).replace(/\.00$/, '')}` : ''
  const count = Array.isArray(order.items) ? ` · ${order.items.length} item${order.items.length === 1 ? '' : 's'}` : ''
  return showLocal(`New order ${order.orderNumber || ''}`.trim(), {
    body: `${order.customerName || order.user?.name || 'A customer'} placed an order${rupees}${count}`,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: `order-${order.id}`, // the same tag as the pushed one, so an order is never announced twice
    data: { url: `/orders/${order.id}` },
  })
}

/** Subscribes this phone to the server's push. Returns 'on', 'not-configured' or 'failed'. */
async function subscribePush() {
  if (!pushSupported) return 'failed'
  try {
    const { data } = await api.get('/admin/push/public-key')
    if (!data?.enabled || !data.publicKey) return 'not-configured'
    const reg = await registration()
    if (!reg) return 'failed'
    await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(data.publicKey) })
    }
    await api.post('/admin/push/subscribe', { subscription: sub.toJSON() })
    return 'on'
  } catch {
    return 'failed'
  }
}

async function unsubscribePush() {
  try {
    const reg = await registration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await api.post('/admin/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {})
      await sub.unsubscribe()
    }
  } catch { /* nothing to undo */ }
}

export default function useOrderNotifications() {
  const [permission, setPermission] = useState(notificationsSupported ? Notification.permission : 'unsupported')
  const [enabled, setEnabled] = useState(() => read(ENABLED_KEY) !== 'off')
  // 'unknown' | 'on' (works with the app closed) | 'not-configured' (server has no keys) | 'failed'
  const [push, setPush] = useState('unknown')
  const busy = useRef(false)

  const active = notificationsSupported && permission === 'granted' && enabled
  const pushActive = active && push === 'on'

  // keep the server's copy of this phone fresh (a phone's push address can change)
  useEffect(() => {
    if (!active) return undefined
    let alive = true
    subscribePush().then((state) => { if (alive) setPush(state) })
    return () => { alive = false }
  }, [active])

  // fallback while the app is open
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
        write(SEEN_KEY, String(newest))
        return
      }
      const fresh = orders
        .filter((o) => new Date(o.createdAt).getTime() > lastSeen)
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      if (fresh.length > 0) {
        write(SEEN_KEY, String(newest))
        // with push on, the server already told this phone; only the order list needs to know
        if (!pushActive) for (const order of fresh) await showOrder(order)
        window.dispatchEvent(new Event('giftora:orders-updated'))
      }
    } catch { /* offline or signed out: try again on the next poll */ } finally {
      busy.current = false
    }
  }, [pushActive])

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

  useEffect(() => { registration() }, [])

  const toggle = useCallback(async () => {
    if (!notificationsSupported) return
    if (Notification.permission === 'default') {
      const result = await Notification.requestPermission()
      setPermission(result)
      if (result !== 'granted') return
      write(ENABLED_KEY, 'on')
      setEnabled(true)
      write(SEEN_KEY, String(Date.now()))
      const state = await subscribePush()
      setPush(state)
      try {
        await showLocal('Order alerts are on', {
          body: state === 'on' ? 'You will be told here when a new order comes in, even when this app is closed.' : 'You will be told here when a new order comes in while this app is open.',
          icon: '/icons/icon-192.png',
        })
      } catch { /* the permission is what matters */ }
      return
    }
    if (Notification.permission === 'granted') {
      const next = !enabled
      write(ENABLED_KEY, next ? 'on' : 'off')
      setEnabled(next)
      if (next) {
        write(SEEN_KEY, String(Date.now()))
      } else {
        await unsubscribePush()
        setPush('unknown')
      }
    }
  }, [enabled])

  return { supported: notificationsSupported, permission, active, push, pushActive, toggle }
}
