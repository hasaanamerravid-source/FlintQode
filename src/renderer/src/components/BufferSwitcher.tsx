import { For, Show, createMemo } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { useAppStore } from '../store/app'
import { useActiveTab, useSettings } from '../state/solid'
import { runCommand } from '../core/commands'
import { useT } from '../core/i18n'
import { FileIcon } from './FileIcon'
import { Icon } from './Icons'

/**
 * The floating breadcrumb / buffer switcher that sits at the top centre of
 * the editor pane. It names the active buffer, marks unsaved edits and opens
 * the fuzzy file switcher when clicked.
 */
export function BufferSwitcher(): JSX.Element {
  const tab = useActiveTab()
  const settings = useSettings()
  const t = useT()

  const segments = createMemo(() => {
    const current = tab()
    if (!current) return []
    const full = current.path ?? current.name
    const root = useAppStore().workspaceRoot
    let display = full
    if (root && full.startsWith(root)) {
      display = full.slice(root.length).replace(/^[\\/]+/, '')
    }
    const parts = display.split(/[\\/]/).filter(Boolean)
    if (parts.length <= 4) return parts
    return ['…', ...parts.slice(-3)]
  })

  return (
    <div class="buffer-switcher">
      <Show when={tab()}>
        {(current) => (
          <>
            <button
              type="button"
              class="buffer-switcher-main"
              title={current().path ?? current().name}
              aria-label={`${t('cmd.view.quickSwitcher')} — ${current().path ?? current().name}`}
              onClick={() => void runCommand('view.quickSwitcher')}
            >
              <FileIcon name={current().name} theme={settings().iconTheme} size={14} />
              <span class="buffer-crumbs">
                <For each={segments()}>
                  {(segment, index) => (
                    <>
                      <Show when={index() > 0}>
                        <span class="buffer-crumb-sep" aria-hidden="true">
                          /
                        </span>
                      </Show>
                      <span
                        class={index() === segments().length - 1 ? 'buffer-crumb buffer-crumb-leaf' : 'buffer-crumb'}
                      >
                        {segment}
                      </span>
                    </>
                  )}
                </For>
              </span>
              <Show when={current().dirty}>
                <span class="dirty-dot" title={t('common.unsavedChanges')} aria-label={t('common.unsavedChanges')} />
              </Show>
              <Show when={current().readonly}>
                <Icon name="lock" size={11} />
              </Show>
            </button>
            <button
              type="button"
              class="buffer-switcher-close"
              title={t('a11y.closeTab')}
              aria-label={t('a11y.closeTab')}
              onClick={() => void useAppStore.getState().closeTab(current().id)}
            >
              <Icon name="close" size={11} />
            </button>
          </>
        )}
      </Show>
    </div>
  )
}
