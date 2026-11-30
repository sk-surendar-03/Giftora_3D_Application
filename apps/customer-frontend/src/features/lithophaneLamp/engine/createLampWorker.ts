// Kept separate from workerClient.ts so unit tests never evaluate `import.meta.url`.
export function createLampWorker(): Worker {
  return new Worker(new URL('./generator.worker.ts', import.meta.url), { type: 'module' })
}
