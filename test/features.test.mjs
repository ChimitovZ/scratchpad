import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { detect, formatText, languages } from '../src/renderer/format.mjs'
import { createUpdates } from '../src/updates.js'

test('JSON сохраняет числа, повторяющиеся ключи, пробелы в строках и escape-последовательности', async () => {
  const raw = String.raw`{"id":1234567890123456789012345,"id":1.20e-3,"s":"  a \u0041 "}`
  const pretty = await formatText(raw, 'json', 4)
  assert.ok(pretty.includes('\n    "id": 1234567890123456789012345'))
  assert.equal(await formatText(pretty, 'json', 4, true), raw)
  await assert.rejects(formatText('{"x":}', 'json', 2))
  const commented = '{/*test*/"x":1,}'
  assert.equal(detect(commented), 'jsonc')
  assert.match(await formatText(commented, 'jsonc', 2), /test/)
  await assert.rejects(formatText(commented, 'jsonc', 2, true))
})

test('Определение языка по содержимому и расширению', () => {
  for (const [mode, text] of Object.entries({
    text: 'привет', json: '[1,2]', js: 'const x = 1', ts: 'type Id = string',
    html: '<div>x</div>', xml: '<item/>', sql: 'SELECT 1', md: '# Заголовок',
    css: '.x { color:red }', py: 'def run():', yaml: 'foo: 3\nbar: 4'
  })) assert.equal(detect(text), mode)
  assert.equal(detect('plain', 'data.YML'), 'yaml')
  assert.equal(Object.keys(languages).length, 13)
})

test('Дополнительные форматтеры', async () => {
  for (const [mode, text] of Object.entries({
    js: 'const x=1', ts: 'const x:number=1', html: '<div>   hello  </div>',
    css: 'p{color:red}', md: '#   Title', yaml: 'x:    1', sql: 'select x from t'
  })) assert.notEqual(await formatText(text, mode, 2), text, mode)
})

test('Обновление только после скачивания и явного подтверждения', async () => {
  const mock = new EventEmitter()
  let installed = false
  mock.checkForUpdates = () => mock.emit('update-available', { version: '2' })
  mock.downloadUpdate = () => mock.emit('update-downloaded')
  mock.quitAndInstall = () => { installed = true }
  const updates = createUpdates(mock, '1', () => {})
  assert.equal(mock.autoDownload, false)
  assert.equal(mock.autoInstallOnAppQuit, false)
  await updates.run('idle')
  await updates.run('ready')
  assert.equal(updates.info.status, 'available')
  await updates.run('available')
  assert.equal(installed, false)
  await updates.run('ready')
  assert.equal(installed, true)
  mock.emit('error', new Error('offline'))
  assert.equal(updates.info.status, 'error')
  mock.checkForUpdates = () => mock.emit('update-not-available')
  await updates.run('error')
  assert.equal(updates.info.status, 'current')
})
