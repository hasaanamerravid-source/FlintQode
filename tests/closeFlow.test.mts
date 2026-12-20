/**
 * Closing the window must always end in a close: a failed or hung save asks
 * once, then destroys the window. This used to depend on a Tauri permission
 * that was missing, so "Discard and close" silently left the app open.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runCloseFlow } from '../src/renderer/src/core/closeFlow'

test('saves, cleans up and destroys a dirty window', async () => {
  const calls: string[] = []
  let dirty = true
  const result = await runCloseFlow({
    hasDirty: () => dirty,
    saveAll: async () => {
      calls.push('save')
      dirty = false
    },
    cleanup: async () => {
      calls.push('cleanup')
    },
    confirmDiscard: async () => {
      calls.push('confirm')
      return false
    },
    destroy: () => calls.push('destroy'),
  })
  assert.equal(result, 'closed')
  assert.deepEqual(calls, ['save', 'cleanup', 'destroy'])
})

test('a failed save asks once and discards when confirmed', async () => {
  const calls: string[] = []
  const errors: string[] = []
  const result = await runCloseFlow({
    hasDirty: () => true,
    saveAll: async () => {
      throw new Error('disk full')
    },
    cleanup: async () => {
      calls.push('cleanup')
    },
    confirmDiscard: async () => {
      calls.push('confirm')
      return true
    },
    destroy: () => calls.push('destroy'),
    onError: (stage) => errors.push(stage),
  })
  assert.equal(result, 'closed')
  assert.deepEqual(calls, ['confirm', 'cleanup', 'destroy'])
  assert.deepEqual(errors, ['save'])
})

test('cancelling the discard prompt keeps the window open', async () => {
  const calls: string[] = []
  const result = await runCloseFlow({
    hasDirty: () => true,
    saveAll: async () => undefined,
    cleanup: async () => {
      calls.push('cleanup')
    },
    confirmDiscard: async () => false,
    destroy: () => calls.push('destroy'),
  })
  assert.equal(result, 'cancelled')
  assert.deepEqual(calls, [])
})

test('a hung save times out and still closes after confirmation', async () => {
  const calls: string[] = []
  const errors: string[] = []
  const result = await runCloseFlow({
    hasDirty: () => true,
    saveAll: () => new Promise<void>(() => undefined),
    cleanup: () => new Promise<void>(() => undefined),
    confirmDiscard: async () => {
      calls.push('confirm')
      return true
    },
    destroy: () => calls.push('destroy'),
    onError: (stage) => errors.push(stage),
    saveTimeoutMs: 10,
    cleanupTimeoutMs: 10,
  })
  assert.equal(result, 'closed')
  assert.deepEqual(calls, ['confirm', 'destroy'])
  assert.deepEqual(errors, ['save', 'cleanup'])
})

test('a broken confirmation never traps the window', async () => {
  const calls: string[] = []
  const result = await runCloseFlow({
    hasDirty: () => true,
    saveAll: async () => undefined,
    cleanup: async () => undefined,
    confirmDiscard: async () => {
      throw new Error('prompt host missing')
    },
    destroy: () => calls.push('destroy'),
  })
  assert.equal(result, 'closed')
  assert.deepEqual(calls, ['destroy'])
})
