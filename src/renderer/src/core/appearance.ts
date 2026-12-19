import type { Appearance, Settings } from '@shared/types'

/** Convert "#rrggbb" into an rgba() string. */
export function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace('#', '').trim()
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value
  const num = Number.parseInt(full.slice(0, 6) || '000000', 16)
  if (Number.isNaN(num)) return `rgba(255, 122, 26, ${alpha})`
  const r = (num >> 16) & 255
  const g = (num >> 8) & 255
  const b = num & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** Relative luminance of a colour, used to pick readable foregrounds. */
export function luminance(hex: string): number {
  const value = hex.replace('#', '').trim()
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value
  const num = Number.parseInt(full.slice(0, 6) || '000000', 16)
  if (Number.isNaN(num)) return 0.5
  const r = ((num >> 16) & 255) / 255
  const g = ((num >> 8) & 255) / 255
  const b = (num & 255) / 255
  const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export const DEFAULT_APPEARANCE: Appearance = {
  accentColor: '#ff7a1a',
  density: 'cozy',
}

/** Push the appearance settings into CSS custom properties. */
export function applyAppearance(settings: Settings): void {
  const root = document.documentElement
  // Every value falls back to the default: an older settings file must never
  // produce an invalid stylesheet.
  const stored = (settings.appearance ?? {}) as Partial<Appearance>
  const a: Appearance = { ...DEFAULT_APPEARANCE, ...stored }
  // The mint was the default of the retired Aurora world, not a choice. Move
  // it to the new default so an upgrade does not keep the old palette.
  if (a.accentColor?.toLowerCase() === '#68e0c8') a.accentColor = DEFAULT_APPEARANCE.accentColor
  // The interface is drawn with rules, not boxes: every corner is square.
  const radius = 0
  const accent = /^#[0-9a-f]{3,8}$/i.test(a.accentColor) ? a.accentColor : DEFAULT_APPEARANCE.accentColor

  root.style.setProperty('--radius', `${radius}px`)
  root.style.setProperty('--radius-sm', `${Math.max(0, radius - 3)}px`)
  root.style.setProperty('--radius-lg', `${radius + 6}px`)
  root.style.setProperty('--accent', accent)
  root.style.setProperty('--accent-soft', hexToRgba(accent, 0.18))
  root.style.setProperty('--accent-softer', hexToRgba(accent, 0.1))
  root.style.setProperty('--accent-contrast', luminance(accent) > 0.55 ? '#0b0d12' : '#ffffff')
  // Power saver still reduces background work elsewhere in the application.
  const powerSave = settings.powerSave === true
  const uiScale = Math.min(1.25, Math.max(0.85, Number(settings.uiScale) || 1))

  root.style.fontSize = `${16 * uiScale}px`
  root.setAttribute('data-density', a.density ?? DEFAULT_APPEARANCE.density)
  root.setAttribute('data-power-save', powerSave ? 'on' : 'off')
  root.setAttribute('data-syntax-theme', settings.syntaxTheme ?? 'darcula')
}

/** Read the appearance back out of the CSS (used by the settings preview). */
export function currentRadius(): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--radius')
  return Number.parseFloat(value) || 0
}
