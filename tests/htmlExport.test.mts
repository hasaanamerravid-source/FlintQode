/**
 * HTML export must use the same sanitiser as the preview. A regex that only
 * removes <script> tags leaves event handlers and javascript: URLs alive.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { escapeHtml } from '../src/renderer/src/core/transforms'

const source = readFileSync(resolve(import.meta.dirname, '../src/renderer/src/core/builtinCommands.ts'), 'utf8')

test('HTML export sanitises markdown and escapes code', () => {
  assert.ok(source.includes('renderMarkdown(content)'))
  assert.ok(source.includes('escapeHtml(content)'))
  assert.ok(source.includes('escapeHtml(name)'))
  assert.equal(source.includes('body.replace(/<script'), false)
})

test('code and file names cannot inject markup', () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;')
  assert.equal(escapeHtml('<script>'), '&lt;script&gt;')
})
