import type {
  GenerateErrorCode,
  GenerateFn,
  GenerateRequestMessage,
  LampResult,
  LampShapeId,
  WorkerResponse,
} from '../types'
import { isLampShapeId } from '../shapes/registry'
import { resolveParams } from './params'

export type Post = (message: WorkerResponse, transfer?: Transferable[]) => void
export type GeneratorLookup = (id: LampShapeId) => GenerateFn | undefined

class CancelledError extends Error {}

function triangleCount(result: LampResult): number {
  return result.parts.reduce((sum, p) => sum + Math.floor(p.indices.length / 3), 0)
}

function transferablesOf(result: LampResult): Transferable[] {
  const list: Transferable[] = []
  for (const part of [...result.parts, ...(result.previewParts ?? [])]) {
    list.push(part.positions.buffer as ArrayBuffer, part.indices.buffer as ArrayBuffer)
  }
  return list
}

// Runs one generate request and reports through `post`. Pure of any Worker globals, so it
// can be tested directly and is what generator.worker.ts calls.
export async function runGeneration(
  request: GenerateRequestMessage,
  lookup: GeneratorLookup,
  post: Post,
  cancelled: Set<number>
): Promise<void> {
  const { id } = request
  const fail = (code: GenerateErrorCode, message: string) => post({ type: 'error', id, code, message })
  const isCancelled = () => cancelled.has(id)

  if (!isLampShapeId(request.shapeId)) return fail('INVALID_PARAMS', 'Unknown lamp shape.')
  const grid = request.thickness
  if (
    !grid ||
    !(grid.data instanceof Float32Array) ||
    grid.width < 2 ||
    grid.height < 2 ||
    grid.data.length !== grid.width * grid.height
  ) {
    return fail('INVALID_PARAMS', 'The photo data is not valid.')
  }

  const generate = lookup(request.shapeId)
  if (!generate) return fail('NOT_IMPLEMENTED', 'This lamp shape is still being built.')

  const { params } = resolveParams(request.shapeId, request.params)

  try {
    const result = await generate({
      shapeId: request.shapeId,
      params,
      thickness: grid,
      onProgress: (fraction, label) => {
        if (isCancelled()) throw new CancelledError()
        post({ type: 'progress', id, fraction: Math.min(1, Math.max(0, fraction)), label })
      },
      isCancelled,
    })
    if (isCancelled()) return fail('CANCELLED', 'Cancelled.')
    const finished: LampResult = { ...result, triangleCount: triangleCount(result) }
    post({ type: 'result', id, result: finished }, transferablesOf(finished))
  } catch (err) {
    if (err instanceof CancelledError || isCancelled()) return fail('CANCELLED', 'Cancelled.')
    fail('GENERATION_FAILED', err instanceof Error ? err.message : 'The lamp could not be generated.')
  } finally {
    cancelled.delete(id)
  }
}
