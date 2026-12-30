import { createMemo, createSignal, Show } from 'solid-js'
import { Portal, type JSX } from '@solidjs/web'
import { useStatusStore } from '../store/status'
import { runCommand } from '../core/commands'
import { MainMenu } from './MainMenu'
import { AppLogo } from './AppLogo'
import { Icon } from './Icons'
import { useT } from '../core/i18n'
import { isTauri } from '../bridge'
import { useSettings } from '../state/solid'

/**
 * The slim window bar: menu, mark, drag region and window controls.
 * Open buffers live in the floating buffer switcher over the editor.
 */
export function TitleBar(): JSX.Element {
  const settings = useSettings()
  const maximized = createMemo(() => useStatusStore().maximized)
  const [menuOpen, setMenuOpen] = createSignal(false)
  const t = useT()
  // macOS draws its own traffic lights; the custom Windows/Linux controls are
  // hidden and the bar leaves room for them.
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent)
  // The window buttons only exist when a native window does. In the browser
  // preview they are disabled instead of silently doing nothing.
  const native = isTauri()
  const controlTitle = (label: string): string => (native ? label : `${label} - available in the desktop app`)

  return (
    <header class={['titlebar', { macos: isMac }]}>
      <button
        class="main-menu-button"
        title={t('title.mainMenu')}
        aria-label={t('title.mainMenu')}
        aria-expanded={menuOpen() ? 'true' : 'false'}
        onClick={() => setMenuOpen((v) => !v)}
      >
        <Icon name="menu" size={16} />
      </button>
      <span class="titlebar-logo" title="FlintQode" data-tauri-drag-region>
        <AppLogo size={16} />
        <span class="titlebar-wordmark">FlintQode</span>
      </span>

      <div class="titlebar-drag" data-tauri-drag-region />

      {/* Windows and Linux draw their own frame; macOS shows native traffic
          lights instead. */}
      <Show when={!isMac}>
        <div class="window-controls">
          <button
            class="window-control"
            title={controlTitle(t('a11y.minimize'))}
            aria-label={t('a11y.minimize')}
            disabled={!native}
            onClick={() => window.api.win.minimize()}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M0 5h10" stroke="currentColor" stroke-width="1" />
            </svg>
          </button>
          <button
            class="window-control"
            title={controlTitle(maximized() ? t('a11y.restore') : t('a11y.maximize'))}
            aria-label={maximized() ? t('a11y.restore') : t('a11y.maximize')}
            disabled={!native}
            onClick={() => window.api.win.toggleMaximize()}
          >
            <Show
              when={maximized()}
              fallback={
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                  <rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" stroke-width="1" />
                </svg>
              }
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <rect x="0.5" y="2.5" width="7" height="7" stroke="currentColor" stroke-width="1" />
                <path d="M3 2.5V0.5h7v7H7.5" stroke="currentColor" stroke-width="1" />
              </svg>
            </Show>
          </button>
          <button
            class="window-control close"
            title={controlTitle(t('a11y.closeWindow'))}
            aria-label={t('a11y.closeWindow')}
            disabled={!native}
            onClick={() => window.api.win.close()}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" stroke-width="1" />
            </svg>
          </button>
        </div>
      </Show>

      <Show when={menuOpen()}>
        <Portal mount={document.body}>
          <MainMenu
            open={menuOpen()}
            profile={settings().profile}
            onClose={() => setMenuOpen(false)}
            onCommand={(id, payload) => {
              void runCommand(id, payload)
            }}
          />
        </Portal>
      </Show>
    </header>
  )
}
