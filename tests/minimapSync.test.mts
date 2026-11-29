/**
 * The minimap must follow editor events instead of polling on a timer. This is
 * the difference between a quiet idle editor and constant work on slow hardware.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const minimap = readFileSync(resolve(root, 'src/renderer/src/components/editor/Minimap.tsx'), 'utf8')
const editor = readFileSync(resolve(root, 'src/renderer/src/components/editor/CodeEditor.tsx'), 'utf8')

test('the minimap does not poll the document on a timer', () => {
  assert.equal(minimap.includes('setInterval'), false)
  assert.equal(minimap.includes('props.revision'), true)
})

test('the editor reports document and viewport activity to the minimap', () => {
  assert.ok(editor.includes('update.docChanged || update.viewportChanged'))
  assert.ok(editor.includes('props.onEditorActivity?.()'))
})
