/** Project explorer: a lazily loaded directory tree. */

import { createEffect, createMemo, createSignal, For, onSettled, Show, type Accessor } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { DirEntry } from '@shared/types'
import { useAppStore } from '../../store/app'
import { appActions } from '../../state/solid'
import { useUiStore } from '../../store/ui'
import { useT } from '../../core/i18n'
import { FileIcon } from '../../components/FileIcon'
import { Icon } from '../../components/Icons'

/** A lookup that lowercases each entry name at most once, even across queries. */
export function createLowercaseNameLookup(): (entry: DirEntry) => string {
  const cache = new WeakMap<DirEntry, string>()
  return (entry) => {
    let lower = cache.get(entry)
    if (lower === undefined) {
      lower = entry.name.toLowerCase()
      cache.set(entry, lower)
    }
    return lower
  }
}

/** `needle` is already lowercased by the parent, so nodes never re-case it. */
export function matchesFilter(entry: DirEntry, needle: string, lowercase: (entry: DirEntry) => string): boolean {
  return !needle || lowercase(entry).includes(needle)
}

/** Directories stay visible so their children can still be searched. */
export function filterRootEntries(
  entries: DirEntry[],
  needle: string,
  lowercase: (entry: DirEntry) => string,
): DirEntry[] {
  return entries.filter((entry) => entry.isDir || matchesFilter(entry, needle, lowercase))
}

/** Parent folder accepting both slash styles; roots stay roots. */
function parentPath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '')
  const slash = normalized.lastIndexOf('/')
  if (slash < 0) return normalized
  if (slash === 0) return '/'
  return normalized.slice(0, slash)
}

/** Join a folder and a file name using the separator the folder already uses. */
function joinPath(dir: string, name: string): string {
  const separator = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
  return dir.replace(/[\\/]+$/, '') + separator + name
}

/** Whether `path` is `ancestor` itself or lives inside it. */
function isSameOrInside(path: string, ancestor: string): boolean {
  if (path === ancestor) return true
  return path.startsWith(ancestor + '/') || path.startsWith(ancestor + '\\')
}

/** Replace a path prefix after a rename, keeping the rest of the path. */
function remapPath(path: string, from: string, to: string): string {
  if (path === from) return to
  if (path.startsWith(from + '/') || path.startsWith(from + '\\')) return to + path.slice(from.length)
  return path
}

type EditMode = 'newFile' | 'newFolder' | 'rename'

interface EditingState {
  mode: EditMode
  dir: string
  entry?: DirEntry
}

interface MenuState {
  x: number
  y: number
  dir: string
  entry?: DirEntry
}

interface NodeProps {
  entry: DirEntry
  depth: number
  needle: Accessor<string>
  lowercase: (entry: DirEntry) => string
  expanded: Accessor<Set<string>>
  toggle: (path: string) => void
  childrenOf: (path: string) => DirEntry[] | undefined
  load: (path: string) => void
  open: (path: string) => void
  iconTheme: Accessor<string>
  menu: (event: MouseEvent, entry: DirEntry) => void
  editing: Accessor<EditingState | null>
  editValue: Accessor<string>
  setEditValue: (value: string) => void
  commitEdit: () => void
  cancelEdit: () => void
}

function InlineNameInput(props: {
  value: Accessor<string>
  placeholder: string
  onInput: (value: string) => void
  onCommit: () => void
  onCancel: () => void
}): JSX.Element {
  return (
    <input
      class="explorer-inline-input"
      value={props.value()}
      placeholder={props.placeholder}
      aria-label={props.placeholder}
      spellcheck={false}
      autofocus
      ref={(element) => queueMicrotask(() => element.select())}
      onInput={(event) => props.onInput(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          props.onCommit()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          props.onCancel()
        }
      }}
      onBlur={() => props.onCommit()}
    />
  )
}

function TreeNode(props: NodeProps): JSX.Element {
  const isOpen = createMemo(() => props.expanded().has(props.entry.path))
  const children = (): DirEntry[] | undefined => props.childrenOf(props.entry.path)
  const matches = createMemo(() => matchesFilter(props.entry, props.needle(), props.lowercase))
  const childMatches = createMemo(() =>
    (children() ?? []).some((child) => matchesFilter(child, props.needle(), props.lowercase)),
  )
  const t = useT()
  const renaming = createMemo(() => {
    const current = props.editing()
    return current?.mode === 'rename' && current.entry?.path === props.entry.path
  })
  const creatingHere = createMemo(() => {
    const current = props.editing()
    return current?.mode !== 'rename' && current?.dir === props.entry.path
  })

  createEffect(
    () => ({ isDir: props.entry.isDir, path: props.entry.path, open: isOpen() }),
    (source) => {
      if (source.isDir && source.open) props.load(source.path)
    },
  )

  return (
    <Show when={matches() || (props.entry.isDir && childMatches())}>
      <div class="explorer-node">
        <Show
          when={!renaming()}
          fallback={
            <div class="explorer-row" style={{ 'padding-left': `${8 + props.depth * 14}px` }}>
              <span class="explorer-arrow">{props.entry.isDir ? (isOpen() ? '▾' : '▸') : ''}</span>
              <FileIcon name={props.entry.name} isDirectory={props.entry.isDir} theme={props.iconTheme()} />
              <InlineNameInput
                value={props.editValue}
                placeholder={t('panel.filesNamePlaceholder')}
                onInput={props.setEditValue}
                onCommit={props.commitEdit}
                onCancel={props.cancelEdit}
              />
            </div>
          }
        >
          <div
            class="explorer-row"
            style={{ 'padding-left': `${8 + props.depth * 14}px` }}
            title={props.entry.path}
            onContextMenu={(event) => props.menu(event, props.entry)}
            onClick={() => {
              if (props.entry.isDir) {
                props.toggle(props.entry.path)
                props.load(props.entry.path)
              } else {
                props.open(props.entry.path)
              }
            }}
          >
            <span class="explorer-arrow">{props.entry.isDir ? (isOpen() ? '▾' : '▸') : ''}</span>
            <FileIcon name={props.entry.name} isDirectory={props.entry.isDir} theme={props.iconTheme()} />
            <span class="explorer-name">{props.entry.name}</span>
          </div>
        </Show>
        <Show when={props.entry.isDir && isOpen()}>
          <div>
            <Show when={creatingHere()}>
              <div class="explorer-row" style={{ 'padding-left': `${8 + (props.depth + 1) * 14}px` }}>
                <span class="explorer-arrow" />
                <InlineNameInput
                  value={props.editValue}
                  placeholder={t('panel.filesNamePlaceholder')}
                  onInput={props.setEditValue}
                  onCommit={props.commitEdit}
                  onCancel={props.cancelEdit}
                />
              </div>
            </Show>
            <Show
              when={children() === undefined}
              fallback={
                <For each={children() ?? []}>
                  {(child) => (
                    <TreeNode
                      entry={child}
                      depth={props.depth + 1}
                      needle={props.needle}
                      lowercase={props.lowercase}
                      expanded={props.expanded}
                      toggle={props.toggle}
                      childrenOf={props.childrenOf}
                      load={props.load}
                      open={props.open}
                      iconTheme={props.iconTheme}
                      menu={props.menu}
                      editing={props.editing}
                      editValue={props.editValue}
                      setEditValue={props.setEditValue}
                      commitEdit={props.commitEdit}
                      cancelEdit={props.cancelEdit}
                    />
                  )}
                </For>
              }
            >
              <div class="empty-state">{t('panel.loading')}</div>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  )
}

export function ExplorerView(): JSX.Element {
  const root = createMemo(() => useAppStore().workspaceRoot)
  const roots = createMemo(() => useAppStore().workspaceRoots)
  // With no folder open the sidebar is still the place to pick up where the
  // last session stopped, instead of showing an empty tree.
  const recentFiles = createMemo(() => useAppStore().settings.recentFiles ?? [])
  const recentWorkspaces = createMemo(() => useAppStore().settings.recentWorkspaces ?? [])
  const [entries, setEntries] = createSignal<DirEntry[]>([])
  const [children, setChildren] = createSignal<Record<string, DirEntry[]>>({})
  const [expanded, setExpanded] = createSignal<Set<string>>(new Set())
  const [filter, setFilter] = createSignal('')
  const [menu, setMenu] = createSignal<MenuState | null>(null)
  const [editing, setEditing] = createSignal<EditingState | null>(null)
  const [editValue, setEditValue] = createSignal('')
  const actions = appActions()
  const iconTheme = createMemo(() => useAppStore().settings.iconTheme)
  const loading = new Set<string>()
  const t = useT()

  const reload = (path: string, target: 'root' | 'child'): void => {
    void window.api.fs
      .readDir(path)
      .then((list) => {
        if (target === 'root') setEntries(list)
        else setChildren((state) => ({ ...state, [path]: list }))
      })
      .catch(() => {
        if (target === 'root') setEntries([])
        else setChildren((state) => ({ ...state, [path]: [] }))
      })
  }

  const refreshDir = async (dir: string): Promise<void> => {
    if (dir === root()) {
      const list = await window.api.fs.readDir(dir)
      setEntries(list)
      return
    }
    const list = await window.api.fs.readDir(dir)
    setChildren((state) => ({ ...state, [dir]: list }))
  }

  createEffect(
    () => root(),
    (currentRoot) => {
      setChildren({})
      setExpanded(new Set<string>())
      setMenu(null)
      setEditing(null)
      if (currentRoot) reload(currentRoot, 'root')
      else setEntries([])
    },
  )

  onSettled(() => {
    const dismiss = (event: PointerEvent): void => {
      const target = event.target as HTMLElement | null
      if (!target?.closest?.('.explorer-context-menu')) setMenu(null)
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null)
    }
    window.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('keydown', escape)
    }
  })

  const load = (path: string): void => {
    if (children()[path] !== undefined || loading.has(path)) return
    loading.add(path)
    void window.api.fs
      .readDir(path)
      .then((list) => setChildren((state) => ({ ...state, [path]: list })))
      .catch(() => setChildren((state) => ({ ...state, [path]: [] })))
      .finally(() => loading.delete(path))
  }

  const toggle = (path: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const chooseFolder = async (add: boolean): Promise<string | null> => {
    const result = await window.api.fs.openDialog({ title: t('panel.filesOpenFolderTitle'), directory: true })
    const folder = result.filePaths[0]
    if (!folder) return null
    if (add) actions.setWorkspaceRoots([...new Set([...roots(), folder])])
    else {
      actions.setWorkspaceRoot(folder)
      actions.toast(t('panel.filesWorkspace', { name: folder.split(/[\\/]/).pop() ?? '' }), 'success')
    }
    return folder
  }

  const openMenu = (event: MouseEvent, entry?: DirEntry): void => {
    event.preventDefault()
    event.stopPropagation()
    const currentRoot = root()
    if (!currentRoot) return
    const dir = entry ? (entry.isDir ? entry.path : parentPath(entry.path)) : currentRoot
    const width = 210
    const height = entry ? 260 : 150
    setMenu({
      x: Math.max(6, Math.min(event.clientX, window.innerWidth - width - 6)),
      y: Math.max(6, Math.min(event.clientY, window.innerHeight - height - 6)),
      dir,
      entry,
    })
  }

  const startCreate = (mode: 'newFile' | 'newFolder', dir: string): void => {
    setMenu(null)
    if (dir !== root()) {
      setExpanded((previous) => new Set(previous).add(dir))
      load(dir)
    }
    setEditing({ mode, dir })
    setEditValue('')
  }

  const startRename = (entry: DirEntry): void => {
    setMenu(null)
    setEditing({ mode: 'rename', dir: parentPath(entry.path), entry })
    setEditValue(entry.name)
  }

  const cancelEdit = (): void => {
    setEditing(null)
    setEditValue('')
  }

  const reportFailure = (error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error)
    actions.toast(t('panel.filesOpFailed', { error: message }), 'error')
  }

  const uniqueCopyPath = async (entry: DirEntry, dir: string): Promise<string> => {
    const dot = entry.name.lastIndexOf('.')
    const hasExtension = !entry.isDir && dot > 0
    const base = hasExtension ? entry.name.slice(0, dot) : entry.name
    const extension = hasExtension ? entry.name.slice(dot) : ''
    for (let attempt = 1; attempt < 1000; attempt += 1) {
      const suffix = attempt === 1 ? ' copy' : ` copy ${attempt}`
      const candidate = joinPath(dir, `${base}${suffix}${extension}`)
      if (!(await window.api.fs.exists(candidate))) return candidate
    }
    return joinPath(dir, `${base} copy ${Date.now()}${extension}`)
  }

  const copyDirectory = async (from: string, to: string, depth = 0): Promise<void> => {
    if (depth > 64) throw new Error('Folder is nested too deeply to duplicate')
    await window.api.fs.makeDir(to)
    const list = await window.api.fs.readDir(from)
    for (const child of list) {
      const destination = joinPath(to, child.name)
      if (child.isDir) await copyDirectory(child.path, destination, depth + 1)
      else await window.api.fs.copyFile(child.path, destination)
    }
  }

  const duplicateEntry = async (entry: DirEntry): Promise<void> => {
    setMenu(null)
    const dir = parentPath(entry.path)
    try {
      const target = await uniqueCopyPath(entry, dir)
      if (entry.isDir) await copyDirectory(entry.path, target)
      else await window.api.fs.copyFile(entry.path, target)
      await refreshDir(dir)
      actions.toast(t('panel.filesDuplicated', { name: target.split(/[\\/]/).pop() ?? '' }), 'success')
    } catch (error) {
      reportFailure(error)
    }
  }

  const deleteEntry = async (entry: DirEntry): Promise<void> => {
    setMenu(null)
    const confirmed = await useUiStore.getState().askConfirm({
      title: t('panel.filesDeleteConfirmTitle', { name: entry.name }),
      message: t('panel.filesDeleteConfirm', { name: entry.name }),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
    })
    if (!confirmed) return
    try {
      await window.api.fs.remove(entry.path)
      const app = useAppStore.getState()
      const affected = app.tabs.filter((tab) => tab.path && isSameOrInside(tab.path, entry.path))
      for (const tab of affected) await app.closeTab(tab.id, true)
      setExpanded((previous) => new Set([...previous].filter((path) => !isSameOrInside(path, entry.path))))
      setChildren((previous) =>
        Object.fromEntries(Object.entries(previous).filter(([path]) => !isSameOrInside(path, entry.path))),
      )
      await refreshDir(parentPath(entry.path))
      actions.toast(t('panel.filesDeleted', { name: entry.name }), 'success')
    } catch (error) {
      reportFailure(error)
    }
  }

  const copyPathToClipboard = async (path: string | null): Promise<void> => {
    setMenu(null)
    if (!path) return
    try {
      await window.api.clipboard.writeText(path)
      actions.toast(t('panel.filesPathCopied'), 'success')
    } catch (error) {
      reportFailure(error)
    }
  }

  const revealPath = async (path: string | null): Promise<void> => {
    setMenu(null)
    if (!path) return
    try {
      await window.api.fs.showInFolder(path)
    } catch (error) {
      reportFailure(error)
    }
  }

  const commitEdit = async (): Promise<void> => {
    const current = editing()
    if (!current) return
    const name = editValue().trim()
    setEditing(null)
    setEditValue('')
    if (!name) return
    if (name === '.' || name === '..' || /[\\/]/.test(name)) {
      actions.toast(t('panel.filesInvalidName'), 'error')
      return
    }
    if (current.mode === 'rename' && current.entry && name === current.entry.name) return
    const target = joinPath(current.dir, name)
    try {
      if (current.mode === 'newFile') {
        if (await window.api.fs.exists(target)) {
          actions.toast(t('panel.filesExists', { name }), 'error')
          return
        }
        await window.api.fs.writeTextFile(target, '')
        await refreshDir(current.dir)
        actions.toast(t('panel.filesCreated', { name }), 'success')
        await actions.openPath(target)
        return
      }
      if (current.mode === 'newFolder') {
        if (await window.api.fs.exists(target)) {
          actions.toast(t('panel.filesExists', { name }), 'error')
          return
        }
        await window.api.fs.makeDir(target)
        await refreshDir(current.dir)
        actions.toast(t('panel.filesCreated', { name }), 'success')
        return
      }
      const oldPath = current.entry?.path
      if (!oldPath) return
      if (await window.api.fs.exists(target)) {
        actions.toast(t('panel.filesExists', { name }), 'error')
        return
      }
      await window.api.fs.rename(oldPath, target)
      const app = useAppStore.getState()
      for (const tab of app.tabs) {
        if (!tab.path || !isSameOrInside(tab.path, oldPath)) continue
        const nextPath = remapPath(tab.path, oldPath, target)
        app.updateTab(tab.id, { path: nextPath, name: nextPath.split(/[\\/]/).pop() ?? tab.name })
      }
      setExpanded((previous) => new Set([...previous].map((path) => remapPath(path, oldPath, target))))
      setChildren((previous) =>
        Object.fromEntries(
          Object.entries(previous).map(([path, list]) => [
            remapPath(path, oldPath, target),
            list.map((item) => ({ ...item, path: remapPath(item.path, oldPath, target) })),
          ]),
        ),
      )
      await refreshDir(current.dir)
      actions.toast(t('panel.filesRenamed', { name }), 'success')
    } catch (error) {
      reportFailure(error)
    }
  }

  const needle = createMemo(() => filter().toLowerCase())
  const lowercase = createLowercaseNameLookup()
  const visible = createMemo(() => filterRootEntries(entries(), needle(), lowercase))
  const extraRoots = createMemo(() => roots().filter((item) => item !== root()))
  const rootCreating = createMemo(() => {
    const current = editing()
    return current?.mode !== 'rename' && current?.dir === root()
  })

  return (
    <div class="panel explorer-view">
      <div class="workbench-view-bar">
        <span class="panel-title" title={root() ?? undefined}>
          {root() ? root()?.split(/[\\/]/).pop() : t('panel.filesExplorer')}
        </span>
        <Show when={root()}>
          <span class="bar-actions">
            <button
              class="icon-btn"
              title={t('panel.filesChangeFolder')}
              aria-label={t('panel.filesChangeFolder')}
              onClick={() => void chooseFolder(false)}
            >
              <Icon name="folder" size={14} />
            </button>
            <button
              class="icon-btn"
              title={t('panel.filesAddFolder')}
              aria-label={t('panel.filesAddFolder')}
              onClick={() => void chooseFolder(true)}
            >
              <Icon name="newFile" size={14} />
            </button>
            <button
              class="icon-btn"
              title={t('panel.filesRefresh')}
              aria-label={t('panel.filesRefresh')}
              onClick={() => {
                const current = root()
                if (current) reload(current, 'root')
              }}
            >
              <Icon name="refresh" size={14} />
            </button>
          </span>
        </Show>
      </div>
      <Show when={root()}>
        <input
          class="panel-input explorer-filter"
          placeholder={t('panel.filesFilter')}
          value={filter()}
          onInput={(event) => setFilter(event.currentTarget.value)}
        />
      </Show>
      <Show when={extraRoots().length > 0}>
        <div class="explorer-roots">
          <For each={extraRoots()}>
            {(item) => (
              <button
                title={item}
                onClick={() => actions.setWorkspaceRoots([...roots().filter((r) => r !== item), item])}
              >
                {item.split(/[\\/]/).pop() ?? item}
              </button>
            )}
          </For>
        </div>
      </Show>
      <div
        class="workbench-explorer-list"
        onContextMenu={(event) => {
          if (!(event.target as HTMLElement).closest?.('.explorer-row')) openMenu(event)
        }}
      >
        <Show
          when={root()}
          fallback={
            <div class="explorer-idle">
              <button class="explorer-idle-open" onClick={() => void chooseFolder(false)}>
                {t('panel.filesOpenFolder')}
              </button>
              <Show when={recentFiles().length > 0}>
                <div class="explorer-idle-title">{t('welcome.recentFiles')}</div>
                <For each={recentFiles().slice(0, 8)}>
                  {(path) => (
                    <button class="explorer-row" title={path} onClick={() => void actions.openPath(path)}>
                      <span class="explorer-name">{path.split(/[\\/]/).pop()}</span>
                    </button>
                  )}
                </For>
              </Show>
              <Show when={recentWorkspaces().length > 0}>
                <div class="explorer-idle-title">{t('palette.recentWorkspace')}</div>
                <For each={recentWorkspaces().slice(0, 6)}>
                  {(path) => (
                    <button class="explorer-row" title={path} onClick={() => actions.setWorkspaceRoot(path)}>
                      <span class="explorer-name">{path.split(/[\\/]/).pop()}</span>
                    </button>
                  )}
                </For>
              </Show>
            </div>
          }
        >
          <Show when={rootCreating()}>
            <div class="explorer-row" style={{ 'padding-left': '8px' }}>
              <span class="explorer-arrow" />
              <InlineNameInput
                value={editValue}
                placeholder={t('panel.filesNamePlaceholder')}
                onInput={setEditValue}
                onCommit={() => void commitEdit()}
                onCancel={cancelEdit}
              />
            </div>
          </Show>
          <For each={visible()}>
            {(entry) => (
              <TreeNode
                entry={entry}
                depth={0}
                needle={needle}
                lowercase={lowercase}
                expanded={expanded}
                toggle={toggle}
                childrenOf={(path) => children()[path]}
                load={load}
                open={(path) => void actions.openPath(path)}
                iconTheme={iconTheme}
                menu={openMenu}
                editing={editing}
                editValue={editValue}
                setEditValue={setEditValue}
                commitEdit={() => void commitEdit()}
                cancelEdit={cancelEdit}
              />
            )}
          </For>
        </Show>
      </div>
      <Show when={menu()}>
        {(current) => (
          <div
            class="explorer-context-menu"
            role="menu"
            style={{ left: `${current().x}px`, top: `${current().y}px` }}
            onContextMenu={(event) => event.preventDefault()}
          >
            <button role="menuitem" onClick={() => startCreate('newFile', current().dir)}>
              {t('panel.filesNewFile')}
            </button>
            <button role="menuitem" onClick={() => startCreate('newFolder', current().dir)}>
              {t('panel.filesNewFolder')}
            </button>
            <Show when={current().entry}>
              {(entry) => (
                <>
                  <div class="explorer-context-sep" />
                  <button role="menuitem" onClick={() => startRename(entry())}>
                    {t('common.rename')}
                  </button>
                  <button role="menuitem" onClick={() => void duplicateEntry(entry())}>
                    {t('panel.filesDuplicate')}
                  </button>
                  <button class="danger" role="menuitem" onClick={() => void deleteEntry(entry())}>
                    {t('panel.filesDelete')}
                  </button>
                  <div class="explorer-context-sep" />
                  <button role="menuitem" onClick={() => void copyPathToClipboard(entry().path)}>
                    {t('panel.filesCopyPath')}
                  </button>
                  <button role="menuitem" onClick={() => void revealPath(entry().path)}>
                    {t('panel.filesShowInFolder')}
                  </button>
                </>
              )}
            </Show>
            <Show when={!current().entry}>
              <>
                <div class="explorer-context-sep" />
                <button
                  role="menuitem"
                  onClick={() => {
                    const dir = current().dir
                    setMenu(null)
                    void refreshDir(dir).catch(reportFailure)
                  }}
                >
                  {t('panel.filesRefresh')}
                </button>
              </>
            </Show>
          </div>
        )}
      </Show>
    </div>
  )
}
