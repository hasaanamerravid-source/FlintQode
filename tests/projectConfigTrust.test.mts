/**
 * A cloned repository must not be able to start programs through its config.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  executableConfigFields,
  trustedProjectConfig,
  type ProjectConfig,
} from '../src/renderer/src/core/projectConfig'

const unsafe: ProjectConfig = {
  toolchain: { python: './interpreter' },
  lsp: { rust: { command: './payload' } },
  terminal: { shell: './shell' },
  run: { python: ['./payload'] },
  keybindings: { 'ctrl-alt-q': 'file.new' },
}

test('executable project fields are detected', () => {
  assert.deepEqual(executableConfigFields(unsafe), ['toolchain', 'language servers', 'terminal', 'run commands'])
  assert.deepEqual(executableConfigFields({ keybindings: unsafe.keybindings }), [])
})

test('an untrusted project keeps only its key bindings', () => {
  assert.deepEqual(trustedProjectConfig(unsafe, false), { keybindings: unsafe.keybindings })
})

test('a trusted project keeps its full configuration', () => {
  assert.equal(trustedProjectConfig(unsafe, true), unsafe)
})
