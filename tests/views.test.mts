/**
 * The view registry keeps every pane of a split view, and the focused pane is
 * the one commands act on.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { EditorView } from '@codemirror/view'
import {
  getGroupViews,
  getViews,
  getView,
  joinGroup,
  peersOf,
  registerView,
  setActiveView,
} from '../src/renderer/src/core/views'

const fake = (name: string) => ({ id: name }) as unknown as EditorView

test('a tab can register two views and unregister the first without losing the second', () => {
  const first = fake('first')
  const second = fake('second')
  const unFirst = registerView('tab', first)
  const unSecond = registerView('tab', second)
  assert.equal(getViews('tab').length, 2)
  unFirst()
  assert.equal(getViews('tab').length, 1)
  assert.equal(getViews('tab')[0], second)
  unSecond()
  assert.equal(getViews('tab').length, 0)
  assert.equal(getView('tab'), undefined)
})

test('focus marks the focused pane, split peers still list both', () => {
  const first = fake('first')
  const second = fake('second')
  registerView('tab', first)
  registerView('tab', second)
  setActiveView('tab', first)
  assert.equal(getView('tab'), first)

  const leaveFirst = joinGroup('split-tab', first)
  const leaveSecond = joinGroup('split-tab', second)
  assert.equal(getGroupViews('split-tab').length, 2)
  assert.deepEqual(peersOf('split-tab', first), [second])
  assert.deepEqual(peersOf('split-tab', second), [first])
  leaveFirst()
  assert.deepEqual(getGroupViews('split-tab'), [second])
  leaveSecond()
  assert.deepEqual(getGroupViews('split-tab'), [])
})
