/**
 * Buffer-word completion and snippets are language-data sources, so they
 * must reach the editor as one source per provider.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { completeAnyWord } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { autocompletion } from '@codemirror/autocomplete'
import { completionSources } from '../src/renderer/src/core/autocomplete'

test('javascript has the buffer-word source plus the snippet sources', () => {
  const sources = completionSources('javascript')
  assert.equal(sources.length, 2)
  assert.ok(sources.includes(completeAnyWord))
  for (const source of sources) assert.equal(typeof source, 'function')
})

test('a language without snippets still provides buffer-word completion', () => {
  const sources = completionSources('text')
  assert.equal(sources.length, 1)
  assert.ok(sources.includes(completeAnyWord))
})

test('languageData exposes the sources to the editor', () => {
  const state = EditorState.create({
    doc: 'hello',
    extensions: [
      autocompletion(),
      EditorState.languageData.of(() => completionSources('javascript').map((source) => ({ autocomplete: source }))),
    ],
  })
  const sources = state.languageDataAt('autocomplete', 0)
  assert.equal(sources.length, 2)
  assert.ok(sources.includes(completeAnyWord))
})
