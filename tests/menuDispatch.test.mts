/**
 * The hamburger menu is the main path to every editor action. Keep every row
 * connected to a real command, and keep value-taking commands as real submenus
 * instead of rows that silently do nothing.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerBuiltinCommands } from '../src/renderer/src/core/builtinCommands'
import { getCommand, getShortcutMap } from '../src/renderer/src/core/commands'
import { MENU_SECTIONS, type MenuItem } from '../src/renderer/src/core/menuStructure'

registerBuiltinCommands()

function allItems(): MenuItem[] {
  const items: MenuItem[] = []
  const visit = (item: MenuItem): void => {
    items.push(item)
    for (const child of item.items ?? []) visit(child)
  }
  for (const section of MENU_SECTIONS) for (const item of section.items) visit(item)
  return items
}

function lookup(id: string) {
  return getCommand(id) ?? getCommand(id.split(':')[0] ?? '')
}

test('every menu action resolves to a registered command', () => {
  for (const item of allItems()) {
    if (item.separator || (item.items && item.items.length > 0)) continue
    assert.ok(lookup(item.id), `menu action ${item.id} has no command`)
  }
})

test('separator ids are unique', () => {
  const ids = allItems()
    .filter((item) => item.separator)
    .map((item) => item.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('no two commands claim the same default shortcut', () => {
  const owner = new Map<string, string>()
  for (const [id, shortcut] of Object.entries(getShortcutMap())) {
    const chord = shortcut.toLowerCase()
    const existing = owner.get(chord)
    assert.equal(existing, undefined, `${id} and ${existing} both use ${shortcut}`)
    owner.set(chord, id)
  }
})

test('commands that need a value are real submenus', () => {
  const needsValue = new Set(['format.setLanguage', 'format.setEncoding', 'format.convertTo', 'format.eol'])
  const bare = allItems().filter((item) => needsValue.has(item.id) && !item.items?.length)
  assert.deepEqual(
    bare.map((item) => item.id),
    [],
  )
  assert.equal(
    allItems().some((item) => item.id === 'format.encode'),
    false,
  )
})

test('menu shortcut labels match the command registry', () => {
  for (const item of allItems()) {
    if (item.separator || (item.items && item.items.length > 0)) continue
    const cmd = getCommand(item.id) ?? getCommand(item.id.split(':')[0] ?? '')
    assert.ok(cmd, `menu action ${item.id} has no command`)
    assert.equal(item.shortcut ?? '', cmd.shortcut ?? '', `${item.id} shortcut should match the registry`)
  }
})
