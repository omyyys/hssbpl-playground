import { ConsoleStdout, Directory, File, OpenFile, PreopenDirectory, WASI } from '@bjorn3/browser_wasi_shim'
import type { Reply, Run } from './protocol'

declare const __STDLIB__: Record<string, string[]>
const send = (reply: Reply) => self.postMessage(reply)
const encoder = new TextEncoder()

async function load(base: string, interpreter: string) {
  async function fetchBytes(path: string) {
    const response = await fetch(new URL(interpreter + '/' + path, base))
    if (!response.ok) throw new Error(`${path} (HTTP ${response.status})`)
    return response.arrayBuffer()
  }
  const [module, library] = await Promise.all([
    fetchBytes('sbpl.wasm').then(bytes => WebAssembly.compile(bytes)),
    Promise.all(__STDLIB__[interpreter].map(async name => ({ name, bytes: await fetchBytes('std/' + name) }))),
  ])
  return { module, library }
}

const cache = new Map<string, Awaited<ReturnType<typeof load>>>()

// WASI writes are synchronous. Batch small writes while still streaming long runs.
function output(id: number) {
  let remaining = 1024 * 1024
  let nextUpdate = 0
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() }
  const pending = { stdout: '', stderr: '' }

  function flush() {
    if (pending.stdout || pending.stderr) send({ id, type: 'output', ...pending })
    pending.stdout = pending.stderr = ''
    nextUpdate = performance.now() + 32
  }

  function stream(key: keyof typeof pending) {
    return new ConsoleStdout(bytes => {
      const accepted = bytes.subarray(0, remaining)
      remaining -= accepted.length
      pending[key] += decoders[key].decode(accepted, { stream: true })
      if (accepted.length < bytes.length) throw new Error('Combined output exceeded 1 MiB.')
      if (performance.now() >= nextUpdate) flush()
    })
  }

  return {
    stdout: stream('stdout'),
    stderr: stream('stderr'),
    finish() {
      pending.stdout += decoders.stdout.decode()
      pending.stderr += decoders.stderr.decode()
      flush()
    },
  }
}

self.onmessage = async ({ data }: MessageEvent<Run>) => {
  const { id, base, interpreter, source, stdin } = data
  const io = output(id)
  let phase = 'Loading runtime failed'
  let started: number | undefined
  let result: Reply
  try {
    const runtime = cache.get(interpreter) ?? await load(base, interpreter)
    cache.set(interpreter, runtime)
    const { module, library } = runtime
    const std = new Directory(library.map(({ name, bytes }) => [name, new File(bytes.slice(0))]))
    const root = new PreopenDirectory('.', new Map<string, File | Directory>([
      ['main.sbpl', new File(encoder.encode(source))],
      ['std', std],
    ]))
    const wasi = new WASI(['sbpl', 'main.sbpl'], [], [
      new OpenFile(new File(encoder.encode(stdin))), io.stdout, io.stderr, root,
    ], { debug: false })
    const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi.wasiImport })
    phase = 'Execution failed'
    send({ id, type: 'running' })
    started = performance.now()
    const code = wasi.start(instance as Parameters<WASI['start']>[0])
    result = { id, type: 'exit', code, elapsedMs: performance.now() - started }
  } catch (error) {
    const elapsedMs = started === undefined ? undefined : performance.now() - started
    if (error instanceof WebAssembly.RuntimeError) phase = 'WebAssembly trap'
    result = { id, type: 'failure', message: phase + ' — ' + String(error), elapsedMs }
  }
  io.finish()
  send(result)
}
