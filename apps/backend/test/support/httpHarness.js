// An in-process HTTP test harness: the REAL Express app (routes, login checks, validation, error handler) running on a
// random port, with an in-memory stand-in for the database. Tests make real HTTP calls with fetch. No MySQL needed.
import { prisma } from '../../src/config/db.js'
import app from '../../src/app.js'
import { signAccessToken } from '../../src/modules/auth/jwt.js'

// ───────────── a small in-memory "database" ─────────────
let counter = 0
const newId = (name) => `${name}_${(++counter).toString().padStart(4, '0')}`

// where a row's field points at another table: [table, field, 'one' | 'many']
const RELATIONS = {
  wishlistItem: { product: ['product', 'productId', 'one'] },
  product: { category: ['category', 'categoryId', 'one'] },
  user: { addresses: ['address', 'userId', 'many'] },
}

function matches(row, where = {}) {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return cond.some((w) => matches(row, w))
    if (key === 'AND') return cond.every((w) => matches(row, w))
    if (key === 'NOT') return !matches(row, cond)
    // a compound unique key, for example userId_productId: { userId, productId }
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && key.includes('_') && !('contains' in cond) && !('in' in cond) && !('not' in cond) && !('gte' in cond) && !('lt' in cond) && !('lte' in cond) && !('gt' in cond) && !('equals' in cond)) return matches(row, cond)
    const v = row[key]
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('equals' in cond && v !== cond.equals) return false
      if ('not' in cond && (cond.not === null ? v == null : v === cond.not)) return false
      if ('in' in cond && !cond.in.includes(v)) return false
      if ('contains' in cond && !String(v ?? '').toLowerCase().includes(String(cond.contains).toLowerCase())) return false
      if ('gte' in cond && !(v >= cond.gte)) return false
      if ('gt' in cond && !(v > cond.gt)) return false
      if ('lte' in cond && !(v <= cond.lte)) return false
      if ('lt' in cond && !(v < cond.lt)) return false
      return true
    }
    return v === cond
  })
}

function sortRows(rows, orderBy) {
  if (!orderBy) return rows
  const list = Array.isArray(orderBy) ? orderBy : [orderBy]
  return [...rows].sort((a, b) => {
    for (const o of list) {
      const [k, dir] = Object.entries(o)[0]
      const x = a[k]
      const y = b[k]
      if (x === y) continue
      const cmp = x > y ? 1 : -1
      return dir === 'desc' ? -cmp : cmp
    }
    return 0
  })
}

export function createFakeDb() {
  const tables = {}
  const hooks = {} // table -> { uniqueFields: [], beforeDelete(row, tables) }
  const table = (name) => (tables[name] ??= [])

  function present(name, row, args = {}) {
    if (!row) return row
    let out = { ...row }
    const rel = RELATIONS[name] ?? {}
    const wanted = { ...(args.include ?? {}), ...(args.select ?? {}) }
    for (const [field, spec] of Object.entries(wanted)) {
      if (!rel[field] || !spec) continue
      const [t, fk, kind] = rel[field]
      if (kind === 'one') out[field] = present(t, table(t).find((r) => r.id === row[fk]) ?? null, typeof spec === 'object' ? spec : {})
      else {
        let list = table(t).filter((r) => r[fk] === row.id && matches(r, spec.where ?? {}))
        list = sortRows(list, spec.orderBy)
        if (spec.take) list = list.slice(0, spec.take)
        out[field] = list.map((r) => present(t, r, typeof spec === 'object' ? spec : {}))
      }
    }
    if (args.select) {
      const picked = {}
      for (const [k, on] of Object.entries(args.select)) if (on) picked[k] = k in out ? out[k] : row[k]
      out = picked
    }
    return out
  }

  const model = (name) => ({
    findMany: async (args = {}) => {
      let rows = sortRows(table(name).filter((r) => matches(r, args.where)), args.orderBy)
      if (args.skip) rows = rows.slice(args.skip)
      if (args.take != null) rows = rows.slice(0, args.take)
      return rows.map((r) => present(name, r, args))
    },
    findFirst: async (args = {}) => {
      const r = sortRows(table(name).filter((x) => matches(x, args.where)), args.orderBy)[0]
      return r ? present(name, r, args) : null
    },
    findUnique: async (args = {}) => {
      const r = table(name).find((x) => matches(x, args.where))
      return r ? present(name, r, args) : null
    },
    count: async (args = {}) => table(name).filter((r) => matches(r, args.where)).length,
    create: async ({ data, ...args }) => {
      const unique = hooks[name]?.uniqueFields ?? []
      for (const f of unique) if (data[f] != null && table(name).some((r) => r[f] === data[f])) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
      const now = new Date()
      const row = { id: newId(name), createdAt: now, updatedAt: now, ...data }
      table(name).push(row)
      return present(name, row, args)
    },
    update: async ({ where, data, ...args }) => {
      const row = table(name).find((r) => matches(r, where))
      if (!row) throw Object.assign(new Error('Record not found'), { code: 'P2025' })
      const unique = hooks[name]?.uniqueFields ?? []
      for (const f of unique) if (data[f] != null && table(name).some((r) => r !== row && r[f] === data[f])) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
      for (const [k, v] of Object.entries(data)) {
        if (v === undefined) continue
        if (v && typeof v === 'object' && !(v instanceof Date) && ('increment' in v || 'decrement' in v)) row[k] = (row[k] ?? 0) + (v.increment ?? 0) - (v.decrement ?? 0)
        else row[k] = v
      }
      row.updatedAt = new Date()
      return present(name, row, args)
    },
    updateMany: async ({ where, data }) => {
      const rows = table(name).filter((r) => matches(r, where))
      rows.forEach((r) => Object.assign(r, data, { updatedAt: new Date() }))
      return { count: rows.length }
    },
    upsert: async ({ where, create, update, ...args }) => {
      const row = table(name).find((r) => matches(r, where))
      if (row) return model(name).update({ where, data: update, ...args })
      return model(name).create({ data: create, ...args })
    },
    delete: async ({ where }) => {
      const i = table(name).findIndex((r) => matches(r, where))
      if (i < 0) throw Object.assign(new Error('Record not found'), { code: 'P2025' })
      hooks[name]?.beforeDelete?.(table(name)[i], tables)
      return table(name).splice(i, 1)[0]
    },
    deleteMany: async ({ where } = {}) => {
      const keep = table(name).filter((r) => !matches(r, where))
      const count = table(name).length - keep.length
      tables[name] = keep
      return { count }
    },
    groupBy: async ({ by, where, _count, _sum }) => {
      const groups = new Map()
      for (const r of table(name).filter((x) => matches(x, where))) {
        const k = by.map((f) => r[f]).join('|')
        const g = groups.get(k) ?? { ...Object.fromEntries(by.map((f) => [f, r[f]])), _count: { _all: 0 }, _sum: {} }
        g._count._all++
        for (const f of Object.keys(_sum ?? {})) g._sum[f] = (g._sum[f] ?? 0) + (r[f] ?? 0)
        groups.set(k, g)
      }
      return [...groups.values()]
    },
  })

  const names = ['user', 'address', 'category', 'product', 'wishlistItem', 'contactInquiry', 'order', 'authRateLimit', 'setting', 'cart', 'cartItem', 'wallet', 'walletTransaction', 'referral']
  const db = Object.fromEntries(names.map((n) => [n, model(n)]))
  db.$transaction = async (fn) => (typeof fn === 'function' ? fn(db) : Promise.all(fn))
  return {
    db,
    tables,
    table,
    /** Rules for a table: fields that must be unique, and a check that runs before a row is deleted. */
    configure(name, rules) {
      hooks[name] = rules
    },
    add: (name, row) => {
      const full = { id: newId(name), createdAt: new Date(), updatedAt: new Date(), ...row }
      table(name).push(full)
      return full
    },
  }
}

// ───────────── start the app and make calls ─────────────
export async function startHarness(fake) {
  const originals = {}
  for (const key of Object.keys(fake.db)) {
    originals[key] = Object.getOwnPropertyDescriptor(prisma, key)
    Object.defineProperty(prisma, key, { value: fake.db[key], configurable: true, writable: true })
  }
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  const base = `http://127.0.0.1:${server.address().port}`

  async function request(method, path, { token, body, headers = {}, raw } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined || raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers }
  }

  return {
    base,
    request,
    get: (p, o) => request('GET', p, o),
    post: (p, o) => request('POST', p, o),
    patch: (p, o) => request('PATCH', p, o),
    del: (p, o) => request('DELETE', p, o),
    /** Creates a user in the fake database and returns a real login token for them. */
    makeUser(overrides = {}) {
      const user = fake.add('user', { email: `u${counter}@example.test`, name: 'Test User', passwordHash: 'x', role: 'CUSTOMER', isActive: true, phone: null, ...overrides })
      return { user, token: signAccessToken(user) }
    },
    async stop() {
      await new Promise((r) => server.close(r))
      for (const [key, d] of Object.entries(originals)) {
        if (d) Object.defineProperty(prisma, key, d)
        else delete prisma[key]
      }
    },
  }
}
