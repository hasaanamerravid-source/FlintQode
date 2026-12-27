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

test('a recent repeat of a held key is delivered normally', () => {
  const latch = new ArrowRepeatLatch()
  const now = 5000
  assert.equal(latch.shouldIgnore('ArrowDown', true, now - 5, now), false)
  assert.equal(latch.shouldIgnore('ArrowDown', true, now - 35, now), false)
  // The hold is still live: a fresh press does not need to happen first.
  assert.equal(latch.shouldIgnore('ArrowDown', true, now, now), false)
})

test('a stale repeat queued behind a slow frame is dropped without a keyup', () => {
  const latch = new ArrowRepeatLatch()
  const now = 5000
  const stale = now - 250
  assert.equal(latch.shouldIgnore('ArrowLeft', true, stale, now), true)
  // The rest of the backlog is stale too, so it is dropped as it arrives.
  assert.equal(latch.shouldIgnore('ArrowLeft', true, stale + 10, now), true)
  // Once the queue catches up a genuinely held key resumes immediately: one
  // dropped event must not latch the key as released.
  assert.equal(latch.shouldIgnore('ArrowLeft', true, now, now), false)
})

test('a keyup delivered after the queued repeats still stops them', () => {
  const latch = new ArrowRepeatLatch()
  const now = 5000
  // Realistic ordering: the release was generated just before the repeats
  // that were already in the queue, so they carry early timestamps.
  assert.equal(latch.shouldIgnore('ArrowDown', true, now - 120, now), true)
  latch.noteKeyUp('ArrowDown')
  assert.equal(latch.shouldIgnore('ArrowDown', true, now, now), true)
  assert.equal(latch.shouldIgnore('ArrowDown', false, now + 16, now + 16), false)
  assert.equal(latch.shouldIgnore('ArrowDown', true, now + 32, now + 32), false)
})

test('non-repeat keydown events are never swallowed', () => {
  const latch = new ArrowRepeatLatch()
  const now = 5000
  const stale = now - 500
  assert.equal(latch.shouldIgnore('ArrowUp', false, stale, now), false)
  assert.equal(latch.shouldIgnore('a', true, stale, now), false)
  assert.equal(latch.shouldIgnore('Enter', true, stale, now), false)
})
