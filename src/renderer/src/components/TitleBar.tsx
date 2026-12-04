import { createMemo, createSignal, For, Show } from 'solid-js'
import { Portal, type JSX } from '@solidjs/web'
import { useAppStore } from '../store/app'
import { useStatusStore } from '../store/status'
import { runCommand } from '../core/commands'
import { MainMenu } from './MainMenu'
import { AppLogo } from './AppLogo'
import { Icon } from './Icons'
import { FileIcon } from './FileIcon'
import { useT } from '../core/i18n'
import { useActiveTab, useActiveTabId, useSettings, useTabs } from '../state/solid'

export function TitleBar(): JSX.Element {
  const tabs = useTabs()
  const activeTabId = useActiveTabId()
  const settings = useSettings()
  const maximized = createMemo(() => useStatusStore().maximized)
  const active = useActiveTab()
  const iconTheme = createMemo(() => settings().iconTheme)
  const showHamburger = createMemo(() => settings().mainMenuStyle !== 'native')
  const [menuOpen, setMenuOpen] = createSignal(false)
  const t = useT()
  // macOS draws its own traffic lights; the custom Windows/Linux controls are
  // hidden and the bar leaves room for them.
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent)
  let listRef: HTMLDivElement | undefined

  /** Show a tab and give it the keyboard focus. */
  const focusTab = (index: number): void => {
    const tab = tabs()[index]
    if (!tab) return
    useAppStore.getState().setActiveTab(tab.id)
    const element = listRef?.querySelector<HTMLElement>(`[data-tab-id="${tab.id}"]`)
    element?.focus()
  }

  /** The arrow keys walk through the tabs, like in every other editor. */
  const onTabKeyDown = (event: KeyboardEvent, index: number): void => {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusTab((index + 1) % Math.max(1, tabs().length))
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusTab((index - 1 + tabs().length) % Math.max(1, tabs().length))
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusTab(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusTab(tabs().length - 1)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const tab = tabs()[index]
      if (tab) useAppStore.getState().setActiveTab(tab.id)
    } else if (event.key === 'Delete') {
      event.preventDefault()
      const tab = tabs()[index]
      if (tab) void useAppStore.getState().closeTab(tab.id)
    }
  }

  return (
    <header class={['titlebar', { macos: isMac }]}>
      <Show when={showHamburger()}>
        <button
          class="main-menu-button"
          title={t('title.mainMenu')}
          aria-label={t('title.mainMenu')}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <Icon name="menu" size={16} />
        </button>
      </Show>
      <span class="titlebar-logo" title="FlintQode" data-tauri-drag-region>
        <AppLogo size={18} />
      </span>

      <nav class="titlebar-tabs" role="tablist" aria-label={t('a11y.openFiles')}>
        <div class="titlebar-tab-list" ref={(el) => (listRef = el)}>
          <For each={tabs()}>
            {(tab, index) => (
              <div
                role="tab"
                data-tab-id={tab.id}
                aria-selected={tab.id === activeTabId() ? 'true' : 'false'}
                tabindex={tab.id === activeTabId() ? 0 : -1}
                class={['titlebar-tab', { active: tab.id === activeTabId() }]}
                title={tab.path ?? tab.name}
                onClick={() => useAppStore.getState().setActiveTab(tab.id)}
                onKeyDown={(event) => onTabKeyDown(event, index())}
                onAuxClick={(e) => {
                  if (e.button === 1) void useAppStore.getState().closeTab(tab.id)
                }}
              >
                <Show when={tab.dirty}>
                  <span class="dirty-dot" title={t('common.unsavedChanges')} />
                </Show>
                <FileIcon name={tab.name} theme={iconTheme()} size={13} />
                <span class="label">{tab.name}</span>
                <button
                  class="tab-close"
                  title={t('a11y.closeTab')}
                  aria-label={t('a11y.closeTab')}
                  onClick={(e) => {
                    e.stopPropagation()
                    void useAppStore.getState().closeTab(tab.id)
                  }}
                >
                  <Icon name="close" size={11} />
                </button>
              </div>
            )}
          </For>
        </div>
        <button
          class="titlebar-tab-add"
          title={t('a11y.newTab')}
          aria-label={t('a11y.newTab')}
          onClick={() => useAppStore.getState().newTab()}
        >
          <Icon name="newFile" size={14} />
        </button>
      </nav>

      <div class="titlebar-drag" data-tauri-drag-region />

      {/* Only the actions that are not already one click away in a panel, the
          menu or the palette live here. `minimalToolbar` removes even these. */}
      <div class="titlebar-actions">
        <Show when={!settings().minimalToolbar}>
          <button
            class="icon-btn"
            title={t('title.openFile')}
            aria-label={t('title.openFile')}
            onClick={() => void runCommand('file.open')}
          >
            <Icon name="open" />
          </button>
          <button
            class="icon-btn"
            title={t('title.save')}
            aria-label={t('title.save')}
            onClick={() => void runCommand('file.save')}
          >
            <Icon name="save" />
          </button>
        </Show>
        <button
          class="icon-btn"
          title={t('title.commandPalette')}
          aria-label={t('title.commandPalette')}
          onClick={() => void runCommand('view.commandPalette')}
        >
          <Icon name="command" />
        </button>
        <button
          class="icon-btn"
          title={t('title.settings')}
          aria-label={t('title.settings')}
          onClick={() => useAppStore.getState().setDialog('settings', true)}
        >
          <Icon name="settings" />
        </button>
      </div>

      {/* Windows and Linux draw their own frame; macOS shows native traffic
          lights instead. */}
      <Show when={!isMac}>
        <div class="window-controls">
          <button
            class="window-control"
            title={t('a11y.minimize')}
            aria-label={t('a11y.minimize')}
            onClick={() => window.api.win.minimize()}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M0 5h10" stroke="currentColor" stroke-width="1" />
            </svg>
          </button>
          <button
            class="window-control"
            title={maximized() ? t('a11y.restore') : t('a11y.maximize')}
            aria-label={maximized() ? t('a11y.restore') : t('a11y.maximize')}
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
            title={t('a11y.closeWindow')}
            aria-label={t('a11y.closeWindow')}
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
