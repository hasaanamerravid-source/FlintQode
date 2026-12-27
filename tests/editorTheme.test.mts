/**
 * The chosen syntax theme is not silently replaced when the editor surface
 * borrows the window colours.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editorTheme } from '../src/renderer/src/core/themeResolver'
import { accentContrast } from '../src/renderer/src/core/appearance'

test('app background keeps the chosen syntax theme id', () => {
  const result = editorTheme({ syntaxTheme: 'intellij-light', editorBackground: 'app', theme: 'dark' })
  assert.equal(result.id, 'intellij-light')
})

test('theme mode keeps the chosen theme as-is', () => {
  const result = editorTheme({ syntaxTheme: 'intellij-light', editorBackground: 'theme', theme: 'dark' })
  assert.equal(result.id, 'intellij-light')
})

test('the accent contrast text follows the WCAG ratio', () => {
  assert.equal(accentContrast('#ff7a1a'), '#0b0d12')
  assert.equal(accentContrast('#c2410c'), '#ffffff')
})
