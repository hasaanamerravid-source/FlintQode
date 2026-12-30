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
  if (Number.isNaN(num)) return `rgba(229, 169, 60, ${alpha})`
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

/**
 * Pick the readable foreground for a solid accent fill. Both candidates are
 * measured with the WCAG contrast formula instead of an arbitrary luminance
 * cutoff: the old cutoff painted white on the orange accent (about 2.6:1).
 */
export function accentContrast(accent: string): string {
  const dark = '#0b0d12'
  const light = '#ffffff'
  const background = luminance(accent)
  const darkContrast = (background + 0.05) / (luminance(dark) + 0.05)
  const lightContrast = (luminance(light) + 0.05) / (background + 0.05)
  return darkContrast > lightContrast ? dark : light
}

/** Whether the settings currently resolve to the light colour world. */
function settingsAreLight(theme: string | undefined): boolean {
  if (theme === 'light') return true
  if (theme === 'dark') return false
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return !window.matchMedia('(prefers-color-scheme: dark)').matches
}

export const DEFAULT_APPEARANCE: Appearance = {
  accentColor: '#e5a93c',
  density: 'cozy',
}

/** Push the appearance settings into CSS custom properties. */
export function applyAppearance(settings: Settings): void {
  const root = document.documentElement
  // Every value falls back to the default: an older settings file must never
  // produce an invalid stylesheet.
  const stored = (settings.appearance ?? {}) as Partial<Appearance>
  const a: Appearance = { ...DEFAULT_APPEARANCE, ...stored }
  // Retired defaults move to the flint accent instead of keeping a palette the
  // user never chose.
  if (a.accentColor?.toLowerCase() === '#68e0c8' || a.accentColor?.toLowerCase() === '#ff7a1a') {
    a.accentColor = DEFAULT_APPEARANCE.accentColor
  }
  // Rounded corners: one quiet radius scale shared by every surface.
  const radius = 10
  let accent = /^#[0-9a-f]{3,8}$/i.test(a.accentColor) ? a.accentColor : DEFAULT_APPEARANCE.accentColor
  // The default ember belongs to the dark world. On a light window its
  // default is the burnt ember from the stylesheets, which has enough contrast
  // against paper for both text and fills.
  if (accent.toLowerCase() === DEFAULT_APPEARANCE.accentColor.toLowerCase() && settingsAreLight(settings.theme)) {
    accent = '#9a5b00'
  }

  root.style.setProperty('--radius', `${radius}px`)
  root.style.setProperty('--radius-sm', `${Math.max(0, radius - 4)}px`)
  root.style.setProperty('--radius-lg', `${radius + 6}px`)
  root.style.setProperty('--accent', accent)
  root.style.setProperty('--accent-soft', hexToRgba(accent, 0.18))
  root.style.setProperty('--accent-softer', hexToRgba(accent, 0.1))
  root.style.setProperty('--accent-strong', accent)
  root.style.setProperty('--accent-contrast', accentContrast(accent))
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
