import { minimalSetup } from 'codemirror'
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView, Decoration, ViewPlugin, keymap, lineNumbers, highlightWhitespace,
  highlightSpecialChars, highlightTrailingWhitespace } from '@codemirror/view'
import { indentUnit, syntaxHighlighting, foldGutter, foldKeymap, bracketMatching } from '@codemirror/language'
import { indentWithTab, isolateHistory, simplifySelection, toggleComment, undo, redo } from '@codemirror/commands'
import { closeSearchPanel, openSearchPanel, searchKeymap, selectNextOccurrence, selectSelectionMatches,
  findNext, findPrevious, gotoLine, highlightSelectionMatches } from '@codemirror/search'
import { linter } from '@codemirror/lint'
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark'
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { sql } from '@codemirror/lang-sql'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { python } from '@codemirror/lang-python'
import { xml } from '@codemirror/lang-xml'
import { yaml } from '@codemirror/lang-yaml'
import { detect, languages, formatText, jsonErrors } from './format.mjs'

const modes = {
  text: () => [], json, jsonc: () => javascriptLanguage.configure({ top: 'SingleExpression' }),
  js: () => javascript({ jsx: true }), ts: () => javascript({ typescript: true, jsx: true }),
  md: markdown, sql, html, css, py: python, xml, yaml
}

function selectedSpaces(view) {
  const marks = []
  for (const range of view.state.selection.ranges) {
    if (range.empty) continue
    for (const visible of view.visibleRanges) {
      const start = Math.max(range.from, visible.from)
      const end = Math.min(range.to, visible.to)
      if (end <= start) continue
      for (const match of view.state.sliceDoc(start, end).matchAll(/ |\t/g)) {
        const cls = match[0] === '\t' ? 'cm-highlightTab' : 'cm-highlightSpace'
        const from = start + match.index
        marks.push(Decoration.mark({ class: cls }).range(from, from + match[0].length))
      }
    }
  }
  return Decoration.set(marks)
}

const selectionMarks = ViewPlugin.define(view => ({
  decorations: selectedSpaces(view),
  update(u) {
    if (u.docChanged || u.selectionSet || u.viewportChanged) this.decorations = selectedSpaces(u.view)
  }
}), { decorations: plugin => plugin.decorations })

const phrases = {
  Find: 'Поиск', Replace: 'Замена', next: 'Далее', previous: 'Назад', all: 'Все',
  'match case': 'Регистр', regexp: 'Рег. выражение', 'by word': 'Слово целиком',
  replace: 'Заменить', 'replace all': 'Заменить все', close: 'Закрыть', 'Go to line': 'К строке', go: 'Перейти'
}

export function createEditor(parent, state, onChange, say) {
  const options = new Compartment()
  const syntax = new Compartment()
  const theme = new Compartment()
  const language = document.getElementById('language')
  const position = document.getElementById('position')
  for (const [value, label] of Object.entries(languages)) language.add(new Option(label, value))
  let settings = state.settings
  if (!Object.hasOwn(languages, settings.language)) settings.language = 'auto'
  if (settings.indent !== 4) settings.indent = 2
  let mode, timer, filename = ''
  const view = new EditorView({
    parent, doc: state.draft,
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      EditorView.clickAddsSelectionRange.of(e => e.altKey || e.ctrlKey),
      EditorView.contentAttributes.of({ 'aria-label': 'Черновик', spellcheck: 'false' }),
      EditorState.phrases.of(phrases), bracketMatching(), highlightSelectionMatches(),
      keymap.of([...searchKeymap, indentWithTab, ...foldKeymap]), minimalSetup,
      options.of([]), syntax.of([]), theme.of([]),
      EditorView.updateListener.of(u => {
        if (u.docChanged || u.selectionSet) updatePosition()
        if (!u.docChanged) return
        onChange()
        if (u.transactions.some(t => t.isUserEvent('input.paste')) && u.startState.selection.main.to - u.startState.selection.main.from === u.startState.doc.length) filename = ''
        clearTimeout(timer)
        if (settings.language === 'auto' && !filename) timer = setTimeout(updateMode, 250)
      })
    ]
  })

  function updatePosition() {
    const { selection, doc } = view.state
    const pos = selection.main.head
    const line = doc.lineAt(pos)
    position.textContent = selection.ranges.length > 1 ? '×' + selection.ranges.length : 'Стр ' + line.number + ', Кол ' + (pos - line.from + 1)
  }

  function updateMode() {
    const auto = settings.language === 'auto'
    const next = auto ? detect(view.state.doc.toString(), filename) : settings.language
    language.options[0].text = auto ? 'Авто · ' + languages[next] : 'Авто'
    language.title = language.selectedOptions[0].text
    if (next === mode) return
    mode = next
    const extensions = [modes[mode]()]
    if (mode === 'json' || mode === 'jsonc') {
      extensions.push(linter(v => jsonErrors(v.state.doc.toString(), next === 'jsonc'), { delay: 350 }))
    }
    view.dispatch({ effects: syntax.reconfigure(extensions) })
  }

  function configure(s) {
    settings = s
    language.value = s.language
    const spaces = { all: highlightWhitespace(), selection: selectionMarks, trailing: highlightTrailingWhitespace() }
    view.dispatch({ effects: options.reconfigure([
      s.wrap ? EditorView.lineWrapping : [],
      s.numbers ? [lineNumbers(), foldGutter()] : [],
      spaces[s.spaces] || [],
      s.spaces === 'all' ? highlightSpecialChars({ addSpecialChars: /[\u00a0\u202f\ufeff]/g }) : [],
      indentUnit.of(' '.repeat(s.indent)), EditorState.tabSize.of(s.indent)
    ]) })
    updateMode()
    updatePosition()
  }

  async function format(compact = false) {
    const { doc, selection } = view.state
    const ranges = selection.ranges.filter(r => !r.empty)
    if (!ranges.length) ranges.push({ from: 0, to: doc.length })
    try {
      const changes = []
      for (const { from, to } of ranges) {
        const text = doc.sliceString(from, to)
        const kind = settings.language === 'auto' && !filename ? detect(text) : mode
        const insert = await formatText(text, kind, settings.indent, compact)
        if (text !== insert) changes.push({ from, to, insert })
      }
      if (view.state.doc !== doc) throw new Error('Текст изменился, повторите действие')
      if (changes.length) view.dispatch({ changes, annotations: isolateHistory.of('full'), scrollIntoView: true })
    } catch (e) {
      say(e.message.split('\n')[0], true)
    }
  }

  function shortcut(e) {
    if (e.key === 'Escape') return closeSearchPanel(view) || (view.hasFocus && simplifySelection(view))
    if (!view.hasFocus && !parent.contains(e.target)) return false
    if (e.key === 'F3') return (e.shiftKey ? findPrevious : findNext)(view)
    if (e.altKey && e.shiftKey && e.code === 'KeyF') { format(); return true }
    if (!e.ctrlKey) return false
    if (e.altKey && e.code === 'KeyJ') { format(true); return true }
    if (e.altKey) return false
    if (e.code === 'KeyH' || e.code === 'KeyF') {
      openSearchPanel(view)
      if (e.code === 'KeyH') parent.querySelector('[name=replace]')?.focus()
      return true
    }
    if (!view.hasFocus) return false
    if (e.shiftKey && e.code === 'KeyL') {
      if (view.state.selection.ranges.length > 1) simplifySelection(view)
      if (view.state.selection.main.empty) selectNextOccurrence(view)
    }
    const command = e.shiftKey ? { KeyL: selectSelectionMatches, KeyZ: redo }[e.code]
      : { KeyD: selectNextOccurrence, KeyG: gotoLine, Slash: toggleComment, KeyZ: undo, KeyY: redo }[e.code]
    if (!command) return false
    command(view)
    return true
  }

  return {
    configure, shortcut, format,
    focus: () => view.focus(),
    theme: dark => view.dispatch({ effects: theme.reconfigure(dark ? syntaxHighlighting(oneDarkHighlightStyle) : []) }),
    get value() { return view.state.doc.toString() },
    replace(text, name = '') {
      filename = name
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor: 0 }, annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.replace')] })
      updateMode()
    }
  }
}
