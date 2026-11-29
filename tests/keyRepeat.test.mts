/**
 * Queued autorepeat events must never outlive the physical key release.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ArrowRepeatLatch } from '../src/renderer/src/core/keyRepeat'

test('repeats are dropped after the keyup that ended the press', () => {
  const latch = new ArrowRepeatLatch()
  assert.equal(latch.shouldIgnore('ArrowDown', true), false)
  latch.noteKeyUp('ArrowDown')
  assert.equal(latch.shouldIgnore('ArrowDown', true), true)
  assert.equal(latch.shouldIgnore('ArrowDown', true), true)
})

test('a fresh press clears the release latch', () => {
  const latch = new ArrowRepeatLatch()
  latch.noteKeyUp('ArrowUp')
  assert.equal(latch.shouldIgnore('ArrowUp', false), false)
  assert.equal(latch.shouldIgnore('ArrowUp', true), false)
})

test('focus loss stops every repeat, and other keys are untouched', () => {
  const latch = new ArrowRepeatLatch()
  latch.releaseAll()
  assert.equal(latch.shouldIgnore('ArrowUp', true), true)
  assert.equal(latch.shouldIgnore('PageDown', true), true)
  assert.equal(latch.shouldIgnore('Enter', true), false)
})
