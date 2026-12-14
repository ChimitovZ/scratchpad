import { applyEdits, createScanner, format, printParseErrorCode, SyntaxKind, visit } from 'jsonc-parser'

export const languages = {
  auto: 'Авто', text: 'Plain Text', json: 'JSON', jsonc: 'JSONC', js: 'JavaScript',
  ts: 'TypeScript', html: 'HTML', css: 'CSS', sql: 'SQL', xml: 'XML',
  md: 'Markdown', py: 'Python', yaml: 'YAML'
}

export function jsonErrors(text, comments) {
  const errors = []
  visit(text, {
    onError(code, offset, length) {
      if (errors.length < 20) errors.push({
        from: offset, to: Math.min(text.length, offset + length),
        severity: 'error', message: printParseErrorCode(code)
      })
    }
  }, { disallowComments: !comments, allowTrailingComma: comments })
  return errors
}

export function detect(text, name = '') {
  const ext = name.split('.').pop().toLowerCase()
  const fileMode = { mjs: 'js', cjs: 'js', jsx: 'js', tsx: 'ts', yml: 'yaml', htm: 'html', svg: 'xml' }[ext] || ext
  if (name.includes('.') && Object.hasOwn(languages, fileMode)) return fileMode
  const s = text.slice(0, 4096).trimStart()
  if (/^(?:[{\[]|\/\/|\/\*)/.test(s)) {
    if (!jsonErrors(text, false).length) return 'json'
    if (!jsonErrors(text, true).length) return 'jsonc'
    if (/^\{\s*"[^"]*"\s*:/.test(s)) return 'json'
  }
  if (/^<(?:!doctype html|html|head|body|div|p|button|table|span|section|a|form|input|ul|script|style)\b/i.test(s)) return 'html'
  if (/^<(?:\?xml|[\w:-]+[\s/>])/.test(s)) return 'xml'
  if (/^(?:select\s+.+|insert\s+into|update\s+\S+\s+set|delete\s+from|create\s+(?:table|view)|with\s+\w+\s+as\b)/i.test(s)) return 'sql'
  if (/^(?:export\s+)?(?:interface\s+\w+\s*\{|type\s+\w+\s*=|(?:const|let|var)\s+\w+\s*:)/.test(s)) return 'ts'
  if (/^(?:export\s+)?(?:(?:const|let|var)\s+\w+\s*=|(?:async\s+)?function\b|console\.|import .+ from )/.test(s)) return 'js'
  if (/^(?:def\s+\w+\(|from\s+\S+\s+import |print\(|class\s+\w+.*:)/.test(s)) return 'py'
  if (/^(?:#{1,6}\s|[~]{3}|[\x60]{3}|[-*] \[[ x]\])/.test(s)) return 'md'
  if (/^[.#\w-][^{\n]*\{\s*[\w-]+\s*:/.test(s)) return 'css'
  if (/^(?:---\s*\n)?[\w-]+:.*\n\s*[\w-]+:/.test(s)) return 'yaml'
  return 'text'
}

export async function formatText(text, mode, indent, compact = false) {
  if (!text.trim()) return text
  if (compact || mode === 'json' || mode === 'jsonc' || mode === 'text') {
    const [error] = jsonErrors(text, !compact && mode !== 'json')
    if (error) {
      const lines = text.slice(0, error.from).split('\n')
      throw new Error('Ошибка JSON, строка ' + lines.length + ', столбец ' + (lines.at(-1).length + 1))
    }
    if (!compact) return applyEdits(text, format(text, undefined, { insertSpaces: true, tabSize: indent, eol: '\n' }))
    const scanner = createScanner(text, true)
    const parts = []
    while (scanner.scan() !== SyntaxKind.EOF) parts.push(text.slice(scanner.getTokenOffset(), scanner.getPosition()))
    return parts.join('')
  }
  if (mode === 'sql') {
    const sql = await import('sql-formatter')
    return sql.format(text, { tabWidth: indent })
  }
  const parser = { js: 'babel', ts: 'typescript', html: 'html', css: 'css', md: 'markdown', yaml: 'yaml' }[mode]
  if (!parser) throw new Error('Нет форматтера для ' + languages[mode])
  const prettier = await import('prettier/standalone')
  const plugins = []
  if (mode === 'js' || mode === 'ts') {
    plugins.push(await import('prettier/plugins/estree'))
    plugins.push(mode === 'js' ? await import('prettier/plugins/babel') : await import('prettier/plugins/typescript'))
  }
  if (mode === 'html') plugins.push(await import('prettier/plugins/html'))
  if (mode === 'css') plugins.push(await import('prettier/plugins/postcss'))
  if (mode === 'md') plugins.push(await import('prettier/plugins/markdown'))
  if (mode === 'yaml') plugins.push(await import('prettier/plugins/yaml'))
  const result = await prettier.format(text, { parser, plugins, tabWidth: indent })
  return text.endsWith('\n') ? result : result.trimEnd()
}
