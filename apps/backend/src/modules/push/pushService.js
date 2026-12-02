import webpush from 'web-push'
import { prisma } from '../../config/db.js'

// Browser push for the admin app: a phone gets "New order" even when the app is closed.
// The browser's push service wakes the admin app's service worker (apps/admin-frontend/public/sw.js), which shows
// the notification. Subscriptions live in the existing `settings` table (no schema change).
//
// Needs three environment variables (see .env.example): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// Without them push is simply off and the admin app falls back to alerts while it is open.
const SUBSCRIPTIONS_KEY = 'admin_push_subscriptions'
const MAX_SUBSCRIPTIONS = 50

let sender = (subscription, payload, options) => webpush.sendNotification(subscription, payload, options)
let configured = false

/** Tests inject a fake sender instead of calling a push service. */
export function setPushSender(fn) {
  sender = fn
}

function configure() {
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) return false
  if (!configured) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:support@jasvel3dmakers.co.in', publicKey, privateKey)
    configured = true
  }
  return true
}

export function isPushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
}

export function getPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || null
}

async function readSubscriptions() {
  const row = await prisma.setting.findUnique({ where: { key: SUBSCRIPTIONS_KEY } })
  return Array.isArray(row?.value?.subscriptions) ? row.value.subscriptions : []
}

async function writeSubscriptions(subscriptions) {
  const value = { subscriptions }
  await prisma.setting.upsert({
    where: { key: SUBSCRIPTIONS_KEY },
    create: { key: SUBSCRIPTIONS_KEY, value },
    update: { value },
  })
}

export function validSubscription(sub) {
  return Boolean(
    sub &&
      typeof sub.endpoint === 'string' &&
      /^https:\/\//.test(sub.endpoint) &&
      sub.endpoint.length < 2000 &&
      typeof sub.keys?.p256dh === 'string' &&
      typeof sub.keys?.auth === 'string'
  )
}

/** Remembers a device (replaces the same device if it subscribes again). */
export async function saveSubscription(sub, { userId, userAgent } = {}) {
  if (!validSubscription(sub)) return false
  const all = (await readSubscriptions()).filter((s) => s.endpoint !== sub.endpoint)
  all.push({
    endpoint: sub.endpoint,
    keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    userId: userId ?? null,
    userAgent: String(userAgent || '').slice(0, 200),
    createdAt: new Date().toISOString(),
  })
  await writeSubscriptions(all.slice(-MAX_SUBSCRIPTIONS))
  return true
}

export async function removeSubscription(endpoint) {
  if (typeof endpoint !== 'string') return false
  const all = await readSubscriptions()
  const next = all.filter((s) => s.endpoint !== endpoint)
  if (next.length === all.length) return false
  await writeSubscriptions(next)
  return true
}

export async function countSubscriptions() {
  return (await readSubscriptions()).length
}

/** Sends one notification to every saved device. Dead devices (404/410) are forgotten. Never throws. */
export async function notifyAdmins({ title, body, url, tag }) {
  try {
    if (!configure()) return { sent: 0, skipped: 'not-configured' }
    const subscriptions = await readSubscriptions()
    if (subscriptions.length === 0) return { sent: 0 }
    const payload = JSON.stringify({ title, body, url, tag })
    const dead = []
    let sent = 0
    await Promise.all(
      subscriptions.map(async (s) => {
        try {
          await sender({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 60 * 60 * 24, urgency: 'high' })
          sent += 1
        } catch (err) {
          if (err?.statusCode === 404 || err?.statusCode === 410) dead.push(s.endpoint)
        }
      })
    )
    if (dead.length > 0) await writeSubscriptions(subscriptions.filter((s) => !dead.includes(s.endpoint)))
    return { sent, removed: dead.length }
  } catch (err) {
    console.error('[push] could not notify admins:', err?.message || err)
    return { sent: 0, error: true }
  }
}

const rupees = (cents) => `₹${(Number(cents || 0) / 100).toFixed(2).replace(/\.00$/, '')}`

/** The "new order" notification (called after an order has been created). */
export function notifyNewOrder(order) {
  const items = Array.isArray(order?.items) ? order.items.length : 0
  const who = order?.user?.name || order?.customerName || 'A customer'
  return notifyAdmins({
    title: `New order ${order?.orderNumber || ''}`.trim(),
    body: `${who} placed an order · ${rupees(order?.totalCents)}${items ? ` · ${items} item${items === 1 ? '' : 's'}` : ''}`,
    url: order?.id ? `/orders/${order.id}` : '/orders',
    tag: order?.id ? `order-${order.id}` : undefined,
  })
}
