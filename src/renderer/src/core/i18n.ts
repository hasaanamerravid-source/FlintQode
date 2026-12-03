/**
 * Translation layer for the Solid renderer. The catalogue lives in `src/shared/i18n`;
 * this module adds reactive access to the current UI language.
 */
import {
  formatDate,
  formatNumber,
  formatTime,
  interpolate,
  localeDirection,
  localeInfo,
  LOCALES,
  translate,
  translateWith,
  type LocaleId,
  type MessageKey,
  type TranslationParams,
} from '@shared/i18n'

export type { LocaleId, MessageKey } from '@shared/i18n'
export { LOCALES, localeInfo, formatDate, formatNumber, formatTime, localeDirection }

/** The only interface language that ships today. */
const UI_LOCALE: LocaleId = 'en'

/** Non-reactive language snapshot, for commands and other plain modules. */
export function currentLocale(): LocaleId {
  return UI_LOCALE
}

/** Reactive translation. Safe to call as `t('key')` inside JSX. */
export function t(key: MessageKey, params?: TranslationParams): string {
  return translate(UI_LOCALE, key, params)
}

/** Reactive translation with fallback. */
export function tWith(key: MessageKey, fallback: string, params?: TranslationParams): string {
  return translateWith(UI_LOCALE, key, fallback, params)
}

export function useT(): (key: MessageKey, params?: TranslationParams) => string {
  return t
}

export function useTWith(): (key: MessageKey, fallback: string, params?: TranslationParams) => string {
  return tWith
}

export function commandKey(id: string): MessageKey {
  return `cmd.${id}` as MessageKey
}

export function sectionKey(id: string): MessageKey {
  return `menu.${id}` as MessageKey
}

export function useLocale(): LocaleId {
  return UI_LOCALE
}

export function applyDocumentLocale(locale: string | undefined): void {
  const info = localeInfo(locale)
  const root = document.documentElement
  root.lang = info.tag
  root.dir = info.direction
  root.dataset.locale = info.id
}

export { interpolate }
