import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  GenerateErrorCode,
  GenerateFn,
  GenerateRequestMessage,
  LampResult,
  ThicknessGrid,
  WorkerRequest,
  WorkerResponse,
} from '../types'
import { LampGeneratorClient, type WorkerLike } from '../engine/workerClient'
import { runGeneration } from '../engine/dispatch'

class FakeWorker implements WorkerLike {
  sent: WorkerRequest[] = []
  terminated = false
  onmessage: ((event: { data: WorkerResponse }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  postMessage(message: WorkerRequest): void {
    this.sent.push(message)
  }
  terminate(): void {
    this.terminated = true
  }
  reply(message: WorkerResponse): void {
    this.onmessage?.({ data: message })
  }
  generates(): Extract<WorkerRequest, { type: 'generate' }>[] {
    return this.sent.filter((m): m is Extract<WorkerRequest, { type: 'generate' }> => m.type === 'generate')
  }
}

class FakeTimers {
  next = 1
  tasks = new Map<number, () => void>()
  set = (fn: () => void) => {
    const id = this.next++
    this.tasks.set(id, fn)
    return id
  }
  clear = (handle: unknown) => {
    this.tasks.delete(handle as number)
  }
  fire(): void {
    const all = [...this.tasks.values()]
    this.tasks.clear()
    all.forEach((fn) => fn())
  }
}

const grid = (): ThicknessGrid => ({ width: 2, height: 2, data: new Float32Array([0, 0.5, 0.5, 1]) })

const result = (): LampResult => ({
  shapeId: 'flat',
  parts: [],
  dimensionsMm: { widthMm: 1, depthMm: 1, heightMm: 1 },
  triangleCount: 0,
  warnings: [],
})

function setup() {
  const worker = new FakeWorker()
  const timers = new FakeTimers()
  const log = { results: [] as LampResult[], errors: [] as [GenerateErrorCode, string][], progress: [] as number[] }
  let created = 0
  const client = new LampGeneratorClient({
    createWorker: () => {
      created++
      return worker
    },
    setTimer: timers.set,
    clearTimer: timers.clear,
    onProgress: (f) => log.progress.push(f),
    onResult: (r) => log.results.push(r),
    onError: (c, m) => log.errors.push([c, m]),
  })
  return { worker, timers, log, client, created: () => created }
}

test('debounces: several quick requests send only the last one', () => {
  const { worker, timers, client } = setup()
  client.request('flat', { a: 1 }, grid())
  client.request('flat', { a: 2 }, grid())
  client.request('flat', { a: 3 }, grid())
  assert.equal(worker.generates().length, 0)
  timers.fire()
  assert.equal(worker.generates().length, 1)
  assert.deepEqual(worker.generates()[0].params, { a: 3 })
})

test('worker is created lazily on the first flush', () => {
  const { timers, client, created } = setup()
  client.request('flat', {}, grid())
  assert.equal(created(), 0)
  timers.fire()
  assert.equal(created(), 1)
})

test('sends a copy of the grid and keeps the caller grid intact', () => {
  const { worker, timers, client } = setup()
  const g = grid()
  client.request('flat', {}, g)
  timers.fire()
  const sent = worker.generates()[0]
  assert.notEqual(sent.thickness.data, g.data)
  assert.equal(g.data.length, 4)
  assert.deepEqual([...sent.thickness.data], [0, 0.5, 0.5, 1])
})

test('latest wins: starting a new request cancels the old one and ignores its reply', () => {
  const { worker, timers, log, client } = setup()
  client.request('flat', { n: 1 }, grid())
  timers.fire()
  const first = worker.generates()[0].id
  client.request('flat', { n: 2 }, grid())
  timers.fire()
  const second = worker.generates()[1].id
  assert.ok(second > first)
  assert.deepEqual(
    worker.sent.filter((m) => m.type === 'cancel'),
    [{ type: 'cancel', id: first }]
  )
  worker.reply({ type: 'result', id: first, result: result() })
  assert.equal(log.results.length, 0)
  worker.reply({ type: 'progress', id: first, fraction: 0.5, label: 'old' })
  assert.equal(log.progress.length, 0)
  worker.reply({ type: 'result', id: second, result: result() })
  assert.equal(log.results.length, 1)
})

test('reports progress and errors for the latest request; CANCELLED is silent', () => {
  const { worker, timers, log, client } = setup()
  client.request('heart', {}, grid())
  timers.fire()
  const id = worker.generates()[0].id
  worker.reply({ type: 'progress', id, fraction: 0.4, label: 'x' })
  assert.deepEqual(log.progress, [0.4])
  worker.reply({ type: 'error', id, code: 'NOT_IMPLEMENTED', message: 'being built' })
  assert.deepEqual(log.errors, [['NOT_IMPLEMENTED', 'being built']])
  client.request('heart', {}, grid())
  timers.fire()
  const id2 = worker.generates()[1].id
  worker.reply({ type: 'error', id: id2, code: 'CANCELLED', message: 'c' })
  assert.equal(log.errors.length, 1)
})

test('cancel() stops a pending request and invalidates the running one', () => {
  const { worker, timers, log, client } = setup()
  client.request('flat', {}, grid())
  timers.fire()
  const id = worker.generates()[0].id
  client.request('flat', {}, grid())
  client.cancel()
  timers.fire()
  assert.equal(worker.generates().length, 1)
  assert.ok(worker.sent.some((m) => m.type === 'cancel' && m.id === id))
  worker.reply({ type: 'result', id, result: result() })
  assert.equal(log.results.length, 0)
})

test('dispose() terminates the worker and ignores later requests', () => {
  const { worker, timers, client } = setup()
  client.request('flat', {}, grid())
  timers.fire()
  client.dispose()
  assert.equal(worker.terminated, true)
  client.request('flat', {}, grid())
  timers.fire()
  assert.equal(worker.generates().length, 1)
})

test('a crashing worker reports an error and is replaced on the next request', () => {
  const worker = new FakeWorker()
  const second = new FakeWorker()
  const workers = [worker, second]
  const timers = new FakeTimers()
  const errors: GenerateErrorCode[] = []
  const client = new LampGeneratorClient({
    createWorker: () => workers.shift() as FakeWorker,
    setTimer: timers.set,
    clearTimer: timers.clear,
    onError: (c) => errors.push(c),
  })
  client.request('flat', {}, grid())
  timers.fire()
  worker.onerror?.({})
  assert.deepEqual(errors, ['GENERATION_FAILED'])
  assert.equal(worker.terminated, true)
  client.request('flat', {}, grid())
  timers.fire()
  assert.equal(second.generates().length, 1)
})

// ---- dispatch (what runs inside the worker) ----

const request = (over: Partial<GenerateRequestMessage> = {}): GenerateRequestMessage => ({
  type: 'generate',
  id: 7,
  shapeId: 'flat',
  params: {},
  thickness: grid(),
  ...over,
})

function collect() {
  const out: WorkerResponse[] = []
  return { out, post: (m: WorkerResponse) => void out.push(m) }
}

test('dispatch: a shape without a generator answers NOT_IMPLEMENTED and never makes geometry', async () => {
  const { out, post } = collect()
  await runGeneration(request(), () => undefined, post, new Set())
  assert.equal(out.length, 1)
  assert.equal(out[0].type, 'error')
  assert.equal(out[0].type === 'error' && out[0].code, 'NOT_IMPLEMENTED')
})

test('dispatch: rejects unknown shapes and malformed grids', async () => {
  const bad = [
    request({ shapeId: 'torus' as never }),
    request({ thickness: { width: 2, height: 2, data: new Float32Array(3) } }),
    request({ thickness: { width: 1, height: 1, data: new Float32Array(1) } }),
    request({ thickness: undefined as never }),
  ]
  for (const req of bad) {
    const { out, post } = collect()
    await runGeneration(req, () => undefined, post, new Set())
    assert.equal(out[0].type === 'error' && out[0].code, 'INVALID_PARAMS')
  }
})

test('dispatch: runs a generator, reports progress, resolves params and counts triangles', async () => {
  const seen: Record<string, unknown> = {}
  const generate: GenerateFn = (ctx) => {
    seen.params = ctx.params
    ctx.onProgress(0.5, 'half')
    return {
      ...result(),
      parts: [{ name: 'lithophane', positions: new Float32Array(9), indices: new Uint32Array([0, 1, 2, 0, 2, 1]), colorHint: '#fff' }],
    }
  }
  const { out, post } = collect()
  await runGeneration(request({ params: { widthMm: 9999 } }), () => generate, post, new Set())
  assert.equal(out[0].type, 'progress')
  const last = out[out.length - 1]
  assert.equal(last.type, 'result')
  assert.equal(last.type === 'result' && last.result.triangleCount, 2)
  assert.equal((seen.params as Record<string, unknown>).widthMm, 300)
})

test('dispatch: cancellation is reported as CANCELLED and clears the id', async () => {
  const cancelled = new Set<number>()
  const generate: GenerateFn = async (ctx) => {
    cancelled.add(7)
    ctx.onProgress(0.2, 'x')
    return result()
  }
  const { out, post } = collect()
  await runGeneration(request(), () => generate, post, cancelled)
  const last = out[out.length - 1]
  assert.equal(last.type === 'error' && last.code, 'CANCELLED')
  assert.equal(cancelled.has(7), false)
})

test('dispatch: a throwing generator becomes GENERATION_FAILED', async () => {
  const generate: GenerateFn = () => {
    throw new Error('boom')
  }
  const { out, post } = collect()
  await runGeneration(request(), () => generate, post, new Set())
  assert.equal(out[0].type === 'error' && out[0].code, 'GENERATION_FAILED')
  assert.equal(out[0].type === 'error' && out[0].message, 'boom')
})
