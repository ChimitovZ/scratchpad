import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

test('Редактор, горячие клавиши, форматирование выделения, сохранение и обновление', async t => {
  const html = readFileSync('src/renderer/index.html', 'utf8')
  const { window } = new JSDOM(html, { pretendToBeVisual: true })
  for (const key of ['window', 'document', 'MutationObserver', 'Option', 'Window', 'HTMLElement', 'Node']) globalThis[key] = window[key]
  const draft = 'тест тест тест {"n":12345678901234567890}'
  let hidden = 0, saved, updated, saveOK = true
  const settings = { language: 'auto', spaces: 'off', fontSize: 14, indent: 2, wrap: true, hotkey: 'Ctrl+Space' }
  window.api = {
    init: async () => ({ settings, draft, icons: {}, dark: true, update: { status: 'ready' } }),
    onUpdate() {}, onShowUpdates() {}, onFocus() {}, onFlush() {}, onTheme() {},
    saveDraftSync(text) { saved = text; return { ok: saveOK } },
    saveSettings() {}, hide() { hidden++ }, update(status) { updated = status }
  }
  await import('../src/renderer/renderer.js')
  const { EditorView } = await import('@codemirror/view')
  const view = EditorView.findFromDOM(document.querySelector('.cm-content'))
  t.after(() => { view.destroy(); window.close() })
  function press(key, code, ctrlKey = false, shiftKey = false) {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {
      key, code, ctrlKey, shiftKey, bubbles: true, cancelable: true
    }))
  }
  press('в', 'KeyD', true)
  press('в', 'KeyD', true)
  assert.equal(view.state.selection.ranges.length, 2)
  press('а', 'KeyF', true)
  assert.ok(document.querySelector('.cm-search'))
  press('Escape', 'Escape')
  assert.equal(document.querySelector('.cm-search'), null)
  press('Escape', 'Escape')
  assert.equal(view.state.selection.ranges.length, 1)
  assert.equal(hidden, 0)
  press('р', 'KeyH', true)
  assert.equal(document.activeElement.name, 'replace')
  press('Escape', 'Escape')
  view.dispatch({ selection: { anchor: draft.indexOf('{'), head: draft.length } })
  document.getElementById('format').click()
  await Promise.resolve()
  assert.equal(view.state.doc.toString(), 'тест тест тест {\n  "n": 12345678901234567890\n}')
  press('я', 'KeyZ', true)
  assert.equal(view.state.doc.toString(), draft)
  for (const id of ['language', 'spaces']) {
    const select = document.getElementById(id)
    for (const option of select.options) {
      select.value = option.value
      select.dispatchEvent(new window.Event('change'))
      assert.equal(settings[id], option.value)
    }
  }
  press('ц', 'KeyW', true)
  assert.equal(hidden, 1)
  assert.equal(saved, draft)
  saveOK = false
  document.getElementById('update').click()
  assert.equal(updated, undefined)
  saveOK = true
  document.getElementById('update').click()
  assert.equal(updated, 'ready')
})
