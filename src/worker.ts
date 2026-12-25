import { ConsoleStdout, Directory, File, OpenFile, PreopenDirectory, WASI } from '@bjorn3/browser_wasi_shim'
import type wabt from 'wabt'
import type { Mode, Reply, Run } from './protocol'

declare const __STDLIB__: string[]
const send = (reply: Reply) => self.postMessage(reply)
const encoder = new TextEncoder()

type Library = { name: string, bytes: ArrayBuffer }[]
const modules: Partial<Record<Mode, Promise<WebAssembly.Module>>> = {}
let library: Promise<Library> | undefined
let assembler: ReturnType<typeof wabt> | undefined

function load(base: string, mode: Mode) {
  async function fetchBytes(path: string) {
    const response = await fetch(new URL(path, base))
    if (!response.ok) throw new Error(`${path} (HTTP ${response.status})`)
    return response.arrayBuffer()
  }
  const path = mode === 'compiler' ? 'compiler.wasm' : 'sbpl.wasm'
  modules[mode] ??= fetchBytes(path).then(bytes => WebAssembly.compile(bytes))
  library ??= Promise.all(__STDLIB__.map(async name => ({ name, bytes: await fetchBytes('std/' + name) })))
  if (mode === 'interpreter') return Promise.all([modules[mode], library])
  assembler ??= import('wabt').then(module => module.default())
  return Promise.all([modules[mode], library, assembler])
}

function standardLibrary(library: Library) {
  const std = new Directory([])
  for (const { name, bytes } of library) {
    const parts = name.split('/')
    const filename = parts.pop()!
    let dir = std
    for (const part of parts) {
      const child = dir.contents.get(part) ?? new Directory([])
      if (!(child instanceof Directory)) throw new Error('Invalid library path: ' + name)
      dir.contents.set(part, child)
      dir = child
    }
    dir.contents.set(filename, new File(bytes.slice(0)))
  }
  return std
}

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

async function command(module: WebAssembly.Module, wasi: WASI) {
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi.wasiImport })
  return () => wasi.start(instance as Parameters<WASI['start']>[0])
}

function assemble(tool: Awaited<ReturnType<typeof wabt>>, text: string) {
  const wat = tool.parseWat('main.wat', text)
  try {
    return WebAssembly.compile(wat.toBinary({}).buffer.slice())
  } finally {
    wat.destroy()
  }
}

self.onmessage = async ({ data }: MessageEvent<Run>) => {
  const { id, mode, base, source, stdin } = data
  const io = output(id)
  let phase = 'Loading runtime failed'
  let started: number | undefined
  let result: Reply
  try {
    const [module, files, tool] = await load(base, mode)
    const root = new PreopenDirectory('.', new Map<string, File | Directory>([
      ['main.sbpl', new File(encoder.encode(source))],
      ['std', standardLibrary(files)],
    ]))
    const input = new OpenFile(new File(encoder.encode(stdin)))
    const args = ['sbpl', 'main.sbpl']
    let run
    let compileMs
    if (tool) {
      // Compiler stdout is WAT, kept separate from program output and its byte budget.
      let text = ''
      const decoder = new TextDecoder()
      const wat = new ConsoleStdout(bytes => { text += decoder.decode(bytes) })
      const compile = await command(module, new WASI(args, [], [
        new OpenFile(new File([])), wat, io.stderr, root,
      ], { debug: false }))
      phase = 'Compilation failed'
      send({ id, type: 'compiling' })
      started = performance.now()
      const code = compile()
      if (code !== 0) throw new Error('Exit code ' + code)
      const program = await assemble(tool, text)
      // Give the generated program only its own arguments and standard streams.
      run = await command(program, new WASI(['main.sbpl'], [], [input, io.stdout, io.stderr], { debug: false }))
      compileMs = performance.now() - started
    } else {
      run = await command(module, new WASI(args, [], [input, io.stdout, io.stderr, root], { debug: false }))
    }
    phase = 'Execution failed'
    send({ id, type: 'running', compileMs })
    started = performance.now()
    const code = run()
    result = { id, type: 'exit', code, elapsedMs: performance.now() - started }
  } catch (error) {
    const elapsedMs = started === undefined ? undefined : performance.now() - started
    if (error instanceof WebAssembly.RuntimeError) phase += ' — WebAssembly trap'
    const reason = error instanceof Error ? error.message : String(error)
    result = { id, type: 'failure', message: phase + ' — ' + reason, elapsedMs }
  }
  io.finish()
  send(result)
}
