import type {
  GenerateErrorCode,
  LampParams,
  LampResult,
  LampShapeId,
  ThicknessGrid,
  WorkerRequest,
  WorkerResponse,
} from '../types'

export interface WorkerLike {
  postMessage(message: WorkerRequest, transfer?: Transferable[]): void
  terminate(): void
  onmessage: ((event: { data: WorkerResponse }) => void) | null
  onerror: ((event: unknown) => void) | null
}

export interface LampGeneratorClientOptions {
  createWorker: () => WorkerLike
  debounceMs?: number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  onStart?: (id: number) => void
  onProgress?: (fraction: number, label: string) => void
  onResult?: (result: LampResult) => void
  onError?: (code: GenerateErrorCode, message: string) => void
}

interface PendingRequest {
  shapeId: LampShapeId
  params: LampParams
  thickness: ThicknessGrid
}

// Main-thread side of the generator worker.
// - Requests are debounced.
// - Latest wins: starting a new request cancels the running one and any reply for an older
//   request is ignored.
// - The worker is created on first use and terminated on dispose().
export class LampGeneratorClient {
  private readonly opts: LampGeneratorClientOptions
  private worker: WorkerLike | null = null
  private pending: PendingRequest | null = null
  private timer: unknown = null
  private seq = 0
  private latestId = 0
  private inFlightId: number | null = null
  private disposed = false

  constructor(options: LampGeneratorClientOptions) {
    this.opts = options
  }

  request(shapeId: LampShapeId, params: LampParams, thickness: ThicknessGrid): void {
    if (this.disposed) return
    this.pending = { shapeId, params, thickness }
    this.clearTimer()
    const set = this.opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
    this.timer = set(() => this.flush(), this.opts.debounceMs ?? 150)
  }

  cancel(): void {
    this.clearTimer()
    this.pending = null
    this.cancelInFlight()
    this.latestId = ++this.seq
  }

  dispose(): void {
    this.cancel()
    this.disposed = true
    if (this.worker) {
      this.worker.onmessage = null
      this.worker.onerror = null
      this.worker.terminate()
      this.worker = null
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      const clear = this.opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>))
      clear(this.timer)
      this.timer = null
    }
  }

  private cancelInFlight(): void {
    if (this.inFlightId !== null && this.worker) {
      // A build runs without pausing, so a 'cancel' message is only read when it has finished: the old builds of every
      // change would queue up and the newest one (a second picture, a slider) would show up minutes late.
      // Stopping the worker ends the old build now; the next request starts a fresh one.
      this.worker.postMessage({ type: 'cancel', id: this.inFlightId })
      this.worker.onmessage = null
      this.worker.onerror = null
      this.worker.terminate()
      this.worker = null
    }
    this.inFlightId = null
  }

  private ensureWorker(): WorkerLike {
    if (this.worker) return this.worker
    const worker = this.opts.createWorker()
    worker.onmessage = (event) => this.handle(event.data)
    worker.onerror = () => {
      this.inFlightId = null
      if (this.worker) {
        this.worker.onmessage = null
        this.worker.onerror = null
        this.worker.terminate()
        this.worker = null
      }
      this.opts.onError?.('GENERATION_FAILED', 'The 3D builder stopped unexpectedly. Please try again.')
    }
    this.worker = worker
    return worker
  }

  private flush(): void {
    this.timer = null
    const job = this.pending
    if (!job || this.disposed) return
    this.pending = null

    // stop the running build first (this replaces its worker), then send the new request to a live worker
    this.cancelInFlight()
    const worker = this.ensureWorker()
    const id = ++this.seq
    this.latestId = id
    this.inFlightId = id
    // Copy so the caller keeps its grid; the copy is transferred to the worker.
    const data = new Float32Array(job.thickness.data)
    // pictures for the other faces travel the same way (copied, then transferred)
    const more = job.thickness.more?.map((g) => (g ? { width: g.width, height: g.height, data: new Float32Array(g.data) } : null))
    const transfer = [data.buffer, ...(more ?? []).flatMap((g) => (g ? [g.data.buffer] : []))]
    this.opts.onStart?.(id)
    worker.postMessage(
      {
        type: 'generate',
        id,
        shapeId: job.shapeId,
        params: job.params,
        thickness: { width: job.thickness.width, height: job.thickness.height, data, ...(more ? { more } : {}) },
      },
      transfer
    )
  }

  private handle(message: WorkerResponse): void {
    if (message.id !== this.latestId) return
    if (message.type === 'progress') {
      this.opts.onProgress?.(message.fraction, message.label)
      return
    }
    this.inFlightId = null
    if (message.type === 'result') {
      this.opts.onResult?.(message.result)
      return
    }
    if (message.code === 'CANCELLED') return
    this.opts.onError?.(message.code, message.message)
  }
}
