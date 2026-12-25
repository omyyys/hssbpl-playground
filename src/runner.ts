import type { Mode, Reply, Run } from './protocol'

export type Status = 'Ready' | 'Loading' | 'Compiling' | 'Running' | 'Completed' | 'Stopped' | 'Error'

export function createRunner(
  status: (state: Status, detail?: string, elapsedMs?: number) => void,
  output: (stdout: string, stderr: string) => void,
) {
  let worker: Worker | undefined
  let timer: number
  let sequence = 0
  let active = 0

  function finish(state: Status, detail?: string, elapsedMs?: number) {
    clearTimeout(timer)
    active = 0
    if (state !== 'Completed') {
      worker?.terminate()
      worker = undefined
    }
    status(state, detail, elapsedMs)
  }

  function deadline(phase: string, seconds: number) {
    clearTimeout(timer)
    const message = `${phase} timed out after ${seconds} seconds.`
    timer = window.setTimeout(() => finish('Error', message), seconds * 1000)
  }

  function receive({ data }: MessageEvent<Reply>) {
    if (data.id !== active) return
    switch (data.type) {
      case 'compiling':
        deadline('Compilation', 5)
        status('Compiling')
        break
      case 'running':
        deadline('Execution', 5)
        status('Running', undefined, data.compileMs)
        break
      case 'output':
        output(data.stdout, data.stderr)
        break
      case 'exit':
        finish(data.code === 0 ? 'Completed' : 'Error', 'Exit code ' + data.code, data.elapsedMs)
        break
      case 'failure':
        finish('Error', data.message, data.elapsedMs)
    }
  }

  function run(mode: Mode, source: string, stdin: string) {
    if (active) return
    for (const [name, value] of Object.entries({ Source: source, Stdin: stdin })) {
      if (new TextEncoder().encode(value).length > 256 * 1024) {
        finish('Error', name + ' exceeds 256 KiB.')
        return
      }
    }

    active = ++sequence
    status('Loading')
    deadline('Startup', 30)
    try {
      worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = receive
      const failed = (event: Event) => {
        if (active && event.target === worker) finish('Error', 'Worker failed to load or communicate.')
      }
      worker.onerror = failed
      worker.onmessageerror = failed
      const base = new URL(import.meta.env.BASE_URL, document.baseURI).href
      worker.postMessage({ id: active, mode, base, source, stdin } satisfies Run)
    } catch (error) {
      finish('Error', 'Worker failed — ' + String(error))
    }
  }

  return { run, stop: () => finish('Stopped') }
}
