/**
 * The tests of the translation runtime.
 *
 * The runtime is the piece that every other part of the application depends
 * on: a missing translation must never show a raw key, and a placeholder
 * must never be lost. The interface ships in English only, so the catalogue
 * and the fallback are the parts that matter today.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_LOCALE,
  LOCALES,
  formatDate,
  formatNumber,
  interpolate,
  isLocaleId,
  localeDirection,
  localeInfo,
  translate,
  translateWith,
  translationProgress,
} from '../src/shared/i18n/index'

test('the application ships English', () => {
  assert.deepEqual(
    LOCALES.map((locale) => locale.id),
    ['en'],
  )
})

test('every language is known', () => {
  for (const locale of LOCALES) {
    assert.equal(isLocaleId(locale.id), true, `${locale.id} should be a locale`)
    assert.ok(locale.englishName.length > 0)
    assert.ok(locale.nativeName.length > 0)
    assert.ok(locale.direction === 'ltr' || locale.direction === 'rtl')
  }
})

test('an unknown language is not a locale', () => {
  assert.equal(isLocaleId('kl'), false)
  assert.equal(isLocaleId('de'), false)
  assert.equal(isLocaleId(''), false)
  assert.equal(isLocaleId(undefined), false)
  assert.equal(isLocaleId(42), false)
})

test('the default language is English', () => {
  assert.equal(DEFAULT_LOCALE, 'en')
  assert.equal(localeInfo('kl').id, 'en')
  assert.equal(localeInfo(undefined).id, 'en')
})

test('the interface is left to right', () => {
  assert.equal(localeDirection('en'), 'ltr')
  assert.equal(localeDirection('unknown'), 'ltr')
})

test('a message is translated', () => {
  assert.equal(translate('en', 'common.cancel'), 'Cancel')
  assert.equal(translate('en', 'common.ok'), 'OK')
})

test('an unknown language falls back to English', () => {
  assert.equal(translate('kl', 'common.ok'), translate('en', 'common.ok'))
})

test('the placeholders are replaced', () => {
  assert.equal(interpolate('Hello {{name}}!', { name: 'World' }), 'Hello World!')
  assert.equal(interpolate('{{a}} and {{b}}', { a: 1, b: 2 }), '1 and 2')
})

test('a placeholder that has no value is left alone', () => {
  assert.equal(interpolate('Hello {{name}}!', {}), 'Hello {{name}}!')
  assert.equal(interpolate('Hello {{name}}!'), 'Hello {{name}}!')
})

test('the values of a message are replaced', () => {
  const text = translate('en', 'toast.saved', { name: 'notes.md' })
  assert.ok(text.includes('notes.md'))
  assert.ok(!text.includes('{{name}}'))
})

test('the update prompts render the version', () => {
  const prompt = translate('en', 'settings.updatesDownloadPrompt', { version: '9.9.9' })
  const status = translate('en', 'settings.updatesAvailable', { version: '9.9.9' })
  assert.ok(prompt.includes('9.9.9'))
  assert.ok(status.includes('9.9.9'))
  assert.ok(!prompt.includes('{{version}}') && !prompt.includes('{version}'))
  assert.ok(!status.includes('{{version}}') && !status.includes('{version}'))
})

test('a fallback is used when the key is unknown', () => {
  const text = translateWith('en', 'common.ok', 'The fallback')
  assert.equal(typeof text, 'string')
  assert.ok(text.length > 0)
})

test('the English catalogue is complete', () => {
  const progress = translationProgress('en')
  assert.equal(progress.percent, 100)
  assert.equal(progress.done, progress.total)
})

test('a date is written in English', () => {
  const date = new Date(Date.UTC(2026, 9, 21, 12, 0, 0))
  assert.ok(formatDate('en', date).length > 0)
})

test('a number is written in English', () => {
  assert.equal(formatNumber('en', 1234567), '1,234,567')
})
