import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from '@codemirror/commands'
import { HighlightStyle, StreamLanguage, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { tags } from '@lezer/highlight'

const sbpl = StreamLanguage.define({
  token(stream) {
    if (stream.eatSpace()) return null
    if (stream.match(/^;.*/)) return 'comment'
    if (stream.match(/^"(?:\\.|[^"\\])*"?|^'(?:\\.|[^'\\])*'?/)) return 'string'
    if (stream.match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)) return 'number'
    // SBPL permits punctuation inside words, including prelude names like int64??.
    if (stream.match(/^[\p{L}_][\p{L}\p{N}_&?!$()@.+*/-]*/u)) {
      const word = stream.current()
      if (/^(include|define|func|functype|struct|return|in|end|let|var|if|then|elif|else|while|do|break|continue|declare)$/.test(word)) return 'keyword'
      if (/^(int64|float64|char|any)$|^(ptr@|sizeof@)/.test(word)) return 'typeName'
      if (/^(dup|drop|swap|over|reach|print|argc|argv|envp|__syscall[0-6]__)$/.test(word)) return 'name.standard'
      return 'variableName'
    }
    if (stream.match(/^\(\)|^[+*/%=!<>&|?~@:-]+/)) return 'operator'
    stream.next()
    return null
  },
  languageData: { commentTokens: { line: ';' } },
})

const colors = HighlightStyle.define([
  { tag: tags.keyword, color: '#c5a1ff' },
  { tag: tags.string, color: '#a9d98e' },
  { tag: tags.number, color: '#ffb575' },
  { tag: tags.typeName, color: '#64d6cb' },
  { tag: tags.variableName, color: '#8cc7ff' },
  { tag: tags.standard(tags.name), color: '#f6cf86' },
  { tag: tags.operator, color: '#ff909e' },
  { tag: tags.comment, color: '#8e99a9', fontStyle: 'italic' },
])

export function createEditor(parent: HTMLElement, doc: string, onEdit: (text: string) => void) {
  return new EditorView({
    parent, doc,
    extensions: [
      lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(),
      history(), indentUnit.of('    '),
      keymap.of([
        {
          key: 'Tab',
          run(view) {
            const { state } = view
            if (!state.selection.main.empty) return indentMore(view)
            view.dispatch(state.replaceSelection(state.facet(indentUnit)), {
              scrollIntoView: true, userEvent: 'input.indent',
            })
            return true
          },
          shift: indentLess,
        },
        ...defaultKeymap, ...historyKeymap,
      ]),
      sbpl, syntaxHighlighting(colors),
      EditorView.theme({}, { dark: true }),
      EditorView.contentAttributes.of({ 'aria-label': 'SBPL source' }),
      EditorView.updateListener.of(update => {
        if (update.docChanged) onEdit(update.state.doc.toString())
        if (update.selectionSet || update.docChanged) {
          const pos = update.state.selection.main.head
          const line = update.state.doc.lineAt(pos)
          document.querySelector('#position')!.textContent = `Ln ${line.number}, Col ${pos - line.from + 1}`
        }
      }),
    ],
  })
}
