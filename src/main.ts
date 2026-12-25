import { createEditor } from './editor'
import type { Mode } from './protocol'
import { createRunner } from './runner'
import recursion from './examples/recursion.sbpl?raw'
import loops from './examples/loops.sbpl?raw'
import structs from './examples/structs.sbpl?raw'
import heap from './examples/heap.sbpl?raw'
import mapFilter from './examples/map_filter.sbpl?raw'
import linalg from './examples/linalg.sbpl?raw'

const square = `include "stdio.sbpl"

func square int64 : int64 in
    dup *
end

5 square puti64`

const examples = {
  Square: square,
  Recursion: recursion,
  Loops: loops,
  Structs: structs,
  'Heap memory': heap,
  'Map and filter': mapFilter,
  'Linear algebra': linalg,
}

const select = document.querySelector<HTMLSelectElement>('#examples')!
const stdin = document.querySelector('textarea')!
const run = document.querySelector<HTMLButtonElement>('#run')!
const interpreter = document.querySelector<HTMLButtonElement>('#interpreter')!
const compiler = document.querySelector<HTMLButtonElement>('#compiler')!
const stop = document.querySelector<HTMLButtonElement>('#stop')!
const clear = document.querySelector<HTMLButtonElement>('#clear')!
const saved = document.querySelector('#saved')!
const status = document.querySelector('#status')!
const elapsed = document.querySelector('#elapsed')!
const compilation = document.querySelector<HTMLElement>('#compilation')!
const compiled = document.querySelector('#compiled')!
const detail = document.querySelector('#detail')!
const stdout = document.querySelector('#stdout')!
const stderr = document.querySelector('#stderr')!
const draft = 'sbpl.source'

let initial = square
try {
  initial = localStorage.getItem(draft) ?? square
} catch {
  saved.textContent = 'Local storage unavailable'
}

for (const [name, text] of Object.entries(examples)) {
  select.add(new Option(name, text.trimEnd().replaceAll('\r\n', '\n')))
}

function showExample(text: string) {
  select.value = text
  if (select.selectedIndex === -1) select.value = ''
}

showExample(initial)
const editor = createEditor(document.querySelector('#editor')!, initial, text => {
  showExample(text)
  try {
    localStorage.setItem(draft, text)
    saved.textContent = 'Saved locally'
  } catch {
    saved.textContent = 'Could not save draft'
  }
})

select.onchange = () => {
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: select.value },
    selection: { anchor: 0 }, scrollIntoView: true,
  })
  reset()
  editor.focus()
}

let mode: Mode = 'interpreter'

function setMode(next: Mode) {
  if (mode === next) return
  mode = next
  interpreter.ariaPressed = String(mode === 'interpreter')
  compiler.ariaPressed = String(mode === 'compiler')
  compilation.hidden = mode !== 'compiler'
  reset()
}

interpreter.onclick = () => setMode('interpreter')
compiler.onclick = () => setMode('compiler')

function reset() {
  stdout.textContent = stderr.textContent = detail.textContent = ''
  compiled.textContent = elapsed.textContent = '—'
  status.textContent = document.body.dataset.state = 'Ready'
}

let started: number
let ticker: number | undefined
let activeTimer: Element

function showTime(ms: number) {
  activeTimer.textContent = ms < 1000 ? ms.toFixed(1) + ' ms' : (ms / 1000).toFixed(3) + ' s'
}

const runner = createRunner((state, message, elapsedMs) => {
  if (ticker !== undefined) {
    clearInterval(ticker)
    ticker = undefined
    // Stopping or timing out terminates the worker before it can report a duration.
    showTime(elapsedMs ?? performance.now() - started)
  }
  if (state === 'Compiling' || state === 'Running') {
    activeTimer = state === 'Compiling' ? compiled : elapsed
    started = performance.now()
    showTime(0)
    ticker = window.setInterval(() => showTime(performance.now() - started), 50)
  }
  const busy = state === 'Loading' || state === 'Compiling' || state === 'Running'
  interpreter.disabled = compiler.disabled = run.disabled = select.disabled = clear.disabled = busy
  stop.disabled = !busy
  status.textContent = document.body.dataset.state = state
  const silent = state === 'Completed' && !stdout.textContent && !stderr.textContent
  detail.textContent = silent ? 'No output · ' + message : message ?? ''
}, (out, err) => {
  if (out) stdout.append(out)
  if (err) stderr.append(err)
})

function start() {
  if (run.disabled) return
  reset()
  runner.run(mode, editor.state.doc.toString(), stdin.value)
}

clear.onclick = reset
run.onclick = start
stop.onclick = runner.stop
const dialog = document.querySelector('dialog')!
document.querySelector<HTMLButtonElement>('#info')!.onclick = () => dialog.showModal()
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !dialog.open) {
    event.preventDefault()
    if (!event.repeat) start()
  }
})

document.querySelector<HTMLButtonElement>('#copy')!.onclick = async () => {
  try {
    await navigator.clipboard.writeText(editor.state.doc.toString())
    saved.textContent = 'Source copied'
  } catch {
    saved.textContent = 'Clipboard unavailable'
  }
}
