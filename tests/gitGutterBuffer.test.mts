/**
 * The gutter diff is the diff of HEAD against the live editor buffer, not
 * against the last save on disk.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diffAgainstHead, parseDiff } from '../src/renderer/src/core/gitGutter'

test('a change to the buffer shows on the buffer lines', () => {
  const diff = diffAgainstHead('a.txt', 'one\ntwo\nthree\n', 'one\nchanged\nthree\nfour\n')
  assert.ok(diff.includes('@@ -1,3 +1,4 @@'))
  const marks = [...parseDiff(diff).entries()]
  assert.equal(marks.length, 2)
  assert.equal(marks[0][0], 1)
  assert.equal(marks[0][1], '+')
  assert.equal(marks[1][0], 3)
  assert.equal(marks[1][1], '+')
})

test('an untracked file has an empty committed base', () => {
  const diff = diffAgainstHead('new.txt', null, 'a\nb\n')
  assert.deepEqual([...parseDiff(diff).keys()], [0, 1])
})

test('no change means no diff', () => {
  assert.equal(diffAgainstHead('a.txt', 'a\n', 'a\n'), '')
})
