import { createEditor } from './editor'
import { createRunner } from './runner'
import recursion from '../hssbpl/tests/shared/recursion.sbpl?raw'
import loops from '../hssbpl/tests/shared/loop_state.sbpl?raw'
import structs from './examples/structs.sbpl?raw'
import heap from './examples/heap.sbpl?raw'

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
}

const select = document.querySelector<HTMLSelectElement>('#examples')!
const interpreterButtons = [...document.querySelectorAll<HTMLButtonElement>('.runtime-choice')]
let interpreter = 'sbplsbpl'
const stdin = document.querySelector('textarea')!
const run = document.querySelector<HTMLButtonElement>('#run')!
const stop = document.querySelector<HTMLButtonElement>('#stop')!
const clear = document.querySelector<HTMLButtonElement>('#clear')!
const saved = document.querySelector('#saved')!
const status = document.querySelector('#status')!
const elapsed = document.querySelector('#elapsed')!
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

function reset() {
  stdout.textContent = stderr.textContent = detail.textContent = ''
  elapsed.textContent = '—'
  status.textContent = document.body.dataset.state = 'Ready'
}

let started: number
let ticker: number | undefined

function showTime(ms: number) {
  elapsed.textContent = ms < 1000 ? ms.toFixed(1) + ' ms' : (ms / 1000).toFixed(3) + ' s'
}

const runner = createRunner((state, message, elapsedMs) => {
  if (state === 'Running') {
    started = performance.now()
    showTime(0)
    ticker = window.setInterval(() => showTime(performance.now() - started), 50)
  } else if (ticker !== undefined) {
    clearInterval(ticker)
    ticker = undefined
    // Stopping or timing out terminates the worker before it can report a duration.
    showTime(elapsedMs ?? performance.now() - started)
  }
  const busy = state === 'Loading' || state === 'Running'
  run.disabled = select.disabled = clear.disabled = busy
  interpreterButtons.forEach(button => { button.disabled = busy })
  stop.disabled = !busy
  status.textContent = document.body.dataset.state = state
  const silent = state === 'Completed' && !stdout.textContent && !stderr.textContent
  detail.textContent = silent ? 'No output · ' + message : message ?? ''
}, (out, err) => {
  if (out) stdout.append(out)
  if (err) stderr.append(err)
})

interpreterButtons.forEach(button => {
  button.onclick = () => {
    interpreter = button.dataset.interpreter!
    interpreterButtons.forEach(choice => {
      choice.setAttribute('aria-pressed', String(choice === button))
    })
    reset()
  }
})

function start() {
  if (run.disabled) return
  reset()
  runner.run(interpreter, editor.state.doc.toString(), stdin.value)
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
