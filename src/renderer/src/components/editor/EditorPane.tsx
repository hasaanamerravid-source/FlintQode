import type { JSX } from '@solidjs/web'
import { Loading, Show, For, createEffect, createMemo, createSignal, lazy } from 'solid-js'
import type { EditorView } from '@codemirror/view'
import { useAppStore } from '../../store/app'
import { CodeEditor } from './CodeEditor'
import { runCommand } from '../../core/commands'
import { AppLogo } from '../AppLogo'
import { BufferSwitcher } from '../BufferSwitcher'
import { Icon } from '../Icons'
import { useT } from '../../core/i18n'
import { appActions, useActiveTab, useSettings } from '../../state/solid'

/*
 * Heavy parts of the UI are loaded on demand: the markdown preview and the
 * minimap are not needed to open a text file, and on a small machine every
 * megabyte of JavaScript counts.
 */
const MarkdownPreview = lazy(() => import('./MarkdownPreview').then((m) => ({ default: m.MarkdownPreview })))
const Minimap = lazy(() => import('./Minimap').then((m) => ({ default: m.Minimap })))

function PreviewLoading(): JSX.Element {
  return <div class="empty-state">Loading…</div>
}

function ViewSwitcher(props: { view: string; onChange: (v: 'source' | 'preview' | 'split') => void }): JSX.Element {
  const options: { id: 'source' | 'preview' | 'split'; label: string }[] = [
    { id: 'source', label: 'Source' },
    { id: 'split', label: 'Split' },
    { id: 'preview', label: 'Preview' },
  ]
  return (
    <div class="view-switch">
      <For each={options}>
        {(o) => (
          <button
            class={['chip', { active: props.view === o.id }]}
            aria-pressed={props.view === o.id ? 'true' : 'false'}
            onClick={() => props.onChange(o.id)}
            title={`${o.label} view`}
          >
            {o.label}
          </button>
        )}
      </For>
    </div>
  )
}

export function EditorPane(): JSX.Element {
  const activeTab = useActiveTab()
  const settings = useSettings()
  const splitView = createMemo(() => useAppStore().splitView)
  const t = useT()

  const [editorView, setEditorView] = createSignal<EditorView | null>(null)
  const [minimapRevision, setMinimapRevision] = createSignal(0)
  const touchMinimap = (): void => {
    setMinimapRevision((value) => value + 1)
  }
  const [source, setSource] = createSignal('')

  createEffect(
    () => useAppStore().activeTabId,
    (activeTabId) => {
      // Read the freshest content from the store: the previous editor flushes its
      // buffer into the store while unmounting, so the preview is never stale.
      const fresh = useAppStore.getState().tabs.find((entry) => entry.id === activeTabId)
      setSource(fresh?.content ?? '')
      setEditorView(null)
    },
  )

  const handleContentChange = (text: string): void => {
    // Hidden previews do not need a new source signal; the parse happens only
    // while the preview is mounted.
    const state = useAppStore.getState()
    const current = state.tabs.find((entry) => entry.id === state.activeTabId)
    if (current?.view === 'source') return
    setSource(text)
  }

  return (
    <Show
      when={activeTab()}
      fallback={
        <div class="editor-pane welcome-pane">
          <div class="welcome-card">
            <AppLogo size={64} variant="icon" />
            <h1>{t('app.name')}</h1>
            <p class="welcome-tagline">{t('app.description')}</p>

            <div class="welcome-actions">
              <button class="welcome-action primary" onClick={() => void runCommand('file.open')}>
                <Icon name="open" size={16} />
                <span>{t('welcome.action.open')}</span>
                <kbd>Ctrl O</kbd>
              </button>
              <button class="welcome-action" onClick={() => void runCommand('file.new')}>
                <Icon name="newFile" size={16} />
                <span>{t('welcome.action.new')}</span>
                <kbd>Ctrl N</kbd>
              </button>
              <button class="welcome-action" onClick={() => void runCommand('view.commandPalette')}>
                <Icon name="search" size={16} />
                <span>{t('welcome.action.commands')}</span>
                <kbd>Ctrl Shift P</kbd>
              </button>
            </div>

            <p class="welcome-hint">Drag files here, or open a folder from the sidebar to search a whole project.</p>
          </div>
        </div>
      }
    >
      {(tab) => {
        /*
         * Resize the pane immediately left of a divider. Both the source split
         * and the markdown preview divider use this; the old handler wrote the
         * new width onto the divider itself (or was not attached at all), so
         * dragging did nothing.
         */
        const resizeLeftPane = (divider: HTMLElement, deltaX: number, startWidth: number): void => {
          const container = divider.parentElement
          if (!container) return
          const max = Math.max(160, container.getBoundingClientRect().width - 160)
          const width = Math.min(max, Math.max(160, startWidth + deltaX))
          const left = divider.previousElementSibling as HTMLElement | null
          if (left) left.style.flex = `0 0 ${width}px`
        }

        const startDividerDrag = (e: MouseEvent): void => {
          if (e.button !== 0) return
          e.preventDefault()
          const divider = e.currentTarget as HTMLElement
          const left = divider.previousElementSibling as HTMLElement | null
          const container = divider.parentElement
          if (!left || !container) return
          const startX = e.clientX
          const startWidth = left.getBoundingClientRect().width
          const previousSelect = document.body.style.userSelect
          const previousCursor = document.body.style.cursor
          document.body.style.userSelect = 'none'
          document.body.style.cursor = 'col-resize'
          const move = (ev: MouseEvent): void => resizeLeftPane(divider, ev.clientX - startX, startWidth)
          const up = (): void => {
            document.body.style.userSelect = previousSelect
            document.body.style.cursor = previousCursor
            document.removeEventListener('mousemove', move)
            document.removeEventListener('mouseup', up)
          }
          document.addEventListener('mousemove', move)
          document.addEventListener('mouseup', up)
        }

        const onDividerKeyDown = (e: KeyboardEvent): void => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const divider = e.currentTarget as HTMLElement
          const left = divider.previousElementSibling as HTMLElement | null
          if (!left) return
          const step = e.shiftKey ? 48 : 16
          resizeLeftPane(divider, e.key === 'ArrowLeft' ? -step : step, left.getBoundingClientRect().width)
        }

        const showSource = (): boolean => tab().view !== 'preview'
        const showPreview = (): boolean => tab().view !== 'source' && tab().mode === 'markdown'

        // The preview only receives a source while it is visible. When it is
        // switched back on, seed it from the live editor (or the flushed tab).
        createEffect(
          () => tab().view,
          (view) => {
            if (view === 'source' || tab().mode !== 'markdown') return
            const stored = useAppStore.getState().tabs.find((entry) => entry.id === tab().id)?.content ?? ''
            setSource(editorView()?.state.doc.toString() ?? stored)
          },
        )

        /** Resolve a relative link of the preview against the folder of the file. */
        const openRelativeLink = (target: string): void => {
          const clean = target.replace(/^#.*$/, '')
          if (!clean) return
          const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(clean)?.[1]?.toLowerCase()
          if (scheme) {
            // Only web and mail links leave the app. javascript:, data: and
            // custom handlers must never be handed to window.open.
            if (scheme === 'http' || scheme === 'https' || scheme === 'mailto') {
              window.open(clean, '_blank', 'noopener,noreferrer')
            }
            return
          }
          const current = tab()
          const dir = current.path
            ? current.path.replace(/[\\/][^\\/]*$/, '')
            : (useAppStore.getState().workspaceRoot ?? '')
          if (!dir) return
          void useAppStore.getState().openPath(`${dir}/${clean.replace(/^\.\//, '')}`)
        }

        return (
          <div class="editor-pane">
            <BufferSwitcher />
            <Show when={tab().largeFile}>
              <div class="large-file-banner">
                <Icon name="warning" size={13} />
                <span>
                  Large file
                  {tab().size ? ` (${((tab().size ?? 0) / 1024 / 1024).toFixed(1)} MB)` : ''} — opened read-only, syntax
                  highlighting is off
                  {tab().truncatedBytes
                    ? `, showing the first ${(((tab().size ?? 0) - (tab().truncatedBytes ?? 0)) / 1024 / 1024).toFixed(0)} MB — saving is disabled to avoid data loss`
                    : ''}
                  .
                </span>
              </div>
            </Show>
            <Show when={tab().mode === 'markdown'}>
              <ViewSwitcher view={tab().view} onChange={(v) => appActions().updateTab(tab().id, { view: v })} />
            </Show>
            <div class="split-view">
              <Show when={showSource()}>
                <div class="editor-pane">
                  <CodeEditor
                    tab={tab()}
                    onContentChange={handleContentChange}
                    onViewReady={(view) => {
                      setEditorView(view)
                      touchMinimap()
                    }}
                    onEditorActivity={touchMinimap}
                    previewVisible={showPreview()}
                  />
                  <Show when={settings().showMinimap && !settings().lowMemory}>
                    <Loading fallback={null}>
                      <Minimap
                        getView={() => editorView()}
                        revision={minimapRevision()}
                        width={settings().minimapWidth}
                      />
                    </Loading>
                  </Show>
                </div>
              </Show>
              <Show when={showSource() && splitView()}>
                <div
                  class="split-divider"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize editor panes"
                  tabindex={0}
                  title="Drag to resize — both panes edit the same buffer"
                  onMouseDown={startDividerDrag}
                  onKeyDown={onDividerKeyDown}
                />
              </Show>
              <Show when={showSource() && splitView()}>
                <div class="editor-pane">
                  <CodeEditor tab={tab()} onContentChange={handleContentChange} previewVisible={showPreview()} />
                </div>
              </Show>
              <Show when={showSource() && showPreview()}>
                <div
                  class="split-divider"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize preview pane"
                  tabindex={0}
                  title="Drag to resize"
                  onMouseDown={startDividerDrag}
                  onKeyDown={onDividerKeyDown}
                />
              </Show>
              <Show when={showPreview()}>
                <div class="editor-pane">
                  <Loading fallback={<PreviewLoading />}>
                    <MarkdownPreview source={source()} onOpenLink={openRelativeLink} />
                  </Loading>
                </div>
              </Show>
            </div>
          </div>
        )
      }}
    </Show>
  )
}
