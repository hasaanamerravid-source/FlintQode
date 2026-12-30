/** The minimal right-edge rail: open buffers, diagnostics and quick toggles. */

import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { useAppStore } from '../store/app'
import { useActiveTabId, useSettings, useTabs } from '../state/solid'
import { useProblems } from '../core/useProblems'
import { runCommand } from '../core/commands'
import { useT } from '../core/i18n'
import { FileIcon } from '../components/FileIcon'
import { Icon } from '../components/Icons'

export function RightRail(): JSX.Element {
  const tabs = useTabs()
  const activeTabId = useActiveTabId()
  const settings = useSettings()
  const problems = useProblems()
  const [buffersOpen, setBuffersOpen] = createSignal(false)
  const t = useT()
  let root: HTMLElement | undefined
  let buffersButton: HTMLButtonElement | undefined
  let firstBuffer: HTMLButtonElement | undefined

  const errors = createMemo(() => problems().filter((p) => p.severity === 'error').length)
  const warnings = createMemo(() => problems().filter((p) => p.severity === 'warning').length)
  const hasProblems = createMemo(() => errors() + warnings() > 0)

  onSettled(() => {
    const onDown = (event: MouseEvent): void => {
      if (!buffersOpen()) return
      if (root && !root.contains(event.target as Node)) setBuffersOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && buffersOpen()) {
        event.stopPropagation()
        setBuffersOpen(false)
        buffersButton?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  })

  // Move focus into the buffer list when it opens so keyboard users can move
  // straight through the open files.
  createEffect(
    () => buffersOpen(),
    (open) => {
      if (open) queueMicrotask(() => firstBuffer?.focus())
    },
  )

  createEffect(
    () => tabs().length,
    (count) => {
      if (count === 0) setBuffersOpen(false)
    },
  )

  return (
    <nav class="workbench-rail" aria-label={t('a11y.sidebar')} ref={(el) => (root = el)}>
      <div class="rail-group">
        <button
          ref={(el) => (buffersButton = el)}
          class={['workbench-rail-item', { active: buffersOpen() }]}
          title={t('a11y.openFiles')}
          aria-label={`${t('a11y.openFiles')} (${tabs().length})`}
          aria-expanded={buffersOpen() ? 'true' : 'false'}
          aria-haspopup="dialog"
          onClick={() => setBuffersOpen((open) => !open)}
        >
          <Icon name="buffers" size={17} />
          <Show when={tabs().length > 0}>
            <span class="rail-count">{tabs().length}</span>
          </Show>
        </button>
        <button
          class={['workbench-rail-item', { active: hasProblems() }]}
          title={t('panel.problems')}
          aria-label={`${t('panel.problems')}: ${errors()} ${t('status.errors')}, ${warnings()} ${t('status.warnings')}`}
          onClick={() => {
            useAppStore.getState().setBottomTab('problems')
            useAppStore.getState().setBottomPanelVisible(true)
          }}
        >
          <Icon name={errors() > 0 ? 'error' : 'warning'} size={16} />
          <Show when={hasProblems()}>
            <span class={['rail-count', { error: errors() > 0 }]}>{errors() + warnings()}</span>
          </Show>
        </button>
      </div>

      <span class="workbench-rail-spacer" />

      <div class="rail-group">
        <button
          class={['workbench-rail-item', { active: useAppStore().sidebarVisible }]}
          title={t('cmd.view.toggleSidebar')}
          aria-label={t('cmd.view.toggleSidebar')}
          aria-pressed={useAppStore().sidebarVisible ? 'true' : 'false'}
          onClick={() => useAppStore.getState().toggleSidebar()}
        >
          <Icon name="sidebar" size={16} />
        </button>
        <button
          class={['workbench-rail-item', { active: useAppStore().bottomPanelVisible }]}
          title={t('cmd.view.toggleTerminal')}
          aria-label={t('cmd.view.toggleTerminal')}
          aria-pressed={useAppStore().bottomPanelVisible ? 'true' : 'false'}
          onClick={() => useAppStore.getState().setBottomPanelVisible(!useAppStore().bottomPanelVisible)}
        >
          <Icon name="terminal" size={16} />
        </button>
        <button
          class="workbench-rail-item"
          title={t('cmd.view.distractionFree')}
          aria-label={t('cmd.view.distractionFree')}
          onClick={() => void runCommand('view.distractionFree')}
        >
          <Icon name="focus" size={16} />
        </button>
        <button
          class="workbench-rail-item"
          title={t('cmd.view.toggleTheme')}
          aria-label={t('cmd.view.toggleTheme')}
          onClick={() => void runCommand('view.toggleTheme')}
        >
          <Icon name={settings().theme === 'light' ? 'moon' : 'sun'} size={16} />
        </button>
        <button
          class="workbench-rail-item"
          title={t('cmd.view.settings')}
          aria-label={t('cmd.view.settings')}
          onClick={() => void runCommand('view.settings')}
        >
          <Icon name="settings" size={16} />
        </button>
      </div>

      <Show when={buffersOpen()}>
        <div class="rail-popover" role="dialog" aria-label={t('a11y.openFiles')}>
          <div class="rail-popover-title">{t('a11y.openFiles')}</div>
          <div class="rail-buffer-list">
            <For each={tabs()}>
              {(tab, index) => (
                <div class={['rail-buffer', { active: tab.id === activeTabId() }]}>
                  <button
                    type="button"
                    class="rail-buffer-main"
                    ref={(el) => {
                      if (index() === 0) firstBuffer = el
                    }}
                    title={tab.path ?? tab.name}
                    onClick={() => {
                      useAppStore.getState().setActiveTab(tab.id)
                      setBuffersOpen(false)
                    }}
                  >
                    <FileIcon name={tab.name} theme={settings().iconTheme} size={14} />
                    <span class="rail-buffer-name">{tab.name}</span>
                    <Show when={tab.dirty}>
                      <span class="dirty-dot" title={t('common.unsavedChanges')} />
                    </Show>
                  </button>
                  <button
                    type="button"
                    class="rail-buffer-close"
                    title={t('a11y.closeTab')}
                    aria-label={t('a11y.closeTab')}
                    onClick={() => void useAppStore.getState().closeTab(tab.id)}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
              )}
            </For>
          </div>
        </div>
      </Show>
    </nav>
  )
}
