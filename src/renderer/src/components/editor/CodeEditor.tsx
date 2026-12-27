import type { JSX } from '@solidjs/web'
import { createEffect, createSignal } from 'solid-js'
import { EditorState, EditorSelection, Compartment, Prec, type Extension } from '@codemirror/state'
import {
  EditorView,
  keymap,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
  rectangularSelection,
  crosshairCursor,
  highlightSpecialChars,
  dropCursor,
  scrollPastEnd,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from '@codemirror/commands'
import {
  searchKeymap,
  highlightSelectionMatches,
  search,
  openSearchPanel,
  findNext,
  findPrevious,
  setSearchQuery,
  SearchQuery,
} from '@codemirror/search'
import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionStatus,
} from '@codemirror/autocomplete'
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from '@codemirror/language'
import { lintKeymap } from '@codemirror/lint'
import { syntaxHighlighting } from '@codemirror/language'
import { editorTheme, syntaxStyle } from '../../core/themeResolver'
import type { Settings, Tab } from '@shared/types'
import { useAppStore } from '../../store/app'
import { useStatusStore } from '../../store/status'
import { registerEditor, setActiveEditor, countStats, statsAfterChange, type EditorHandle } from '../../core/editors'
import { languageExtension } from '../../core/languages'
import { completionSources } from '../../core/autocomplete'
import { registerView, setActiveView, joinGroup, getGroupViews, peersOf } from '../../core/views'
import { highlightAllExtension } from '../../core/highlightAll'
import { bookmarkExtension } from '../../core/bookmarks'
import { indentGuidesExtension } from '../../core/indentGuides'
import { diffAgainstHead, gitGutterExtension } from '../../core/gitGutter'
import { applyExternalContent } from './editorSync'
import { useSettings } from '../../state/solid'
import { dispatchSplitChanges, needsEditorFlush, type DocChange, type EditorFlushState } from '../../state/compat'
import { ArrowRepeatLatch } from '../../core/keyRepeat'

export interface CodeEditorProps {
  tab: Tab
  /** Called when the editor is ready with a handle for external commands. */
  onReady?: (handle: EditorHandle) => void
  /** Called with the full document text whenever it changes. */
  onContentChange?: (content: string) => void
  /** Called with the underlying CodeMirror view (for the minimap). */
  onViewReady?: (view: EditorView | null) => void
  /** Called when the document or viewport changes; used to replace minimap polling. */
  onEditorActivity?: () => void
  /** The markdown preview is mounted; send it the source only while visible. */
  previewVisible?: boolean
}

function buildTheme(settings: {
  fontFamily: string
  fontSize: number
  fontWeight: number
  fontStyle: 'normal' | 'italic'
  lineHeight: number
  letterSpacing: number
  fontLigatures: boolean
  editorForeground: string
  editorBackgroundColor: string
  editorCaretColor: string
  editorSelectionColor: string
  tabSize: number
  syntaxTheme: string
  syntaxColors: Settings['syntaxColors']
  editorBackground: 'app' | 'theme'
  theme: string
}): Extension {
  const theme = editorTheme(settings)
  const c = theme.editor
  const dark = theme.dark
  // With "app" the editor surface uses the very same colours as the rest of
  // the window, so the code area blends into the chrome. The token colours
  // always come from the syntax theme.
  const app = settings.editorBackground === 'app'
  const background = app ? 'var(--bg-editor)' : c.background
  const foreground = app ? 'var(--fg)' : c.foreground
  const gutterBackground = app ? 'var(--bg-editor)' : c.gutterBackground
  const gutterForeground = app ? 'var(--fg-muted)' : c.gutterForeground
  const activeGutterForeground = app ? 'var(--fg)' : c.activeGutterForeground
  const activeLine = app ? 'var(--bg-hover)' : c.activeLine
  const selection = app ? 'var(--sel)' : c.selection
  const caret = app ? 'var(--fg-bright)' : c.caret
  const matchingBracket = app ? 'var(--accent-soft)' : c.matchingBracket
  const searchMatch = app ? 'var(--accent-soft)' : c.searchMatch
  const indentGuide = app ? 'var(--border)' : c.indentGuide
  const lineNumber = app ? 'var(--fg-muted)' : c.lineNumber
  // Every user colour is validated: an invalid value can never break the
  // stylesheet, it simply falls back to the theme colour.
  const custom = (value: string, fallback: string): string => (/^#[0-9a-f]{3,8}$/i.test(value ?? '') ? value : fallback)
  const textColor = custom(settings.editorForeground, foreground)
  const surface = custom(settings.editorBackgroundColor, background)
  const caretColor = custom(settings.editorCaretColor, caret)
  const selectionColor = custom(settings.editorSelectionColor, selection)
  const weight = Math.max(100, Math.min(900, Number(settings.fontWeight) || 400))
  const lineHeight = Math.max(1, Math.min(2.6, Number(settings.lineHeight) || 1.55))
  const spacing = Math.max(-2, Math.min(6, Number(settings.letterSpacing) || 0))
  return EditorView.theme(
    {
      '&': {
        color: textColor,
        backgroundColor: surface,
        fontSize: `${settings.fontSize}px`,
        height: '100%',
        fontFamily: settings.fontFamily,
        fontWeight: String(weight),
        fontStyle: settings.fontStyle === 'italic' ? 'italic' : 'normal',
        fontVariantLigatures: settings.fontLigatures ? 'common-ligatures contextual' : 'none',
        letterSpacing: `${spacing}px`,
        '--cm-tab-size': String(settings.tabSize ?? 4),
      },
      '.cm-scroller': {
        fontFamily: settings.fontFamily,
        fontWeight: String(weight),
        fontStyle: settings.fontStyle === 'italic' ? 'italic' : 'normal',
        fontVariantLigatures: settings.fontLigatures ? 'common-ligatures contextual' : 'none',
        lineHeight: String(lineHeight),
        overflow: 'auto',
      },
      '.cm-content': { padding: '8px 0 40vh' },
      '.cm-gutters': {
        backgroundColor: surface,
        color: gutterForeground,
        border: 'none',
        minWidth: '44px',
      },
      '.cm-activeLine': { backgroundColor: activeLine },
      '.cm-activeLineGutter': {
        backgroundColor: activeLine,
        color: activeGutterForeground,
      },
      '.cm-lineNumbers .cm-gutterElement': { color: lineNumber },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: caretColor },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: selectionColor,
      },
      '.cm-selectionMatch': { backgroundColor: searchMatch },
      '.cm-searchMatch': { backgroundColor: searchMatch },
      '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: matchingBracket },
      '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
        backgroundColor: matchingBracket,
        outline: `1px solid ${foreground}`,
      },
      '.cm-panels': {
        backgroundColor: gutterBackground,
        color: foreground,
        borderTop: `1px solid ${gutterForeground}`,
      },
      '.cm-panels input, .cm-panels button': {
        backgroundColor: background,
        color: foreground,
        border: `1px solid ${gutterForeground}`,
        borderRadius: '4px',
        padding: '2px 6px',
      },
      '.cm-tooltip': {
        backgroundColor: background,
        border: `1px solid ${gutterForeground}`,
        color: foreground,
      },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: selection,
        color: foreground,
      },
      '.cm-foldPlaceholder': {
        backgroundColor: gutterBackground,
        border: 'none',
        color: foreground,
        borderRadius: '4px',
        padding: '0 6px',
      },
      '.cm-indent-guides': { borderLeft: `1px solid ${indentGuide}` },
      '.cm-selectionLayer .cm-selectionBackground': { opacity: 0.25 },
      '.cm-bookmark-line': {
        background: 'rgba(249, 226, 175, 0.14)',
        boxShadow: 'inset 3px 0 0 var(--warning)',
      },
    },
    { dark },
  )
}

/**
 * Unified diff between HEAD and the live editor buffer. Reading the committed
 * text through the native bridge keeps markers accurate for unsaved edits;
 * diffing the file on disk only showed changes since the last save.
 */
async function liveGitDiff(path: string | null | undefined, view: EditorView | null): Promise<string> {
  if (!path || !view) return ''
  const api = window.api?.git
  if (!api?.headContent) {
    // Browser preview / old shell: fall back to the file diff.
    const diff = await api?.diff?.(path)
    return diff ?? ''
  }
  const head = (await api.headContent(path)) ?? null
  return diffAgainstHead(path, head, view.state.doc.toString())
}

/* The compartments are shared by every editor instance. That way two views of
 * the same document (split view) can share one state without fighting over
 * their configuration.
 */
const wrapCompartment = new Compartment()
const langCompartment = new Compartment()
const themeCompartment = new Compartment()
const editCompartment = new Compartment()
const readOnlyCompartment = new Compartment()
const gutterCompartment = new Compartment()
const guideCompartment = new Compartment()
const gitGutterCompartment = new Compartment()
const invisiblesCompartment = new Compartment()
const behaviourCompartment = new Compartment()
const overwriteCompartment = new Compartment()
const scrollPastEndCompartment = new Compartment()
const syntaxCompartment = new Compartment()
const highlightCompartment = new Compartment()

/** Guards the split-view state synchronisation against infinite recursion. */
let forwarding = false

/** Keymap for overwrite mode: printable characters replace the character at
 *  the cursor instead of being inserted before it. */
function overwriteKeymap(settings: { overwriteMode: boolean }): Extension {
  if (!settings.overwriteMode) return []
  return EditorView.domEventHandlers({
    keydown: (event: KeyboardEvent, view: EditorView): boolean => {
      const { key } = event
      if (!key || key.length !== 1) return false
      const code = key.charCodeAt(0)
      // Printable range; skip control and modifier keys.
      if (code < 32 || code === 127) return false
      if (event.ctrlKey || event.metaKey || event.altKey) return false
      const { state, dispatch } = view
      const main = state.selection.main
      if (!main.empty) return false
      const pos = main.head
      const line = state.doc.lineAt(pos)
      // Nothing to overwrite at the end of the line: fall back to insert.
      if (pos >= line.to) return false
      dispatch({
        changes: { from: pos, to: pos + 1, insert: key },
        selection: EditorSelection.cursor(pos + key.length, pos + key.length),
      })
      return true
    },
  })
}

export function CodeEditor(props: CodeEditorProps): JSX.Element {
  let host!: HTMLDivElement
  let viewRef: EditorView | null = null
  let syncTimer: number | null = null
  let disposeEditor: (() => void) | null = null
  let currentTabId = ''
  // Keep editor creation off the app store's version signal: the teardown
  // flushes the document back into that store, so tracking it directly made
  // the create/dispose effect feed itself. The id signal only changes when
  // the tab really changes.
  const [editorTabId, setEditorTabId] = createSignal<string | null>(null)
  const settings = useSettings()
  const setTabDirty = useAppStore.getState().setTabDirty
  const statusSet = useStatusStore.getState().set

  /** Create the CodeMirror view from a plain tab snapshot. */
  function createEditor(tab: Tab): () => void {
    let disposed = false
    const arrowLatch = new ArrowRepeatLatch()
    const onVisibilityChange = (): void => {
      if (document.hidden) arrowLatch.releaseAll()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    // Split sync group is per-tab. We always join; peers are only present when
    // another pane is mounted for the same tab.
    const syncGroup = `split-${tab.id}`
    // A split pane opens on the buffer the other pane is editing, not on the
    // debounced copy in the store: the second pane used to show an older
    // revision and then sync its stale text back over the live edits.
    const peer = getGroupViews(syncGroup)[0]
    const initialContent = peer ? peer.state.doc.toString() : (tab.content ?? '')
    // Status counters are seeded once and then updated from the local change.
    // The common keystroke path never scans the whole document again.
    let stats = countStats(initialContent)
    let lastFlushed: EditorFlushState = { text: initialContent, cursor: 0 }
    const stateNow = useAppStore.getState()
    const settingsNow = stateNow.settings

    const state = EditorState.create({
      doc: initialContent,
      extensions: [
        gutterCompartment.of(settingsNow.showLineNumbers ? lineNumbers() : []),
        highlightCompartment.of(
          settingsNow.highlightActiveLine ? [highlightActiveLine(), highlightActiveLineGutter()] : [],
        ),
        invisiblesCompartment.of(settingsNow.showInvisibles ? highlightSpecialChars() : []),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        behaviourCompartment.of([
          settingsNow.autoIndent ? indentOnInput() : [],
          settingsNow.matchBrackets ? bracketMatching() : [],
          settingsNow.autoCloseBrackets ? closeBrackets() : [],
        ]),
        indentUnit.of(settingsNow.insertSpaces ? ' '.repeat(settingsNow.tabSize) : '\t'),
        autocompletion(),
        rectangularSelection(),
        crosshairCursor(),
        highlightSelectionMatches(),
        search({ top: true }),
        foldGutter({
          markerDOM: (open) => {
            const span = document.createElement('span')
            span.textContent = open ? '▾' : '▸'
            span.style.cursor = 'pointer'
            span.style.opacity = '0.7'
            span.style.padding = '0 4px'
            return span
          },
        }),
        keymap.of([
          // Tab accepts the highlighted suggestion, as in every other editor.
          // Returning false leaves Tab to `indentWithTab` when no list is open.
          {
            key: 'Tab',
            run: (view) => (completionStatus(view.state) === 'active' ? acceptCompletion(view) : false),
          },
          // The completion and snippet keymaps are installed by
          // `autocompletion()` itself at highest precedence. Listing them here
          // again duplicated every binding. `defaultKeymap` already includes
          // `standardKeymap`.
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...lintKeymap,
          indentWithTab,
        ]),
        wrapCompartment.of(settingsNow.lineWrapping ? EditorView.lineWrapping : []),
        langCompartment.of(tab.largeFile ? [] : languageExtension(tab.language)),
        // Buffer-word completion: Ctrl+Space (and typing) complete words that
        // already appear in the current file. Added on top of the snippets of
        // the languages that ship them via the languageData facet.
        EditorState.languageData.of((_state, _pos, _side) => {
          // Each language-data result carries one source; the facet collects
          // the sources from every provider into the `autocomplete` list.
          return completionSources(tab.language).map((source) => ({ autocomplete: source }))
        }),
        themeCompartment.of(buildTheme(settingsNow)),
        editCompartment.of([EditorState.tabSize.of(settingsNow.tabSize), EditorState.readOnly.of(tab.readonly)]),
        overwriteCompartment.of(settingsNow.overwriteMode ? overwriteKeymap(settingsNow) : []),
        scrollPastEndCompartment.of(settingsNow.scrollPastEnd ? scrollPastEnd() : []),
        syntaxCompartment.of(syntaxHighlighting(syntaxStyle(editorTheme(settingsNow).id, settingsNow.syntaxColors))),
        highlightAllExtension(),
        bookmarkExtension(),
        guideCompartment.of(
          indentGuidesExtension({ tabSize: settingsNow.tabSize, enabled: settingsNow.showIndentGuides }),
        ),
        gitGutterCompartment.of(
          settingsNow.gitGutter && tab.path && !tab.largeFile
            ? gitGutterExtension(() => liveGitDiff(props.tab.path, viewRef))
            : [],
        ),
        EditorView.updateListener.of((update) => {
          // The same change list drives the incremental stats and the split
          // sync. A selection-only transaction leaves it empty.
          const changes: DocChange[] = []
          if (update.docChanged) {
            update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
              changes.push({ from: fromA, to: toA, insert: inserted.toString() })
            })
            // Typing produces one small change. Undo, replace-all and pastes
            // can produce several; those rare cases take the full scan.
            if (changes.length === 1 && changes[0].insert.length < 4096) {
              stats = statsAfterChange(stats, update.startState.doc, changes[0])
            } else {
              stats = countStats(update.state.doc.toString())
            }
          }
          if (update.docChanged) {
            setTabDirty(tab.id, true)
            // The markdown preview is the only consumer of onContentChange.
            // Copying the whole document for every code keystroke - and for a
            // hidden preview - is pure overhead.
            if (tab.mode === 'markdown' && !tab.largeFile && props.previewVisible !== false) {
              props.onContentChange?.(update.state.doc.toString())
            }
            // Keep the store in sync (tab switches, session restore) without
            // re-rendering on every keystroke. Read the document inside the
            // timer: a burst of typing then copies the text once, not once per
            // character. Large files are skipped entirely.
            if (tab.largeFile) return
            if (update.state.doc.length > 2_000_000) return
            if (syncTimer !== null) window.clearTimeout(syncTimer)
            syncTimer = window.setTimeout(() => {
              syncTimer = null
              if (disposed) return
              const latest = view.state.doc.toString()
              if (latest.length > 2_000_000) return
              useAppStore.getState().updateTab(tab.id, { content: latest })
              lastFlushed.text = latest
            }, 400)
          }
          // Split view: peers share the buffer, but never the EditorState.
          // Send only the document edits; a cursor move needs no peer work.
          if (syncGroup && changes.length > 0 && !forwarding) {
            forwarding = true
            try {
              dispatchSplitChanges(changes, peersOf(syncGroup, update.view))
            } catch {
              /* a pane that was closed in the meantime */
            } finally {
              forwarding = false
            }
          }
          if (update.selectionSet || update.docChanged) {
            const pos = update.state.selection.main
            const line = update.state.doc.lineAt(pos.head)
            const col = pos.head - line.from + 1
            const lineNo = update.state.doc.lineAt(pos.head).number
            const { words, chars } = stats
            statusSet({
              line: lineNo,
              col,
              selChars: Math.abs(pos.to - pos.from),
              selLines: update.state.doc.lineAt(pos.to).number - line.number,
              totalLines: update.state.doc.lines,
              totalChars: chars,
              words,
              dirty: true,
            })
          }
          if (update.docChanged || update.viewportChanged) props.onEditorActivity?.()
        }),
        Prec.highest(
          EditorView.domEventHandlers({
            keydown: (event) => {
              if (!arrowLatch.shouldIgnore(event.key, event.repeat, event.timeStamp)) return false
              event.preventDefault()
              event.stopPropagation()
              return true
            },
            keyup: (event) => {
              arrowLatch.noteKeyUp(event.key)
              return false
            },
            blur: () => {
              arrowLatch.releaseAll()
              return false
            },
          }),
        ),
        EditorView.domEventHandlers({
          focus: () => {
            setActiveEditor(handle)
            setActiveView(tab.id, view)
            return false
          },
          dragover: (event, view) => {
            event.preventDefault()
            view.dom.classList.add('cm-dragging')
            return false
          },
          drop: (_event, view) => {
            view.dom.classList.remove('cm-dragging')
            return false
          },
          dragleave: (_event, view) => {
            view.dom.classList.remove('cm-dragging')
            return false
          },
        }),
      ],
    })

    const view = new EditorView({ state, parent: host })
    viewRef = view
    const prose = tab.language === 'markdown' || tab.language === 'text'
    view.contentDOM.spellcheck = settingsNow.spellcheck && prose
    if (typeof tab.cursor === 'number' && tab.cursor > 0) {
      const pos = Math.min(tab.cursor, view.state.doc.length)
      view.dispatch({ selection: { anchor: pos } })
      lastFlushed.cursor = pos
    }
    {
      const { words, chars } = stats
      statusSet({
        line: 1,
        col: 1,
        selChars: 0,
        selLines: 0,
        totalLines: view.state.doc.lines,
        totalChars: chars,
        words,
      })
    }
    if (!disposed) {
      const current = useAppStore.getState().tabs.find((t) => t.id === tab.id)
      if (current && !current.dirty) setTabDirty(tab.id, false)
    }

    const handle: EditorHandle = {
      id: tab.id,
      mode: tab.mode === 'markdown' ? 'markdown' : 'code',
      focus: () => view.focus(),
      getSelection: () => {
        const range = view.state.selection.main
        return {
          from: range.from,
          to: range.to,
          text: view.state.sliceDoc(range.from, range.to),
        }
      },
      replaceSelection: (text: string) => {
        const range = view.state.selection.main
        view.dispatch({ changes: { from: range.from, to: range.to, insert: text } })
      },
      insertText: (text: string) => view.dispatch({ changes: { from: view.state.selection.main.from, insert: text } }),
      getContent: () => view.state.doc.toString(),
      setContent: (text: string) => {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
      },
      undo: () => {
        undo(view)
      },
      redo: () => {
        redo(view)
      },
      selectAll: () => {
        view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })
        view.focus()
      },
      goToLine: (line: number) => {
        const doc = view.state.doc
        const n = Math.max(1, Math.min(line, doc.lines))
        const pos = doc.line(n).from
        // The line is put into the middle of the window: a jump that leaves the
        // line at the edge of the screen looks like a jump that did nothing.
        view.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: 'center' }),
        })
        // Focus after the browser handled the click, so the editor keeps the
        // keyboard focus.
        view.focus()
        requestAnimationFrame(() => view.focus())
      },
      goToOffset: (offset: number) => {
        const pos = Math.max(0, Math.min(offset, view.state.doc.length))
        view.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: 'center' }),
        })
        view.focus()
      },
      stats: () => {
        const pos = view.state.selection.main
        const { words, chars } = stats
        return {
          lines: view.state.doc.lines,
          cols: pos.head - view.state.doc.lineAt(pos.head).from + 1,
          selection: Math.abs(pos.to - pos.from),
          words,
          chars,
          selectedChars: view.state.sliceDoc(pos.from, pos.to).length,
        }
      },
      isDirty: () => {
        const current = useAppStore.getState().tabs.find((t) => t.id === tab.id)
        return current?.dirty ?? false
      },
      markClean: () => setTabDirty(tab.id, false),
      focusSearch: (query?: string) => {
        openSearchPanel(view)
        if (query) {
          setTimeout(() => {
            view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: query })) })
          }, 0)
        }
      },
      openSearchPanel: (replace = false) => {
        openSearchPanel(view)
        if (replace) {
          requestAnimationFrame(() => {
            const panel = view.dom.querySelector<HTMLElement>('.cm-panel')
            const replaceInput = panel?.querySelector<HTMLInputElement>('input[name="replace"]')
            replaceInput?.focus()
          })
        }
      },
      findNext: () => {
        findNext(view)
      },
      findPrevious: () => {
        findPrevious(view)
      },
      destroy: () => view.destroy(),
    }

    const unregister = registerEditor(handle)
    const unregisterView = registerView(tab.id, view)
    const leaveGroup = syncGroup ? joinGroup(syncGroup, view) : undefined
    props.onReady?.(handle)
    props.onViewReady?.(view)
    view.focus()

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (syncTimer !== null) {
        window.clearTimeout(syncTimer)
        syncTimer = null
      }
      // Flush the final content and cursor position back into the store so the
      // tab can be re-created without losing anything. An unchanged flush
      // would only bump the store for no reason.
      const text = view.state.doc.toString()
      const cursor = view.state.selection.main.head
      if (needsEditorFlush(lastFlushed, { text, cursor })) {
        useAppStore.getState().updateTab(tab.id, { content: text, cursor })
        lastFlushed = { text, cursor }
      }
      unregister()
      unregisterView()
      leaveGroup?.()
      props.onViewReady?.(null)
      view.destroy()
      viewRef = null
    }
  }

  // Mirror the prop id into a local signal so the editor lifecycle does not
  // track the whole app store (its teardown writes back to that store).
  createEffect(
    () => props.tab.id,
    (id) => {
      setEditorTabId(id)
    },
  )

  // The editor is created from a plain snapshot; none of its imperative setup
  // reads a reactive value from an untracked scope. The ref callback only
  // captures the host element; the effect runs after the first render.
  createEffect(editorTabId, (id) => {
    if (!id) return
    const tab = useAppStore.getState().tabs.find((entry) => entry.id === id)
    if (!tab || (id === currentTabId && viewRef)) return
    disposeEditor?.()
    currentTabId = id
    disposeEditor = createEditor(tab)
    return () => {
      disposeEditor?.()
      disposeEditor = null
    }
  })

  // Reconfigure when relevant settings change.
  // Depend on the settings store value and only rebuild theme/syntax when
  // their inputs actually changed (prevents the style-sheet leak / slowdown).
  let lastThemeKey = ''
  let lastSyntaxKey = ''
  let lastGitKey = ''
  createEffect(
    () => settings(),
    (current) => {
      const view = viewRef
      if (!view || props.tab.id !== currentTabId) return
      const theme = editorTheme(current)
      const themeKey = JSON.stringify([
        theme.id,
        current.editorBackground,
        current.theme,
        current.fontFamily,
        current.fontSize,
        current.fontWeight,
        current.fontStyle,
        current.lineHeight,
        current.letterSpacing,
        current.fontLigatures,
        current.editorForeground,
        current.editorBackgroundColor,
        current.editorCaretColor,
        current.editorSelectionColor,
        current.tabSize,
      ])
      const syntaxKey = JSON.stringify([theme.id, current.syntaxColors])
      const gitKey = JSON.stringify([current.gitGutter, props.tab.path, props.tab.largeFile])
      const effects: any[] = [
        wrapCompartment.reconfigure(current.lineWrapping ? EditorView.lineWrapping : []),
        gutterCompartment.reconfigure(current.showLineNumbers ? lineNumbers() : []),
        guideCompartment.reconfigure(
          indentGuidesExtension({ tabSize: current.tabSize, enabled: current.showIndentGuides }),
        ),
        invisiblesCompartment.reconfigure(current.showInvisibles ? highlightSpecialChars() : []),
        behaviourCompartment.reconfigure([
          current.autoIndent ? indentOnInput() : [],
          current.matchBrackets ? bracketMatching() : [],
          current.autoCloseBrackets ? closeBrackets() : [],
        ]),
        editCompartment.reconfigure([
          EditorState.tabSize.of(current.tabSize),
          indentUnit.of(current.insertSpaces ? ' '.repeat(current.tabSize) : '\t'),
        ]),
        overwriteCompartment.reconfigure(current.overwriteMode ? overwriteKeymap(current) : []),
        scrollPastEndCompartment.reconfigure(current.scrollPastEnd ? scrollPastEnd() : []),
        highlightCompartment.reconfigure(
          current.highlightActiveLine ? [highlightActiveLine(), highlightActiveLineGutter()] : [],
        ),
      ]
      if (themeKey !== lastThemeKey) {
        effects.push(themeCompartment.reconfigure(buildTheme(current)))
        lastThemeKey = themeKey
      }
      if (syntaxKey !== lastSyntaxKey) {
        effects.push(syntaxCompartment.reconfigure(syntaxHighlighting(syntaxStyle(theme.id, current.syntaxColors))))
        lastSyntaxKey = syntaxKey
      }
      if (gitKey !== lastGitKey) {
        if (lastGitKey === '') {
          // The editor was created with the current git settings; only later
          // changes (the setting, the path or the tab size) reconfigure.
          lastGitKey = gitKey
        } else {
          effects.push(
            gitGutterCompartment.reconfigure(
              current.gitGutter && props.tab.path && !props.tab.largeFile
                ? gitGutterExtension(() => liveGitDiff(props.tab.path, viewRef))
                : [],
            ),
          )
        }
      }
      view.dispatch({ effects })
      const prose = props.tab.language === 'markdown' || props.tab.language === 'text'
      view.contentDOM.spellcheck = current.spellcheck && prose
    },
  )

  createEffect(
    () => props.tab.readonly,
    (readonly) => {
      const view = viewRef
      if (!view || props.tab.id !== currentTabId) return
      view.dispatch({ effects: readOnlyCompartment.reconfigure(EditorState.readOnly.of(readonly)) })
    },
  )

  createEffect(
    () => ({ language: props.tab.language, largeFile: props.tab.largeFile }),
    ({ language, largeFile }) => {
      const view = viewRef
      if (!view || props.tab.id !== currentTabId) return
      view.dispatch({
        effects: langCompartment.reconfigure(largeFile ? [] : languageExtension(language)),
      })
    },
  )

  createEffect(
    () => ({ content: props.tab.content, id: props.tab.id }),
    ({ content, id }) => {
      const view = viewRef
      // While the tab id is changing, the old view is still mounted. Writing
      // the incoming tab's content into it copied one file into another and
      // the teardown then flushed that text back into the wrong tab. The
      // editor-recreation effect owns this window; skip it here.
      if (!view) return
      const state = useAppStore.getState()
      const isDirty = state.tabs.find((t) => t.id === id)?.dirty ?? false
      if (applyExternalContent(view, id, currentTabId, content, isDirty)) {
        // The file was reloaded from disk (or the tab was restored).
        state.setTabDirty(id, false)
      }
    },
  )

  return (
    <div
      class="cm-host"
      ref={(el) => {
        host = el
      }}
    />
  )
}
