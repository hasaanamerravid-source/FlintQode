import type { Command } from '@shared/types'
import { useAppStore } from '../store/app'
import { useUiStore } from '../store/ui'
import { getEditor } from './editors'
import { getView } from './views'
import { runActiveFile, stopRun } from './runState'
import { useTerminalStore } from './terminalState'
import { registerCommands } from './commands'
import { setHighlightAll } from './highlightAll'
import { jumpToBookmark, toggleBookmarkAt } from './bookmarks'
import {
  changeCase,
  convertCase,
  escapeHtml,
  formatJson,
  joinLines,
  makeUuid,
  minifyJson,
  removeDuplicateLines,
  sortLines,
  transposeChars,
  trimTrailingWhitespace,
} from './transforms'
import { languageLabel } from './languages'
import { diffAgainstHead } from './gitGutter'
import {
  applyCodeAction,
  findReferences,
  formatDocument,
  goToDefinition,
  renameSymbol,
  searchWorkspaceSymbols,
} from './lspCommands'
import { FILE_FILTERS } from './defaults'
import { projectFolder } from './projectConfig'
import { relativeToWorkspace } from './pathUtils'
import { expandToLine, expandToWord, findAllMatches, wordRangeAt } from './selectionTools'
import { lastWorkspace } from './recentWorkspaces'
import { addCursorAbove, addCursorBelow, cursorMatchingBracket, toggleComment } from '@codemirror/commands'
import { foldAll, foldCode, unfoldAll, unfoldCode } from '@codemirror/language'
import { EditorSelection, type StateCommand } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

const store = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()

function activeTab(): ReturnType<typeof store>['tabs'][number] | undefined {
  const s = store()
  return s.tabs.find((t) => t.id === s.activeTabId)
}

function activeView(): ReturnType<typeof getView> {
  return getView(store().activeTabId)
}

/**
 * Parent folder of a file path, accepting both slash styles. Windows drive and
 * UNC roots are kept as directories instead of collapsing to `C:` or `//server`.
 */
function parentFolder(filePath: string | undefined): string | undefined {
  if (!filePath) return undefined
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+$/, '')
  const lastSlash = normalized.lastIndexOf('/')
  if (lastSlash < 0) return undefined
  if (normalized.startsWith('/') && lastSlash === 0) return '/'
  if (/^[A-Za-z]:\//.test(normalized) && lastSlash === 2) return `${normalized.slice(0, 2)}/`
  return normalized.slice(0, lastSlash) || undefined
}

/** Apply a text transform to the selection, or to the whole document. */
function applyTransform(fn: (text: string) => string): void {
  const view = activeView()
  if (view) {
    const range = view.state.selection.main
    const selected = view.state.sliceDoc(range.from, range.to)
    const hasSelection = selected.length > 0
    const target = hasSelection ? selected : view.state.doc.toString()
    const result = fn(target)
    if (result === target) return
    view.dispatch({
      changes: hasSelection
        ? { from: range.from, to: range.to, insert: result }
        : { from: 0, to: view.state.doc.length, insert: result },
    })
    return
  }
  const editor = getEditor(store().activeTabId)
  if (!editor) return
  const selection = editor.getSelection()
  const hasSelection = selection.text.length > 0
  const target = hasSelection ? selection.text : editor.getContent()
  const result = fn(target)
  if (result === target) return
  if (hasSelection) editor.replaceSelection(result)
  else editor.setContent(result)
}

/** Insert an empty line above or below the current line and put the cursor on it. */
function insertLineNextTo(where: 'above' | 'below'): void {
  const view = activeView()
  if (!view) return
  const range = view.state.selection.main
  const line = view.state.doc.lineAt(range.to)
  if (where === 'above') {
    view.dispatch({
      changes: { from: line.from, insert: '\n' },
      selection: { anchor: line.from },
    })
  } else {
    view.dispatch({
      changes: { from: line.to, insert: '\n' },
      selection: { anchor: line.to + 1 },
    })
  }
  view.focus()
}

/** Run a CodeMirror state command against the active editor. */
function runStateCommand(command: StateCommand): void {
  const view = activeView()
  if (!view) return
  command({ state: view.state, dispatch: (transaction) => view.dispatch(transaction) })
  view.focus()
}

/** Run a CodeMirror view command against the active editor. */
function runViewCommand(command: (view: EditorView) => boolean): void {
  const view = activeView()
  if (!view) return
  command(view)
  view.focus()
}

const closedTabs: { path: string | null; name: string; content: string; language: string }[] = []

/** The active file's path, or null. */
function activeFilePath(): string | null {
  return activeTab()?.path ?? null
}

/** Show the git status of the current file (branch + changed files). */
async function showGitStatus(): Promise<void> {
  const state = store()
  const path = activeFilePath()
  if (!path) {
    state.toast('There is no git repository for the current file', 'error')
    return
  }
  try {
    const result = await window.api.git.status(path)
    if (!result.status) {
      state.toast('Not a git repository (or git is not installed)', 'error')
      return
    }
    state.setBottomTab('problems')
    state.setBottomPanelVisible(true)
    const lines: string[] = [`Branch: ${result.status.branch || '(detached)'}`]
    lines.push(`Changed files: ${result.status.files.length}`)
    for (const file of result.status.files.slice(0, 50)) {
      const arrow = ` +${file.additions} -${file.deletions}`
      lines.push(`${file.status} ${file.path}${arrow}`)
    }
    state.toast(lines.join('\n'), 'info')
  } catch (error) {
    state.toast(`Could not run git: ${String(error)}`, 'error')
  }
}

/** Show the git diff of the current file in the problems panel. */
async function showGitDiff(): Promise<void> {
  const state = store()
  const path = activeFilePath()
  if (!path) {
    state.toast('There is no git repository for the current file', 'error')
    return
  }
  try {
    // Diff the live buffer, not the last save on disk: unsaved edits belong to
    // the diff the user is looking at.
    const view = activeView()
    const content = view?.state.doc.toString() ?? activeTab()?.content ?? ''
    const api = window.api?.git
    let diff: string
    if (api?.headContent) {
      const head = await api.headContent(path)
      diff = diffAgainstHead(path, head, content)
    } else {
      diff = (await api?.diff?.(path)) ?? ''
    }
    if (!diff || !diff.trim()) {
      state.toast('No changes relative to git', 'info')
      return
    }
    state.toast(diff, 'info')
  } catch (error) {
    state.toast(`Could not run git: ${String(error)}`, 'error')
  }
}

/** Stage the current file with `git add`. */
async function stageGitFile(): Promise<void> {
  const state = store()
  const path = activeFilePath()
  if (!path) {
    state.toast('There is no git repository for the current file', 'error')
    return
  }
  try {
    await window.api.git.stage(path)
    state.toast('File staged')
  } catch (error) {
    state.toast(`Could not stage: ${String(error)}`, 'error')
  }
}

/** Commit changes with a message (VS Code style). */
async function commitGitChanges(): Promise<void> {
  const state = store()
  const path = activeFilePath()
  if (!path) {
    state.toast('There is no git repository for the current file', 'error')
    return
  }
  const message = await useUiStore.getState().ask({
    title: 'Commit changes',
    message: 'Commit message',
    defaultValue: 'Save changes',
  })
  if (!message) return
  try {
    await window.api.git.commit(path, message)
    state.toast(`Committed: ${message}`)
  } catch (error) {
    state.toast(`Commit failed: ${String(error)}`, 'error')
  }
}

/** Export the active file as a standalone HTML document. */
async function exportActiveAsHtml(): Promise<void> {
  const state = store()
  const tab = state.tabs.find((t) => t.id === state.activeTabId)
  const editor = getEditor(state.activeTabId)
  const content = editor?.getContent() ?? tab?.content ?? ''
  if (!content.trim()) return
  // Markdown goes through the same DOMPurify path as the preview. Code and the
  // file name are escaped: neither is markup, even when they contain tags.
  const body =
    tab?.mode === 'markdown'
      ? (await import('../components/editor/MarkdownPreview')).renderMarkdown(content)
      : escapeHtml(content)
  const name = tab?.name ?? 'Untitled'
  const safe = body
  const title = escapeHtml(name)
  const doc = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:var(--font-mono);margin:2rem;max-width:48rem}pre{background:#0f172a;color:#e2e8f0;padding:1rem;border-radius:8px;overflow:auto}</style></head><body>${safe}</body></html>`
  try {
    const file = await window.api.fs.saveDialog({
      title: 'Export as HTML',
      defaultPath: `${name.replace(/\.[a-z0-9]+$/i, '')}.html`,
      filters: [{ name: 'HTML', extensions: ['html'] }],
    })
    if (file.canceled || !file.filePath) return
    await window.api.fs.writeTextFile(file.filePath, doc)
    state.toast(`Exported ${name} as HTML`)
  } catch (error) {
    state.toast(`Export failed: ${String(error)}`, 'error')
  }
}

/** Toggle a boolean setting and remember it for the next session. */
function toggleSetting(
  key:
    | 'showStatusBar'
    | 'lineWrapping'
    | 'showLineNumbers'
    | 'showMinimap'
    | 'showIndentGuides'
    | 'showInvisibles'
    | 'showSidebar',
): void {
  const settings = store().settings
  const next = !settings[key]
  store().setSettings({ [key]: next } as Partial<typeof settings>)
  void store().saveSettings()
}

export const builtinCommands: Command[] = [
  /* ------------------------------- File ------------------------------ */
  {
    id: 'file.new',
    title: 'New file',
    category: 'File',
    shortcut: 'Ctrl+N',
    run: () => {
      store().newTab()
    },
  },
  {
    id: 'file.newWindow',
    title: 'New window',
    category: 'File',
    run: () => {
      void window.api.win.newWindow()
    },
  },
  {
    id: 'file.open',
    title: 'Open file…',
    category: 'File',
    shortcut: 'Ctrl+O',
    run: async () => {
      const result = await window.api.fs.openDialog({ title: 'Open file', filters: FILE_FILTERS })
      if (result.canceled) return
      await store().openPaths(result.filePaths)
    },
  },
  {
    id: 'file.openFromClipboard',
    title: 'Open path from clipboard',
    category: 'File',
    run: async () => {
      const text = await window.api.clipboard.readText()
      const path = text.trim().replace(/^"|"$/g, '')
      if (path) await store().openPath(path)
    },
  },
  {
    id: 'file.openPath',
    title: 'Open path',
    category: 'File',
    hidden: true,
    run: async (payload?: unknown) => {
      const path = String(payload ?? '')
      if (path) await store().openPath(path)
    },
  },
  {
    id: 'file.openRecent',
    title: 'Open recent file',
    category: 'File',
    hidden: true,
    run: async (payload?: unknown) => {
      const path = String(payload ?? '')
      if (path) await store().openPath(path)
    },
  },
  {
    id: 'file.save',
    title: 'Save',
    category: 'File',
    shortcut: 'Ctrl+S',
    run: async () => {
      const id = store().activeTabId
      if (id) await store().saveTab(id)
    },
  },
  {
    id: 'file.saveAs',
    title: 'Save as…',
    category: 'File',
    shortcut: 'Ctrl+Shift+S',
    run: async () => {
      const id = store().activeTabId
      if (id) await store().saveTab(id, true)
    },
  },
  {
    id: 'file.saveAll',
    title: 'Save all',
    category: 'File',
    run: async () => {
      await store().saveAll()
    },
  },
  {
    id: 'file.close',
    title: 'Close tab',
    category: 'File',
    shortcut: 'Ctrl+W',
    run: async () => {
      const tab = activeTab()
      const id = store().activeTabId
      if (!id) return
      if (tab) {
        const editor = getEditor(id)
        closedTabs.push({
          path: tab.path,
          name: tab.name,
          content: editor ? editor.getContent() : tab.content,
          language: tab.language,
        })
      }
      await store().closeTab(id)
    },
  },
  {
    id: 'file.closeAll',
    title: 'Close all tabs',
    category: 'File',
    run: async () => {
      await store().closeAll()
    },
  },
  {
    id: 'file.reopenClosed',
    title: 'Reopen closed tab',
    category: 'File',
    shortcut: 'Ctrl+Shift+T',
    run: () => {
      const last = closedTabs.pop()
      if (!last) return
      const id = store().newTab({ path: last.path, name: last.name, content: last.content, language: last.language })
      void id
    },
  },
  {
    id: 'file.copyAbsolutePath',
    title: 'Copy absolute path',
    category: 'File',
    run: async () => {
      const path = activeFilePath()
      if (!path) {
        store().toast('There is no active file', 'error')
        return
      }
      await window.api.clipboard.writeText(path)
      store().toast('Absolute path copied', 'success')
    },
  },
  {
    id: 'file.copyRelativePath',
    title: 'Copy path relative to workspace',
    category: 'File',
    run: async () => {
      const relative = relativeToWorkspace(activeFilePath(), store().workspaceRoot)
      if (!relative) {
        store().toast('Open a workspace folder first', 'error')
        return
      }
      await window.api.clipboard.writeText(relative)
      store().toast('Relative path copied', 'success')
    },
  },
  {
    id: 'file.revealInFolder',
    title: 'Reveal active file in folder',
    category: 'File',
    run: async () => {
      const path = activeFilePath()
      if (!path) {
        store().toast('There is no active file', 'error')
        return
      }
      try {
        await window.api.fs.showInFolder(path)
      } catch (error) {
        store().toast(`Could not reveal the file: ${String(error)}`, 'error')
      }
    },
  },

  /* ------------------------------- Edit ------------------------------ */
  {
    id: 'edit.undo',
    title: 'Undo',
    category: 'Edit',
    shortcut: 'Ctrl+Z',
    run: () => {
      const editor = getEditor(store().activeTabId)
      editor?.undo()
    },
  },
  {
    id: 'edit.redo',
    title: 'Redo',
    category: 'Edit',
    shortcut: 'Ctrl+Y',
    run: () => {
      const editor = getEditor(store().activeTabId)
      editor?.redo()
    },
  },
  {
    id: 'edit.delete',
    title: 'Delete selection',
    category: 'Edit',
    run: () => {
      const editor = getEditor(store().activeTabId)
      editor?.replaceSelection('')
    },
  },
  {
    id: 'edit.selectAll',
    title: 'Select all',
    category: 'Edit',
    shortcut: 'Ctrl+A',
    run: () => {
      const view = activeView()
      if (view) {
        view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })
        view.focus()
        return
      }
      const editor = getEditor(store().activeTabId)
      if (!editor) return
      if (editor.selectAll) {
        editor.selectAll()
        return
      }
      // Rich text: fall back to the native selection of the editable area.
      document.execCommand('selectAll')
    },
  },
  {
    id: 'edit.toggleComment',
    title: 'Toggle comment',
    category: 'Edit',
    shortcut: 'Ctrl+/',
    run: () => {
      runStateCommand(toggleComment)
    },
  },
  {
    id: 'edit.insertLineBefore',
    title: 'Insert line above',
    category: 'Edit',
    shortcut: 'Ctrl+Shift+Enter',
    run: () => {
      insertLineNextTo('above')
    },
  },
  {
    id: 'edit.insertLineAfter',
    title: 'Insert line below',
    category: 'Edit',
    shortcut: 'Ctrl+Enter',
    run: () => {
      insertLineNextTo('below')
    },
  },
  {
    id: 'edit.addCursorAbove',
    title: 'Add cursor above',
    category: 'Edit',
    shortcut: 'Ctrl+Alt+ArrowUp',
    run: () => {
      runViewCommand(addCursorAbove)
    },
  },
  {
    id: 'edit.addCursorBelow',
    title: 'Add cursor below',
    category: 'Edit',
    shortcut: 'Ctrl+Alt+ArrowDown',
    run: () => {
      runViewCommand(addCursorBelow)
    },
  },
  {
    id: 'edit.fold',
    title: 'Fold code at cursor',
    category: 'Edit',
    shortcut: 'Ctrl+Shift+[',
    run: () => {
      runViewCommand(foldCode)
    },
  },
  {
    id: 'edit.unfold',
    title: 'Unfold code at cursor',
    category: 'Edit',
    shortcut: 'Ctrl+Shift+]',
    run: () => {
      runViewCommand(unfoldCode)
    },
  },
  {
    id: 'edit.foldAll',
    title: 'Fold all',
    category: 'Edit',
    shortcut: 'Ctrl+Alt+[',
    run: () => {
      runViewCommand(foldAll)
    },
  },
  {
    id: 'edit.unfoldAll',
    title: 'Unfold all',
    category: 'Edit',
    shortcut: 'Ctrl+Alt+]',
    run: () => {
      runViewCommand(unfoldAll)
    },
  },
  {
    id: 'edit.gotoLine',
    title: 'Go to line / column',
    category: 'Edit',
    shortcut: 'Ctrl+G',
    run: async () => {
      const answer = await useUiStore.getState().ask({
        title: 'Go to line',
        message: 'Line number (optionally line:column):',
        defaultValue: '',
      })
      if (answer === null || !answer) return
      const view = activeView()
      if (!view) return
      const match = answer.match(/^(\d+)(?::(\d+))?$/)
      if (!match) return
      const line = Number(match[1])
      const column = match[2] ? Number(match[2]) : 1
      if (line < 1 || line > view.state.doc.lines) return
      const docLine = view.state.doc.lineAt(line)
      const target = Math.min(Math.max(column - 1, 0), docLine.text.length)
      const offset = docLine.from + target
      view.dispatch({ selection: { anchor: offset, head: offset } })
      view.focus()
    },
  },
  {
    id: 'editor.goToDefinition',
    title: 'Go to definition',
    category: 'Editor',
    shortcut: 'F12',
    run: async () => {
      await goToDefinition()
    },
  },
  {
    id: 'editor.findReferences',
    title: 'Find references',
    category: 'Editor',
    shortcut: 'Shift+F12',
    run: async () => {
      await findReferences()
    },
  },
  {
    id: 'editor.renameSymbol',
    title: 'Rename symbol',
    category: 'Editor',
    shortcut: 'F2',
    run: async () => {
      await renameSymbol()
    },
  },
  {
    id: 'editor.signatureHelp',
    title: 'Show signature help',
    category: 'Editor',
    run: () => {
      void import('./signatureHelp').then(({ showSignatureHelp }) => showSignatureHelp())
    },
  },
  {
    id: 'editor.hoverDocs',
    title: 'Show hover documentation',
    category: 'Editor',
    run: () => {
      void import('./hoverDocs').then(({ showHoverDocs }) => showHoverDocs())
    },
  },
  {
    id: 'editor.codeAction',
    title: 'Apply code action (quick fix / refactor)',
    category: 'Editor',
    run: async () => {
      await applyCodeAction(0)
    },
  },
  {
    id: 'editor.workspaceSymbols',
    title: 'Search workspace symbols',
    category: 'Editor',
    shortcut: 'Ctrl+T',
    run: async () => {
      await searchWorkspaceSymbols()
    },
  },
  {
    id: 'file.exportHtml',
    title: 'Export to HTML',
    category: 'File',
    run: () => {
      void exportActiveAsHtml()
    },
  },
  {
    id: 'edit.duplicateLine',
    title: 'Duplicate line',
    category: 'Edit',
    // Ctrl+D belongs to CodeMirror's select-next-occurrence.
    shortcut: 'Ctrl+Shift+D',
    run: () => {
      const view = activeView()
      if (!view) return
      const range = view.state.selection.main
      const start = view.state.doc.lineAt(range.from)
      const end = view.state.doc.lineAt(range.to)
      const text = view.state.doc.sliceString(start.from, end.to)
      view.dispatch({ changes: { from: end.to, insert: `\n${text}` } })
    },
  },
  {
    id: 'edit.deleteLine',
    title: 'Delete line',
    category: 'Edit',
    shortcut: 'Ctrl+Shift+K',
    run: () => {
      const view = activeView()
      if (!view) return
      const range = view.state.selection.main
      const start = view.state.doc.lineAt(range.from)
      const end = view.state.doc.lineAt(range.to)
      const to = end.to < view.state.doc.length ? end.to + 1 : end.to
      view.dispatch({ changes: { from: start.from, to } })
    },
  },
  {
    id: 'edit.moveLineUp',
    title: 'Move line up',
    category: 'Edit',
    shortcut: 'Alt+ArrowUp',
    run: () => {
      const view = activeView()
      if (!view) return
      const range = view.state.selection.main
      const line = view.state.doc.lineAt(range.from)
      if (line.number === 1) return
      const above = view.state.doc.lineAt(line.from - 1)
      const text = view.state.doc.sliceString(line.from, line.to)
      view.dispatch({
        changes: { from: above.from, to: line.to, insert: `${text}\n${above.text}` },
        selection: { anchor: range.from + 1 },
      })
    },
  },
  {
    id: 'edit.moveLineDown',
    title: 'Move line down',
    category: 'Edit',
    shortcut: 'Alt+ArrowDown',
    run: () => {
      const view = activeView()
      if (!view) return
      const range = view.state.selection.main
      const line = view.state.doc.lineAt(range.from)
      if (line.number === view.state.doc.lines) return
      const below = view.state.doc.lineAt(line.to + 1)
      const text = view.state.doc.sliceString(line.from, line.to)
      view.dispatch({
        changes: { from: line.from, to: below.to, insert: `${below.text}\n${text}` },
        selection: { anchor: range.from + 1 },
      })
    },
  },
  {
    id: 'editor.toggleColumnSelection',
    title: 'Toggle column / block selection mode',
    category: 'Edit',
    shortcut: 'Alt+Shift+Insert',
    run: () => {
      const view = activeView()
      if (!view) return
      const ranges = view.state.selection.ranges
      // If there is already more than one cursor, convert them into a column
      // block spanning their shared span; otherwise split the current line(s).
      const main = ranges[0]
      let top = view.state.doc.lineAt(main.from)
      let bottom = view.state.doc.lineAt(main.to)
      if (main.from === main.to) {
        const row = view.state.doc.lineAt(main.from).number
        const last = view.state.doc.lines
        top = view.state.doc.lineAt(row)
        bottom = view.state.doc.lineAt(Math.min(row, last))
      }
      const fromLine = Math.min(top.number, bottom.number)
      const toLine = Math.max(top.number, bottom.number)
      const columnCount = view.state.selection.ranges.length || 1
      const selections: { from: number; to: number }[] = []
      for (let row = fromLine; row <= toLine; row += 1) {
        const line = view.state.doc.lineAt(row)
        for (let col = 0; col < columnCount; col += 1) {
          const pos = Math.min(line.from + col, line.to)
          selections.push({ from: pos, to: pos })
        }
      }
      view.dispatch({
        selection: EditorSelection.create(
          selections.map((r) => EditorSelection.range(r.from, r.to)),
          selections.length - 1,
        ),
      })
      view.focus()
    },
  },
  {
    id: 'edit.transposeChars',
    title: 'Transpose characters',
    category: 'Edit',
    run: () => {
      const view = activeView()
      if (!view) return
      const range = view.state.selection.main
      const lineText = view.state.doc.lineAt(range.from).text
      const column = Math.max(0, range.from - view.state.doc.lineAt(range.from).from)
      const result = transposeChars(lineText, column)
      view.dispatch({
        changes: {
          from: view.state.doc.lineAt(range.from).from,
          to: view.state.doc.lineAt(range.from).to,
          insert: result.text,
        },
        selection: { anchor: result.column, head: result.column },
      })
      view.focus()
    },
  },
  {
    id: 'edit.copyLine',
    title: 'Copy line',
    category: 'Edit',
    shortcut: 'Ctrl+Shift+C',
    run: () => {
      const view = activeView()
      if (!view) return
      const range = view.state.selection.main
      const start = view.state.doc.lineAt(range.from)
      const end = view.state.doc.lineAt(range.to)
      const text = view.state.doc.sliceString(start.from, end.to)
      void window.api.clipboard.writeText(text)
    },
  },
  {
    id: 'edit.insertText',
    title: 'Insert text',
    category: 'Edit',
    hidden: true,
    run: (payload?: unknown) => {
      const text = String(payload ?? '')
      if (!text) return
      getEditor(store().activeTabId)?.insertText(text)
    },
  },
  {
    id: 'edit.insertDateTime',
    title: 'Insert date/time',
    category: 'Edit',
    shortcut: 'Ctrl+Alt+D',
    run: () => {
      const now = new Date()
      const stamp = now.toLocaleString()
      const editor = getEditor(store().activeTabId)
      editor?.insertText(stamp)
    },
  },
  {
    id: 'edit.selectAllOccurrences',
    title: 'Select all occurrences',
    category: 'Edit',
    shortcut: 'Ctrl+Shift+L',
    run: () => {
      const view = activeView()
      if (!view) return
      const { state } = view
      const main = state.selection.main
      const text = state.sliceDoc(main.from, main.to)
      if (!text.length) return
      // Find every occurrence of the selected text and put a cursor on each.
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const re = new RegExp(escaped, 'g')
      const doc = state.doc.toString()
      const ranges: number[] = []
      let match: RegExpExecArray | null
      while ((match = re.exec(doc))) ranges.push(match.index)
      if (ranges.length <= 1) return
      const selection = EditorSelection.create(
        ranges.map((from) => EditorSelection.cursor(from, from + text.length)),
        0,
      )
      view.dispatch({ selection })
      view.focus()
    },
  },
  {
    id: 'edit.expandSelectionToWord',
    title: 'Expand selection to word',
    category: 'Edit',
    run: () => {
      const view = activeView()
      if (!view) return
      const { from, to } = view.state.selection.main
      const range = expandToWord(view.state.doc.toString(), from, to)
      if (!range) return
      view.dispatch({ selection: EditorSelection.range(range.from, range.to) })
      view.focus()
    },
  },
  {
    id: 'edit.expandSelectionToLine',
    title: 'Expand selection to line',
    category: 'Edit',
    run: () => {
      const view = activeView()
      if (!view) return
      const { from, to } = view.state.selection.main
      const range = expandToLine(view.state.doc.toString(), from, to)
      view.dispatch({ selection: EditorSelection.range(range.from, range.to) })
      view.focus()
    },
  },
  {
    id: 'edit.selectAllMatchesOfWord',
    title: 'Select all matches of current word',
    category: 'Edit',
    run: () => {
      const view = activeView()
      if (!view) return
      const text = view.state.doc.toString()
      const word = wordRangeAt(text, view.state.selection.main.head)
      if (!word) return
      const ranges = findAllMatches(text, text.slice(word.from, word.to))
      if (ranges.length <= 1) return
      view.dispatch({
        selection: EditorSelection.create(
          ranges.map((range) => EditorSelection.range(range.from, range.to)),
          0,
        ),
      })
      view.focus()
    },
  },

  /* ------------------------------ Search ----------------------------- */
  {
    id: 'search.find',
    title: 'Find…',
    category: 'Search',
    shortcut: 'Ctrl+F',
    run: () => {
      getEditor(store().activeTabId)?.focusSearch()
    },
  },
  {
    id: 'search.replace',
    title: 'Replace…',
    category: 'Search',
    shortcut: 'Ctrl+H',
    run: () => {
      getEditor(store().activeTabId)?.openSearchPanel(true)
    },
  },
  {
    id: 'search.findNext',
    title: 'Find next',
    category: 'Search',
    shortcut: 'F3',
    run: () => {
      getEditor(store().activeTabId)?.findNext()
    },
  },
  {
    id: 'search.findPrevious',
    title: 'Find previous',
    category: 'Search',
    shortcut: 'Shift+F3',
    run: () => {
      getEditor(store().activeTabId)?.findPrevious()
    },
  },
  {
    id: 'search.findInFiles',
    title: 'Find in files',
    category: 'Search',
    shortcut: 'Ctrl+Shift+F',
    run: () => {
      store().setSidePanel('search')
    },
  },
  {
    id: 'search.matchBracket',
    title: 'Go to matching bracket',
    category: 'Search',
    shortcut: 'Ctrl+B',
    run: () => {
      const view = activeView()
      if (!view) return
      cursorMatchingBracket(view)
    },
  },
  {
    id: 'search.markAll',
    title: 'Mark all occurrences',
    category: 'Search',
    run: async () => {
      const view = activeView()
      if (!view) return
      const selection = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)
      const term =
        selection || (await useUiStore.getState().ask({ title: 'Mark all occurrences', message: 'Search for' })) || ''
      if (!term) return
      view.dispatch({ effects: setHighlightAll.of(term) })
    },
  },

  /* ----------------------------- Bookmarks --------------------------- */
  {
    id: 'edit.toggleBookmark',
    title: 'Toggle bookmark',
    category: 'Edit',
    shortcut: 'Ctrl+F2',
    run: () => {
      const view = activeView()
      if (!view) return
      toggleBookmarkAt(view)
    },
  },
  {
    id: 'edit.nextBookmark',
    title: 'Next bookmark',
    category: 'Edit',
    shortcut: 'Alt+F2',
    run: () => {
      const view = activeView()
      if (!view) return
      jumpToBookmark(view, 1)
    },
  },
  {
    id: 'edit.prevBookmark',
    title: 'Previous bookmark',
    category: 'Edit',
    shortcut: 'Alt+Shift+F2',
    run: () => {
      const view = activeView()
      if (!view) return
      jumpToBookmark(view, -1)
    },
  },

  /* ------------------------------- View ------------------------------ */
  {
    id: 'view.toggleSidebar',
    title: 'Toggle sidebar',
    category: 'View',
    shortcut: 'Ctrl+Shift+E',
    run: () => {
      store().toggleSidebar()
    },
  },
  {
    id: 'view.toggleStatusBar',
    title: 'Toggle status bar',
    category: 'View',
    run: () => {
      const visible = !store().statusBarVisible
      store().setSettings({ showStatusBar: visible })
      void store().saveSettings()
      useAppStore.setState({ statusBarVisible: visible })
    },
  },
  {
    id: 'view.fullscreen',
    title: 'Toggle full screen',
    category: 'View',
    shortcut: 'F11',
    run: () => {
      if (document.fullscreenElement) void document.exitFullscreen()
      else void document.documentElement.requestFullscreen()
    },
  },
  {
    id: 'view.zoomIn',
    title: 'Zoom in',
    category: 'View',
    // "+" also works: the matcher normalises Shift+= to the same chord.
    shortcut: 'Ctrl+=',
    run: () => {
      window.api.win.zoom(0.1)
    },
  },
  {
    id: 'view.zoomOut',
    title: 'Zoom out',
    category: 'View',
    shortcut: 'Ctrl+-',
    run: () => {
      window.api.win.zoom(-0.1)
    },
  },
  {
    id: 'view.zoomReset',
    title: 'Reset zoom',
    category: 'View',
    shortcut: 'Ctrl+0',
    run: () => {
      void window.api.win.setZoom(1)
    },
  },
  {
    id: 'view.toggleOverwrite',
    title: 'Toggle overwrite mode',
    category: 'View',
    run: () => {
      const overwrite = store().settings.overwriteMode
      store().setSettings({ overwriteMode: !overwrite })
      store().toast(overwrite ? 'Insert mode on (new text inserts)' : 'Overwrite mode on (new text replaces)', 'info')
    },
  },
  {
    id: 'view.toggleScrollPastEnd',
    title: 'Toggle scroll past end of file',
    category: 'View',
    run: () => store().setSettings({ scrollPastEnd: !store().settings.scrollPastEnd }),
  },
  {
    id: 'view.toggleDirection',
    title: 'Toggle right-to-left text direction',
    category: 'View',
    run: () => {
      const direction = store().settings.direction
      const next = direction === 'ltr' ? 'rtl' : 'ltr'
      store().setSettings({ direction: next })
      store().toast(next === 'rtl' ? 'Right-to-left mode on' : 'Left-to-right mode on', 'info')
    },
  },
  {
    id: 'file.openFolder',
    title: 'Open folder as workspace',
    category: 'File',
    run: async () => {
      const result = await window.api.fs.openDialog({ title: 'Open a folder as the workspace', directory: true })
      const folder = result.filePaths[0]
      if (folder) {
        const roots = useAppStore.getState().workspaceRoots.filter((r) => r !== folder)
        useAppStore.getState().setWorkspaceRoots([...roots, folder])
        useAppStore.getState().toast(`Opened ${folder.split(/[\\/]/).pop()} as a workspace`, 'success')
      }
    },
  },
  {
    id: 'file.closeFolder',
    title: 'Close workspace folder',
    category: 'File',
    run: () => {
      const roots = useAppStore.getState().workspaceRoots
      const root = useAppStore.getState().workspaceRoot
      if (roots.length > 1 && root) useAppStore.getState().setWorkspaceRoots(roots.filter((r) => r !== root))
    },
  },
  {
    id: 'workspace.reopenLast',
    title: 'Reopen last workspace',
    category: 'File',
    run: () => {
      const folder = lastWorkspace(store().settings)
      if (!folder) {
        store().toast('There is no recent workspace', 'error')
        return
      }
      store().setWorkspaceRoot(folder)
      store().toast(`Opened ${folder.split(/[\\/]/).pop()} as a workspace`, 'success')
    },
  },
  {
    id: 'view.toggleGitGutter',
    title: 'Toggle git diff markers in the gutter',
    category: 'View',
    run: () => {
      store().setSettings({ gitGutter: !store().settings.gitGutter })
      store().toast(store().settings.gitGutter ? 'Git gutter on' : 'Git gutter off', 'info')
    },
  },
  {
    id: 'tools.gitShowStatus',
    title: 'Show git status of the current file',
    category: 'Tools',
    run: () => void showGitStatus(),
  },
  {
    id: 'tools.gitShowDiff',
    title: 'Show git diff of the current file',
    category: 'Tools',
    run: () => void showGitDiff(),
  },
  {
    id: 'tools.gitStage',
    title: 'Stage the current file',
    category: 'Tools',
    run: () => void stageGitFile(),
  },
  {
    id: 'tools.gitCommit',
    title: 'Commit changes (with message)',
    category: 'Tools',
    run: () => void commitGitChanges(),
  },
  {
    id: 'view.toggleWordWrap',
    title: 'Toggle word wrap',
    category: 'View',
    run: () => {
      toggleSetting('lineWrapping')
    },
  },
  {
    id: 'view.toggleLineNumbers',
    title: 'Toggle line numbers',
    category: 'View',
    run: () => {
      toggleSetting('showLineNumbers')
    },
  },
  {
    id: 'view.toggleMinimap',
    title: 'Toggle minimap',
    category: 'View',
    run: () => {
      toggleSetting('showMinimap')
    },
  },
  {
    id: 'view.toggleIndentGuides',
    title: 'Toggle indent guides',
    category: 'View',
    run: () => {
      toggleSetting('showIndentGuides')
    },
  },
  {
    id: 'view.toggleInvisibles',
    title: 'Toggle invisibles',
    category: 'View',
    run: () => {
      toggleSetting('showInvisibles')
    },
  },
  {
    id: 'view.toggleTheme',
    title: 'Toggle dark / light theme',
    category: 'View',
    run: () => {
      const current = store().settings
      const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
      const isDark = current.theme === 'dark' || (current.theme === 'system' && prefersDark)
      const next = isDark ? 'light' : 'dark'
      store().setSettings({ theme: next })
      void store().saveSettings()
    },
  },
  {
    id: 'view.togglePowerSave',
    title: 'Toggle power save mode',
    category: 'View',
    run: () => {
      const next = !store().settings.powerSave
      store().setSettings({ powerSave: next })
      void store().saveSettings()
      store().toast(next ? 'Power save mode on' : 'Power save mode off')
    },
  },
  {
    id: 'view.distractionFree',
    title: 'Distraction free mode',
    category: 'View',
    // Ctrl+Shift+F belongs to the search in files.
    shortcut: 'Ctrl+Alt+F',
    run: () => {
      const next = !store().distractionFree
      store().setDistractionFree(next)
      // The mode hides the menu and the window controls: say how to get out.
      if (next) store().toast('Focus mode: press Escape to leave', 'info')
    },
  },
  {
    id: 'view.settings',
    title: 'Settings',
    category: 'View',
    shortcut: 'Ctrl+,',
    run: () => store().setDialog('settings', true),
  },
  {
    id: 'view.toggleSplit',
    title: 'Toggle split view',
    category: 'View',
    shortcut: 'Ctrl+Alt+S',
    run: () => {
      store().setSplitView(!store().splitView)
    },
  },
  {
    id: 'view.commandPalette',
    title: 'Command palette…',
    category: 'View',
    shortcut: 'Ctrl+Shift+P',
    run: () => {
      store().setPaletteMode('commands')
    },
  },
  {
    id: 'view.quickSwitcher',
    title: 'Quick switcher (files & notes)',
    category: 'View',
    shortcut: 'Ctrl+Shift+O',
    run: () => {
      store().setPaletteMode('files')
    },
  },

  /* ------------------------------ Format ----------------------------- */
  {
    id: 'format.setLanguage',
    title: 'Set language',
    category: 'Format',
    hidden: true,
    run: (payload?: unknown) => {
      const id = String(payload ?? '')
      const tab = activeTab()
      if (!tab || !id) return
      store().updateTab(tab.id, { language: id })
      store().toast(`Language: ${languageLabel(id)}`)
    },
  },
  {
    id: 'format.setEncoding',
    title: 'Set encoding',
    category: 'Format',
    hidden: true,
    run: (payload?: unknown) => {
      const id = String(payload ?? '')
      const tab = activeTab()
      if (!tab || !id) return
      store().updateTab(tab.id, { encoding: id })
      store().toast(`Encoding: ${id}`)
    },
  },
  {
    id: 'format.reopenWithEncoding',
    title: 'Reopen with encoding…',
    category: 'Format',
    run: async (payload?: unknown) => {
      const id = String(payload ?? '')
      const tab = activeTab()
      if (!tab || !id) return
      await store().reopenTab(tab.id, id)
    },
  },
  {
    id: 'format.convertTo',
    title: 'Convert file encoding to…',
    category: 'Format',
    hidden: true,
    run: async (payload?: unknown) => {
      const id = String(payload ?? '')
      const tab = activeTab()
      if (!tab?.path || !id) return
      // Convert the buffer, not the file on disk: unsaved edits must survive.
      const content = getEditor(tab.id)?.getContent() ?? tab.content
      await window.api.fs.writeFile(tab.path, content, id, tab.eol)
      store().updateTab(tab.id, { encoding: id })
      store().toast(`Converted to ${id}`, 'success')
    },
  },
  {
    id: 'format.eol',
    title: 'Convert line endings to…',
    category: 'Format',
    hidden: true,
    run: (payload?: unknown) => {
      const choice = String(payload ?? 'lf').toLowerCase()
      const eol = choice === 'crlf' ? '\r\n' : choice === 'cr' ? '\r' : '\n'
      const tab = activeTab()
      if (!tab) return
      store().updateTab(tab.id, { eol })
      store().toast(`Line endings: ${eol === '\n' ? 'LF' : eol === '\r\n' ? 'CRLF' : 'CR'}`)
    },
  },
  {
    id: 'format.sortAsc',
    title: 'Sort lines ascending',
    category: 'Format',
    run: () => applyTransform((text) => sortLines(text, false)),
  },
  {
    id: 'format.sortDesc',
    title: 'Sort lines descending',
    category: 'Format',
    run: () => applyTransform((text) => sortLines(text, true)),
  },
  {
    id: 'format.removeDuplicates',
    title: 'Remove duplicate lines',
    category: 'Format',
    run: () => applyTransform(removeDuplicateLines),
  },
  {
    id: 'format.trimTrailing',
    title: 'Trim trailing whitespace',
    category: 'Format',
    run: () => applyTransform(trimTrailingWhitespace),
  },
  {
    id: 'format.joinLines',
    title: 'Join lines',
    category: 'Format',
    run: () => applyTransform(joinLines),
  },
  {
    id: 'format.upperCase',
    title: 'UPPERCASE selection',
    category: 'Format',
    run: () => applyTransform((text) => changeCase(text, 'upper')),
  },
  {
    id: 'format.lowerCase',
    title: 'lowercase selection',
    category: 'Format',
    run: () => applyTransform((text) => changeCase(text, 'lower')),
  },
  {
    id: 'format.titleCase',
    title: 'Title Case selection',
    category: 'Format',
    run: () => applyTransform((text) => changeCase(text, 'title')),
  },
  /* --------- programming cases (camel, snake, kebab, …) --------- */
  {
    id: 'format.camelCase',
    title: 'Convert to camelCase',
    category: 'Format',
    run: () => applyTransform((text) => convertCase(text, 'camel')),
  },
  {
    id: 'format.pascalCase',
    title: 'Convert to PascalCase',
    category: 'Format',
    run: () => applyTransform((text) => convertCase(text, 'pascal')),
  },
  {
    id: 'format.snakeCase',
    title: 'Convert to snake_case',
    category: 'Format',
    run: () => applyTransform((text) => convertCase(text, 'snake')),
  },
  {
    id: 'format.kebabCase',
    title: 'Convert to kebab-case',
    category: 'Format',
    run: () => applyTransform((text) => convertCase(text, 'kebab')),
  },
  {
    id: 'format.constantCase',
    title: 'Convert to CONSTANT_CASE',
    category: 'Format',
    run: () => applyTransform((text) => convertCase(text, 'constant')),
  },
  /* ------------------- encode / decode helpers -------------------- */
  /* ---------------------- format documents ------------------------ */
  {
    id: 'format.format',
    title: 'Format document',
    category: 'Format',
    shortcut: 'Shift+Alt+F',
    run: async () => {
      await formatDocument()
    },
  },
  {
    id: 'format.jsonPretty',
    title: 'Format JSON',
    category: 'Format',
    run: () =>
      applyTransform((text) => {
        try {
          return formatJson(text)
        } catch (error) {
          store().toast(`Not valid JSON: ${String(error)}`, 'error')
          return text
        }
      }),
  },
  {
    id: 'format.jsonMinify',
    title: 'Minify JSON',
    category: 'Format',
    run: () =>
      applyTransform((text) => {
        try {
          return minifyJson(text)
        } catch (error) {
          store().toast(`Not valid JSON: ${String(error)}`, 'error')
          return text
        }
      }),
  },
  /* ------------------------ generators ---------------------------- */
  {
    id: 'edit.insertUuid',
    title: 'Insert UUID',
    category: 'Edit',
    run: () => getEditor(store().activeTabId)?.insertText(makeUuid()),
  },
  {
    id: 'edit.insertTimestamp',
    title: 'Insert Unix timestamp',
    category: 'Edit',
    run: () => getEditor(store().activeTabId)?.insertText(String(Math.floor(Date.now() / 1000))),
  },
  {
    id: 'edit.insertIsoDate',
    title: 'Insert ISO date and time',
    category: 'Edit',
    run: () => getEditor(store().activeTabId)?.insertText(new Date().toISOString()),
  },
  {
    id: 'edit.insertRandomString',
    title: 'Insert random string',
    category: 'Edit',
    run: () => {
      const bytes = new Uint8Array(8)
      crypto.getRandomValues(bytes)
      const value = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
      getEditor(store().activeTabId)?.insertText(value)
    },
  },

  /* ------------------------------ Tools ------------------------------ */
  {
    id: 'tools.compare',
    title: 'Compare with another file…',
    category: 'Tools',
    run: async () => {
      const tab = activeTab()
      if (!tab) return
      const result = await window.api.fs.openDialog({ title: 'Compare with…', filters: FILE_FILTERS })
      if (result.canceled || !result.filePath) return
      const left = tab.path ? (await window.api.fs.readFile(tab.path)).content : tab.content
      const right = (await window.api.fs.readFile(result.filePath)).content
      store().setCompareData({
        left,
        right,
        leftName: tab.name,
        rightName: result.filePath.split(/[\\/]/).pop() ?? result.filePath,
      })
      store().setDialog('compare', true)
    },
  },
  {
    id: 'tools.stopRun',
    title: 'Stop the running process',
    category: 'Tools',
    shortcut: 'Shift+F5',
    run: () => {
      // Use the run store so the panel leaves the "running" state as well.
      void stopRun()
    },
  },
  {
    id: 'tools.openTerminal',
    title: 'Open terminal here',
    category: 'Tools',
    run: () => {
      const s = store()
      const cwd = parentFolder(activeTab()?.path ?? undefined) ?? s.workspaceRoot ?? projectFolder() ?? undefined
      void window.api.shell.openTerminal(cwd)
    },
  },
  {
    id: 'view.toggleTerminal',
    title: 'Show the integrated terminal',
    category: 'View',
    shortcut: 'Ctrl+`',
    // Opening the panel is enough: TerminalView owns the first shell and
    // starts it once, with the live workspace directory as its cwd.
    run: () => store().setBottomTab('terminal'),
  },
  {
    id: 'terminal.clear',
    title: 'Clear the terminal',
    category: 'Tools',
    run: async () => {
      const id = useTerminalStore.getState().activeId
      if (id) useTerminalStore.getState().clear(id)
    },
  },
  {
    id: 'terminal.new',
    title: 'New terminal tab',
    category: 'Tools',
    shortcut: 'Ctrl+Shift+`',
    run: async () => {
      const state = store()
      state.setBottomTab('terminal')
      state.setBottomPanelVisible(true)
      const current = useTerminalStore.getState().getActive()
      await (current ? useTerminalStore.getState().create(current.cwd) : useTerminalStore.getState().start())
    },
  },
  {
    id: 'terminal.restart',
    title: 'Restart the shell',
    category: 'Tools',
    run: async () => {
      const state = store()
      state.setBottomTab('terminal')
      state.setBottomPanelVisible(true)
      await useTerminalStore.getState().restart()
    },
  },
  {
    id: 'tools.run',
    title: 'Run current file',
    category: 'Tools',
    shortcut: 'F5',
    run: async () => {
      // Saves a dirty or untitled buffer first, then starts the interpreter.
      await runActiveFile()
    },
  },

  /* ------------------------------- Help ------------------------------ */
  {
    id: 'help.about',
    title: 'About FlintQode',
    category: 'Help',
    run: () => {
      store().setDialog('about', true)
    },
  },
  {
    id: 'help.welcome',
    title: 'Welcome & keyboard shortcuts',
    category: 'Help',
    run: () => {
      store().setDialog('welcome', true)
    },
  },
]

/** Register every built-in command. */
export function registerBuiltinCommands(): void {
  registerCommands(builtinCommands)
}
