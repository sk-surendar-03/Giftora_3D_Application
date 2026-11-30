/// <reference lib="webworker" />
import Module from 'manifold-3d'
import type { WorkerRequest, WorkerResponse } from '../types'
import { getGenerator } from '../shapes/generators'
import { runGeneration } from './dispatch'
import { setManifoldLoader } from './manifold'
import { configureLithoboxWasm } from '../shapes/cylinder'

// Giftora serves manifold.wasm from public/ at the site root (the keychain builder uses the same file).
setManifoldLoader(async () => {
  const wasm = await Module({ locateFile: () => '/manifold.wasm' })
  wasm.setup()
  return wasm
})

// the cylinder lamp runs Lithobox's engine, which loads the same file
configureLithoboxWasm(() => '/manifold.wasm')

const cancelled = new Set<number>()
const scope = self as unknown as DedicatedWorkerGlobalScope

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const message = event.data
  if (message.type === 'cancel') {
    cancelled.add(message.id)
    return
  }
  if (message.type === 'generate') {
    void runGeneration(
      message,
      getGenerator,
      (response: WorkerResponse, transfer?: Transferable[]) => scope.postMessage(response, transfer ?? []),
      cancelled
    )
  }
}
