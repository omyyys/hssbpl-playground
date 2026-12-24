import type { Reply, Run } from './protocol'

export type Status = 'Ready' | 'Loading' | 'Running' | 'Completed' | 'Stopped' | 'Error'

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

  function receive({ data }: MessageEvent<Reply>) {
    if (data.id !== active) return
    switch (data.type) {
      case 'running':
        clearTimeout(timer)
        timer = window.setTimeout(() => finish('Error', 'Execution timed out after 5 seconds.'), 5000)
        status('Running')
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

  function run(interpreter: string, source: string, stdin: string) {
    if (active) return
    for (const [name, value] of Object.entries({ Source: source, Stdin: stdin })) {
      if (new TextEncoder().encode(value).length > 256 * 1024) {
        finish('Error', name + ' exceeds 256 KiB.')
        return
      }
    }

    active = ++sequence
    status('Loading')
    timer = window.setTimeout(() => finish('Error', 'Startup timed out after 30 seconds.'), 30000)
    try {
      worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = receive
      const failed = (event: Event) => {
        if (active && event.target === worker) finish('Error', 'Worker failed to load or communicate.')
      }
      worker.onerror = failed
      worker.onmessageerror = failed
      const base = new URL(import.meta.env.BASE_URL, document.baseURI).href
      worker.postMessage({ id: active, base, interpreter, source, stdin } satisfies Run)
    } catch (error) {
      finish('Error', 'Worker failed — ' + String(error))
    }
  }

  return { run, stop: () => finish('Stopped') }
}
