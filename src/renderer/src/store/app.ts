import { create } from '@/state/compat'
import type { Eol, FilePayload, SessionState, Settings, Tab } from '@shared/types'
import { translate, type MessageKey } from '@shared/i18n'
import { DEFAULT_SETTINGS, mergeDiagnostics } from '../core/defaults'
import { themePackEntry } from '../core/themePack'
import { SYNTAX_THEMES } from '../core/syntaxThemes'
import { ICON_THEMES } from '../core/iconThemes'
import { getEditor } from '../core/editors'
import { runCommand } from '../core/commands'
import { sfx } from '../core/soundFx'
import { rememberWorkspace } from '../core/recentWorkspaces'
import { pathKey, samePath } from '../core/paths'

/**
 * The text of a message in the language of the user. The store must not
 * depend on the React layer, so the translation runtime is used directly.
 */
function tr(key: MessageKey, params?: Record<string, string | number>): string {
  return translate('en', key, params)
}

export type SidePanel = 'files' | 'search' | 'outline' | 'problems' | 'run'

export type BottomTab = 'problems' | 'run' | 'terminal'

/** Kept for backwards compatibility with older imports. */
export type SidebarPanel = SidePanel

export interface Toast {
  id: number
  message: string
  kind: 'info' | 'error' | 'success'
}

interface AppState {
  ready: boolean
  tabs: Tab[]
  activeTabId: string | null
  settings: Settings
  workspaceRoot: string | null
  sidebarVisible: boolean
  sidePanel: SidePanel
  bottomTab: BottomTab
  bottomPanelVisible: boolean
  sidebarWidth: number
  paletteOpen: boolean
  paletteMode: 'commands' | 'files'
  compareData: { left: string; right: string; leftName: string; rightName: string } | null
  settingsOpen: boolean
  aboutOpen: boolean
  compareOpen: boolean
  welcomeOpen: boolean
  /** An external change (the file changed on disk) waiting for the user. */
  externalChange: { path: string; name: string; content: string; encoding: string; eol: Eol } | null
  /** A tab whose unsaved changes are waiting for Save / Discard / Cancel. */
  pendingClose: { id: string; name: string } | null
  /** True while Close All is walking the tabs, one confirmation at a time. */
  pendingCloseAll: boolean
  statusBarVisible: boolean
  distractionFree: boolean
  splitView: boolean
  toasts: Toast[]
  zoom: number

  // actions
  init: () => Promise<void>
  newTab: (opts?: Partial<Tab>) => string
  openPath: (path: string) => Promise<void>
  openPaths: (paths: string[]) => Promise<void>
  closeTab: (id: string, force?: boolean) => Promise<void>
  closeAll: () => Promise<void>
  resolvePendingClose: (action: 'save' | 'discard' | 'cancel') => Promise<void>
  setActiveTab: (id: string) => void
  updateTab: (id: string, patch: Partial<Tab>) => void
  setTabDirty: (id: string, dirty: boolean) => void
  flushTab: (id: string) => void
  saveTab: (id: string, saveAs?: boolean) => Promise<boolean>
  /** Re-read a file from disk using an explicitly chosen encoding. */
  reopenTab: (id: string, encoding: string) => Promise<void>
  saveAll: () => Promise<void>
  setSettings: (patch: Partial<Settings>) => void
  saveSettings: () => Promise<void>
  setSidePanel: (panel: SidePanel) => void
  setBottomTab: (tab: BottomTab) => void
  setBottomPanelVisible: (visible: boolean) => void
  toggleSidebar: () => void
  setPalette: (open: boolean) => void
  setPaletteMode: (mode: 'commands' | 'files') => void
  setCompareData: (data: { left: string; right: string; leftName: string; rightName: string } | null) => void
  setDialog: (which: 'settings' | 'about' | 'compare' | 'welcome', open: boolean) => void
  setExternalChange: (
    change: { path: string; name: string; content: string; encoding: string; eol: Eol } | null,
  ) => void
  resolveExternalChange: (action: 'keep' | 'reload' | 'compare') => Promise<void>
  setDistractionFree: (on: boolean) => void
  setSplitView: (on: boolean) => void
  setZoom: (z: number) => void
  toast: (message: string, kind?: Toast['kind']) => void
  dismissToast: (id: number) => void
  setWorkspaceRoot: (root: string | null) => void
  /** Multi-root workspace: all open folder roots (the last is the primary). */
  workspaceRoots: string[]
  setWorkspaceRoots: (roots: string[]) => void
  persistSession: () => Promise<void>
  saveCrashTrail: () => Promise<void>
  loadCrashTrail: () => Promise<void>
}

function nextTabId(): string {
  // A UUID keeps ids unique even for very rapid tab creation sequences.
  return `tab-${crypto.randomUUID()}`
}

interface CrashTrailTab {
  id: string
  path: string | null
  name: string
  mode: Tab['mode']
  language: string
  dirty: boolean
  content: string
}

type SessionWithTrail = (SessionState & { crashTrail?: CrashTrailTab[] }) | null

/** Recover unsaved buffers from a session that has already been loaded. */
function applyCrashTrail(
  session: SessionWithTrail,
  tabs: Tab[],
  defaults: Settings,
  set: (partial: Partial<AppState>) => void,
): void {
  let current = tabs
  for (const entry of session?.crashTrail ?? []) {
    if (current.some((tab) => tab.id === entry.id || samePath(tab.path, entry.path))) continue
    const tab: Tab = {
      id: entry.id || nextTabId(),
      path: entry.path,
      name: entry.name,
      mode: entry.mode,
      language: entry.language,
      content: entry.content,
      dirty: entry.dirty,
      encoding: defaults.defaultEncoding,
      eol: defaults.defaultEol,
      readonly: false,
      view: 'source',
    }
    current = [...current, tab]
    set({ tabs: current, activeTabId: tab.id })
  }
}

/** Files that are being read right now, so a double click cannot open them twice. */
const opening = new Set<string>()

/**
 * Session writes are serialised. `persistSession` and `saveCrashTrail` used to
 * race each other (a load-merge-save on one side and a plain save on the
 * other), so whichever landed last could wipe the crash trail.
 */
let sessionWrite: Promise<void> = Promise.resolve()

function queueSession(state: SessionState): Promise<void> {
  const write = (): Promise<void> => window.api.session.save(state).catch(() => undefined)
  sessionWrite = sessionWrite.then(write, write)
  return sessionWrite
}

function sessionPayload(): SessionState {
  const { tabs, activeTabId } = useAppStore.getState()
  const MAX_CONTENT = 512 * 1024
  return {
    tabs: tabs.map((tab) => ({
      ...tab,
      content: tab.content.length > MAX_CONTENT ? '' : tab.content,
    })),
    activeTabId,
    // The trail keeps the full buffer so a crash cannot lose an unsaved file
    // that is larger than the session content limit.
    crashTrail: tabs.map((tab) => ({
      id: tab.id,
      path: tab.path,
      name: tab.name,
      mode: tab.mode,
      language: tab.language,
      dirty: tab.dirty,
      content: tab.content,
    })),
  } as SessionState
}

/** File watchers, one per open file, used to detect external changes. */
const watchers = new Map<string, Promise<() => void>>()

function watchFile(path: string): void {
  if (watchers.has(path)) return
  let timer: number | null = null
  const stop = window.api.fs.watch(path, () => {
    if (timer !== null) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      timer = null
      void reloadIfChanged(path)
    }, 250)
  })
  // The promise is stored right away: if the tab is closed before the watcher
  // finished starting, the cleanup below can still dispose of it.
  watchers.set(path, stop)
  stop.catch((err) => console.warn('[watcher] failed to watch', path, err))
}

/** Stop watching a file. Safe to call multiple times. */
function unwatchFile(path: string): void {
  const entry = watchers.get(path)
  if (!entry) return
  watchers.delete(path)
  entry.then((unwatch) => unwatch()).catch(() => undefined)
}

/** Reload the file when it changed on disk and the buffer is clean. */
async function reloadIfChanged(path: string): Promise<void> {
  const state = useAppStore.getState()
  const tab = state.tabs.find((t) => samePath(t.path, path))
  if (!tab) return
  try {
    const payload = await window.api.fs.readFile(path)
    if (payload.binary) {
      // The file turned into a binary (or was replaced by one). Keep the text
      // that is in the editor but make it read-only so it cannot be saved back.
      state.updateTab(tab.id, { readonly: true })
      state.toast(tr('toast.binaryFile'), 'error')
      return
    }
    if (payload.content === tab.content) return
    if (tab.dirty) {
      // The file changed on disk while the user had unsaved edits: ask before
      // overwriting anything.
      state.setExternalChange({
        path: tab.path ?? path,
        name: tab.name,
        content: payload.content,
        encoding: payload.encoding,
        eol: payload.eol,
      })
      return
    }
    state.updateTab(tab.id, { ...diskPatch(payload), dirty: false })
    state.toast(tr('toast.fileReloaded', { name: tab.name }))
  } catch {
    state.toast(tr('toast.fileUnreadable', { name: tab.name }), 'error')
  }
}

let toastSeq = 0
let lastSettingsError = ''

const LARGE_FILE_BYTES = 4 * 1024 * 1024

/** The tab fields that mirror the file on disk. */
function diskPatch(payload: FilePayload): Partial<Tab> {
  const large = payload.size > LARGE_FILE_BYTES
  return {
    content: payload.content,
    savedContent: normaliseEol(payload.content),
    encoding: payload.encoding,
    eol: payload.eol,
    size: payload.size,
    readonly: large,
    largeFile: large,
    truncatedBytes: payload.truncatedBytes,
  }
}

/** Trim trailing whitespace without destroying Markdown hard breaks. */
function trimTrailing(text: string, language: string): string {
  const markdown = language === 'markdown'
  return text
    .split('\n')
    .map((line) => {
      if (markdown && / {2,}$/.test(line)) return line.replace(/[ \t]+$/, '  ')
      return line.replace(/[ \t]+$/, '')
    })
    .join('\n')
}

/** A text for comparison: line endings must not create a false conflict. */
function normaliseEol(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

function baseTab(path: string | null, name: string, defaults: Settings = useAppStore.getState().settings): Tab {
  return {
    id: nextTabId(),
    path,
    name,
    mode: 'code',
    content: '',
    dirty: false,
    encoding: defaults.defaultEncoding,
    eol: defaults.defaultEol,
    language: 'text',
    readonly: false,
    view: 'source',
  }
}

/** Map a file name onto a language id (used for the initial highlighting). */
const EXTENSION_LANGUAGES: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  py: 'python',
  java: 'java',
  go: 'go',
  rs: 'rust',
  rb: 'ruby',
  php: 'php',
  cs: 'csharp',
  fs: 'fsharp',
  fsi: 'fsharp',
  kt: 'kotlin',
  kts: 'kotlin',
  swift: 'swift',
  scala: 'scala',
  sc: 'scala',
  dart: 'dart',
  lua: 'lua',
  pl: 'perl',
  pm: 'perl',
  r: 'r',
  jl: 'julia',
  hs: 'haskell',
  ex: 'elixir',
  exs: 'elixir',
  erl: 'erlang',
  ml: 'ocaml',
  mli: 'ocaml',
  nim: 'nim',
  zig: 'zig',
  sol: 'solidity',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  graphql: 'graphql',
  gql: 'graphql',
  hcl: 'hcl',
  tf: 'hcl',
  tfvars: 'hcl',
  sh: 'shell',
  bash: 'bash',
  zsh: 'shell',
  fish: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  bat: 'batch',
  cmd: 'batch',
  vb: 'vb',
  vbs: 'vb',
  proto: 'protobuf',
  clj: 'clojure',
  cljs: 'clojure',
  cljc: 'clojure',
  edn: 'clojure',
  d: 'd',
  di: 'd',
  ada: 'ada',
  adb: 'ada',
  ads: 'ada',
  cr: 'crystal',
  ltx: 'latex',
  gdscript: 'gdscript',
  gd: 'gdscript',
  elm: 'elm',
  purs: 'purescript',
  haxe: 'haxe',
  hx: 'haxe',
  idr: 'idris',
  agda: 'agda',
  lean: 'lean',
  rakumod: 'raku',
  raku: 'raku',
  p6: 'raku',
  http: 'http',
  rst: 'rest',
  prisma: 'prisma',
  service: 'systemd',
  socket: 'systemd',
  timer: 'systemd',
  mount: 'systemd',
  target: 'systemd',
  slice: 'systemd',
  scope: 'systemd',
  desktop: 'desktop',
  gitconfig: 'gitconfig',
  gitmodules: 'gitconfig',
  gitignore: 'gitignore',
  npmignore: 'gitignore',
  dockerignore: 'gitignore',
  editorconfig: 'editorconfig',
  mustache: 'mustache',
  hbs: 'handlebars',
  ejs: 'ejs',
  pug: 'pug',
  jade: 'pug',
  twig: 'twig',
  liquid: 'liquid',
  feature: 'gherkin',
  robot: 'robot',
  jsonnet: 'jsonnet',
  libsonnet: 'jsonnet',
  cue: 'cue',
  star: 'starlark',
  justfile: 'just',
  meson: 'meson',
  cmake: 'cmake',
  ninja: 'ninja',
  bzl: 'bazel',
  bazel: 'bazel',
  wat: 'wat',
  wast: 'wat',
  scad: 'scad',
  ino: 'ino',
  rkt: 'racket',
  scm: 'scm',
  plist: 'plist',
  strings: 'strings',
  xcconfig: 'xcconfig',
  pbxproj: 'pbxproj',
  sln: 'sln',
  csproj: 'csproj',
  vbproj: 'vbproj',
  fsproj: 'fsproj',
  tres: 'tres',
  tscn: 'tscn',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'less',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  xml: 'xml',
  svg: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'ini',
  cfg: 'ini',
  conf: 'ini',
  properties: 'ini',
  sql: 'sql',
  csv: 'csv',
  tsv: 'csv',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  mdown: 'markdown',
  tex: 'tex',
  latex: 'tex',
  diff: 'diff',
  patch: 'diff',
  log: 'log',
  h: 'c',
  c: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  m: 'objectivec',
  mm: 'objectivec',
  asm: 'asm',
  s: 'asm',
  v: 'verilog',
  vhd: 'vhdl',
  vhdl: 'vhdl',
  m4: 'm4',
  pro: 'prolog',
  lisp: 'commonlisp',
  el: 'emacs',
  pas: 'pascal',
  f: 'fortran',
  f90: 'fortran',
  cob: 'cobol',
  tcl: 'tcl',
  awk: 'awk',
  sed: 'sed',
  groovy: 'groovy',
  gradle: 'gradle',
  coffee: 'coffee',
  plsql: 'plsql',
}

function modeForPath(p: string): { mode: Tab['mode']; language: string } {
  const lower = p.toLowerCase()
  if (/\.(md|markdown|mdx|mdown)$/.test(lower)) return { mode: 'markdown', language: 'markdown' }
  if (/\.html?$/.test(lower)) return { mode: 'code', language: 'html' }
  if (/\.gradle\.kts$/.test(lower)) return { mode: 'code', language: 'gradlekts' }
  if (/\.gdignore$/.test(lower)) return { mode: 'code', language: 'gitignore' }
  if (/\.gitignore$/.test(lower)) return { mode: 'code', language: 'gitignore' }
  // Files that are recognised by their name rather than by an extension.
  const base = lower.slice(lower.lastIndexOf('/') + 1)
  if (base === 'cmakelists.txt') return { mode: 'code', language: 'cmake' }
  if (base === 'meson.build') return { mode: 'code', language: 'meson' }
  if (base === 'justfile') return { mode: 'code', language: 'just' }
  if (base === 'build.ninja') return { mode: 'code', language: 'ninja' }
  if (base === 'gitconfig' || base === '.gitconfig') return { mode: 'code', language: 'gitconfig' }
  if (base === 'build.gradle') return { mode: 'code', language: 'gradle' }
  const ext = lower.slice(lower.lastIndexOf('.') + 1)
  if (EXTENSION_LANGUAGES[ext]) return { mode: 'code', language: EXTENSION_LANGUAGES[ext] }
  if (/(^|[\\/])dockerfile$/i.test(lower)) return { mode: 'code', language: 'dockerfile' }
  if (/(^|[\\/])makefile$/i.test(lower)) return { mode: 'code', language: 'makefile' }
  if (/(^|[\\/])nginx\.conf$/i.test(lower)) return { mode: 'code', language: 'nginx' }
  return { mode: 'code', language: 'text' }
}

export const useAppStore = create<AppState>((set, get) => ({
  ready: false,
  tabs: [],
  activeTabId: null,
  settings: { ...DEFAULT_SETTINGS },
  workspaceRoot: null,
  workspaceRoots: [],
  sidebarVisible: true,
  sidePanel: 'files',
  bottomTab: 'terminal',
  bottomPanelVisible: true,
  sidebarWidth: DEFAULT_SETTINGS.sidebarWidth,
  paletteOpen: false,
  paletteMode: 'commands',
  compareData: null,
  settingsOpen: false,
  aboutOpen: false,
  compareOpen: false,
  welcomeOpen: false,
  externalChange: null,
  pendingClose: null,
  pendingCloseAll: false,
  statusBarVisible: true,
  distractionFree: false,
  splitView: false,
  toasts: [],
  zoom: 1,

  init: async () => {
    let stored: Partial<Settings> | null = null
    try {
      stored = await window.api.settings.load()
    } catch (err) {
      // A broken settings file must not stop the application from starting.
      console.warn('[settings] could not be loaded', err)
    }
    // Deep merge: an older settings file must not leave gaps that would break
    // the interface.
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      ...(stored ?? {}),
      appearance: {
        ...DEFAULT_SETTINGS.appearance,
        ...((stored?.appearance ?? {}) as Record<string, unknown>),
      } as typeof DEFAULT_SETTINGS.appearance,
      syntaxColors: { ...(stored?.syntaxColors ?? {}) },
      diagnostics: mergeDiagnostics(stored?.diagnostics),
    }
    // The note taking profiles were retired: FlintQode is a code workspace.
    settings.profile = 'coding'

    // A theme or icon set that is no longer shipped falls back to the default
    // instead of leaving the picker with no selection.
    if (!themePackEntry(settings.syntaxTheme) && !SYNTAX_THEMES.some((theme) => theme.id === settings.syntaxTheme)) {
      settings.syntaxTheme = DEFAULT_SETTINGS.syntaxTheme
    }
    if (!ICON_THEMES.some((theme) => theme.id === settings.iconTheme)) {
      settings.iconTheme = DEFAULT_SETTINGS.iconTheme
    }

    // One read feeds both tab restoration and crash recovery. The old startup
    // loaded the session twice and awaited one `exists` call per path.
    let session: SessionWithTrail = null
    let sessionFailed = false
    let sessionError: unknown = null
    try {
      session = (await window.api.session.load()) as SessionWithTrail
    } catch (error) {
      sessionFailed = true
      sessionError = error
    }
    if (sessionFailed && settings.restoreSession) throw sessionError
    if (sessionFailed) session = null

    const recentPaths = settings.recentFiles ?? []
    const recentWorkspaces = settings.recentWorkspaces ?? []
    const restoreTabs = settings.restoreSession ? (session?.tabs ?? []) : []
    const pathsToCheck = [
      ...recentPaths,
      ...recentWorkspaces,
      ...restoreTabs.map((tab) => tab.path).filter((path): path is string => Boolean(path)),
    ]
    const fs = window.api.fs as typeof window.api.fs & { existsMany(paths: string[]): Promise<boolean[]> }
    // A missing/failed existence check must never brick start-up: if the bridge
    // is unavailable (browser preview, transient IPC failure) keep every entry
    // and let open-time checks deal with genuinely missing files.
    let present: boolean[] = []
    if (pathsToCheck.length) {
      try {
        present = await fs.existsMany(pathsToCheck)
      } catch (error) {
        console.warn('[startup] existsMany failed; keeping recent entries', error)
        present = pathsToCheck.map(() => true)
      }
    }
    // Drop every recent entry that points at a missing file: a deleted recent
    // file or workspace must never break the start-up.
    settings.recentFiles = recentPaths.filter((_, index) => present[index]).slice(0, 20)
    settings.recentWorkspaces = recentWorkspaces.filter((_, index) => present[recentPaths.length + index]).slice(0, 10)
    if (!settings.syntaxTheme) settings.syntaxTheme = DEFAULT_SETTINGS.syntaxTheme

    set({
      settings,
      sidebarWidth: settings.sidebarWidth,
      sidebarVisible: settings.showSidebar,
      statusBarVisible: settings.showStatusBar,
    })
    window.api.recent.list().then((files) => {
      set((s) => ({ settings: { ...s.settings, recentFiles: files } }))
    })
    if (restoreTabs.length) {
      // Only restore tabs whose file still exists — a deleted file would
      // otherwise show up as an empty, broken editor.
      const tabs: Tab[] = []
      let index = recentPaths.length + recentWorkspaces.length
      for (const tab of restoreTabs) {
        if (!tab.path) {
          tabs.push(tab)
          continue
        }
        if (present[index]) tabs.push(tab)
        index += 1
      }
      if (tabs.length) {
        const restored: Tab[] = []
        for (const tab of tabs) {
          // Large clean files were persisted with content '' to save space.
          // Re-read them from disk so a restart never shows/saves an empty file.
          if (tab.path && !tab.dirty && tab.content === '') {
            try {
              const payload = await window.api.fs.readFile(tab.path)
              if (!payload.binary) {
                restored.push({ ...tab, ...diskPatch(payload), dirty: false })
                continue
              }
            } catch {
              /* fall through and keep the tab as-is */
            }
          }
          restored.push(tab)
        }
        const active = restored.find((t) => t.id === session?.activeTabId) ?? restored[0]
        set({ tabs: restored, activeTabId: active.id })
        // B11: restored tabs need file watchers.
        for (const tab of restored) {
          if (tab.path) watchFile(tab.path)
        }
      }
    }
    set({ ready: true })
    // Recover unsaved buffers that were saved before a crash or exit. This uses
    // the session we already read instead of loading it a second time.
    applyCrashTrail(session, get().tabs, get().settings, set)
    // Watch any crash-recovered tabs too.
    for (const tab of get().tabs) {
      if (tab.path && !watchers.has(tab.path)) watchFile(tab.path)
    }
  },

  newTab: (opts) => {
    const tab: Tab = { ...baseTab(null, tr('common.untitled')), ...opts }
    set((s) => ({ tabs: [...s.tabs, tab], activeTabId: tab.id }))
    return tab.id
  },

  openPath: async (path) => {
    const { tabs } = get()
    const existing = tabs.find((t) => samePath(t.path, path))
    if (existing) {
      set({ activeTabId: existing.id })
      return
    }
    const key = pathKey(path)
    // A CLI argument and a session restore (or a double click) can ask for the
    // same file before the first read finishes.
    if (opening.has(key)) return
    opening.add(key)
    try {
      const { mode, language } = modeForPath(path)
      const name = path.split(/[\\/]/).pop() ?? path
      const tab = baseTab(path, name)
      tab.mode = mode
      tab.language = language

      const payload = await window.api.fs.readFile(path)
      if (payload.binary) {
        get().toast(tr('toast.binaryFile'), 'error')
        return
      }
      Object.assign(tab, diskPatch(payload))
      // Very large files are shown read-only and without highlighting: parsing
      // hundreds of megabytes would freeze the editor.
      if (tab.largeFile) {
        get().toast(tr('toast.largeFile', { size: Math.round(payload.size / 1024 / 1024) }), 'error')
      }
      if (payload.kind === 'markdown') {
        tab.mode = 'markdown'
        tab.language = 'markdown'
      }

      set((s) => ({ tabs: [...s.tabs, tab], activeTabId: tab.id }))
      if (path) watchFile(path)
      sfx('open')
      await window.api.recent.add(path)
      const files = await window.api.recent.list()
      set((s) => ({ settings: { ...s.settings, recentFiles: files } }))
    } catch (err) {
      get().toast(tr('toast.couldNotOpen', { name: path, error: String(err) }), 'error')
    } finally {
      opening.delete(key)
    }
  },

  openPaths: async (paths) => {
    for (const p of paths) await get().openPath(p)
  },

  closeTab: async (id, force = false) => {
    const tab = get().tabs.find((t) => t.id === id)
    if (!tab) return
    if (tab.dirty && !force) {
      // Ask with a real three-button dialog. `window.confirm` could only offer
      // save-or-discard, so cancelling a close always lost the document.
      set({ pendingClose: { id, name: tab.name } })
      return
    }
    if (tab.path) {
      unwatchFile(tab.path)
    }
    set((s) => {
      const index = s.tabs.findIndex((t) => t.id === id)
      const tabs = s.tabs.filter((t) => t.id !== id)
      const activeTabId = s.activeTabId === id ? (tabs[index]?.id ?? tabs[index - 1]?.id ?? null) : s.activeTabId
      return { tabs, activeTabId }
    })
  },

  resolvePendingClose: async (action) => {
    const pending = get().pendingClose
    const closeAll = get().pendingCloseAll
    if (!pending || action === 'cancel') {
      set({ pendingClose: null, pendingCloseAll: false })
      return
    }
    set({ pendingClose: null })
    if (action === 'save') {
      const ok = await get().saveTab(pending.id)
      // A cancelled or failed save keeps the tab (and the document) open.
      if (!ok) {
        set({ pendingCloseAll: false })
        return
      }
    }
    await get().closeTab(pending.id, true)
    if (closeAll) await get().closeAll()
  },

  closeAll: async () => {
    // Iterate over a fresh list and stop as soon as a tab survived: that means
    // the user cancelled, and closing the remaining tabs would ignore it.
    set({ pendingCloseAll: true })
    for (const id of get().tabs.map((t) => t.id)) {
      await get().closeTab(id)
      if (get().tabs.some((t) => t.id === id)) return
    }
    set({ pendingCloseAll: false })
  },

  setActiveTab: (id) => set({ activeTabId: id }),

  updateTab: (id, patch) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),

  setTabDirty: (id, dirty) => {
    // The editor calls this on every change. Once a tab is dirty the flag does
    // not change again, so returning the same state avoids a global version
    // bump and the effect churn that came with it.
    const current = get().tabs.find((t) => t.id === id)
    if (!current || current.dirty === dirty) return
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, dirty } : t)) }))
  },

  flushTab: (id) => {
    const editor = getEditor(id)
    const tab = get().tabs.find((t) => t.id === id)
    if (!editor || !tab) return
    get().updateTab(id, { content: editor.getContent() })
  },

  saveTab: async (id, saveAs = false) => {
    const tab = get().tabs.find((t) => t.id === id)
    if (!tab) return false

    // A truncated or read-only buffer must never be written back to disk: the
    // content is only a prefix of the real file, so saving would destroy the
    // rest of it. Save As is no exception.
    if (tab.readonly || tab.truncatedBytes) {
      get().toast(tr('toast.truncatedFile'), 'error')
      return false
    }

    // Trim in the editor before the buffer is flushed, so what is written and
    // what the user sees stay the same document. The guard above runs first:
    // a read-only buffer must not be mutated.
    let trimmedInEditor = false
    if (get().settings.trimTrailingWhitespace) {
      const editor = getEditor(id)
      if (editor) {
        const text = editor.getContent()
        const trimmed = trimTrailing(text, tab.language)
        if (trimmed !== text) editor.setContent(trimmed)
        trimmedInEditor = true
      }
    }

    get().flushTab(id)
    const fresh = get().tabs.find((t) => t.id === id)
    if (!fresh) return false

    let target = fresh.path
    if (!target || saveAs) {
      const extByLang: Record<string, string> = {
        markdown: 'md',
        html: 'html',
        javascript: 'js',
        typescript: 'ts',
        jsx: 'jsx',
        tsx: 'tsx',
        json: 'json',
        css: 'css',
        python: 'py',
        go: 'go',
        rust: 'rs',
        java: 'java',
        c: 'c',
        cpp: 'cpp',
        shell: 'sh',
        yaml: 'yaml',
        xml: 'xml',
        sql: 'sql',
        text: 'txt',
      }
      const suggestedExt = extByLang[fresh.language] || (fresh.name.includes('.') ? '' : 'txt')
      const suggested = fresh.path
        ? fresh.path
        : fresh.name.includes('.')
          ? fresh.name
          : `${fresh.name}${suggestedExt ? `.${suggestedExt}` : '.txt'}`
      const filters = [
        { name: 'All Files', extensions: ['*'] },
        { name: 'Text', extensions: ['txt'] },
        { name: 'Markdown', extensions: ['md', 'markdown'] },
        { name: 'HTML', extensions: ['html', 'htm'] },
        { name: 'JavaScript', extensions: ['js', 'jsx', 'mjs', 'cjs'] },
        { name: 'TypeScript', extensions: ['ts', 'tsx'] },
        { name: 'JSON', extensions: ['json', 'jsonc'] },
        { name: 'CSS', extensions: ['css', 'scss', 'less'] },
        { name: 'Python', extensions: ['py'] },
        { name: 'Go', extensions: ['go'] },
        { name: 'Rust', extensions: ['rs'] },
        { name: 'Java', extensions: ['java'] },
        { name: 'C / C++', extensions: ['c', 'h', 'cpp', 'hpp'] },
        { name: 'Shell', extensions: ['sh', 'bash', 'zsh'] },
        { name: 'YAML', extensions: ['yaml', 'yml'] },
        { name: 'XML', extensions: ['xml', 'svg'] },
      ]
      // Put the most relevant filter first (after All Files) for convenience.
      const langToFilter: Record<string, string> = {
        markdown: 'Markdown',
        html: 'HTML',
        javascript: 'JavaScript',
        typescript: 'TypeScript',
        jsx: 'JavaScript',
        tsx: 'TypeScript',
        json: 'JSON',
        css: 'CSS',
        python: 'Python',
        go: 'Go',
        rust: 'Rust',
        java: 'Java',
        c: 'C / C++',
        cpp: 'C / C++',
        shell: 'Shell',
        yaml: 'YAML',
        xml: 'XML',
        text: 'Text',
      }
      const preferred = langToFilter[fresh.language]
      if (preferred) {
        const idx = filters.findIndex((f) => f.name === preferred)
        if (idx > 0) {
          const [f] = filters.splice(idx, 1)
          filters.splice(1, 0, f)
        }
      }
      const result = await window.api.fs.saveDialog({
        title: 'Save file',
        defaultPath: suggested,
        filters,
      })
      if (result.canceled || !result.filePath) return false
      target = result.filePath
    }

    try {
      const settings = get().settings
      const content =
        settings.trimTrailingWhitespace && !trimmedInEditor
          ? trimTrailing(fresh.content, fresh.language)
          : fresh.content

      // Do not silently overwrite a file that changed on disk after it was
      // opened/last saved. The watcher usually catches this; re-check here
      // because events can be missed or the file can change during editing.
      if (!saveAs && fresh.path && samePath(fresh.path, target)) {
        try {
          const onDisk = await window.api.fs.readFile(target)
          if (!onDisk.binary) {
            const disk = normaliseEol(onDisk.content)
            const baseline = normaliseEol(fresh.savedContent ?? fresh.content)
            if (disk !== baseline && disk !== normaliseEol(content)) {
              get().toast(tr('toast.saveConflict', { name: fresh.name }), 'error')
              return false
            }
          }
        } catch {
          /* the file does not exist yet or cannot be read; let writeFile decide */
        }
      }

      await window.api.fs.writeFile(target, content, fresh.encoding, fresh.eol)
      // A new file (or Save As) may have a different extension: adopt the
      // language of the new name so syntax highlighting and "Run file" work
      // immediately instead of treating the file as plain text.
      const language = fresh.path && !saveAs ? fresh.language : modeForPath(target).language
      const previous = fresh.path
      const live = get().tabs.find((t) => t.id === id)
      const liveContent = getEditor(id)?.getContent() ?? live?.content ?? content
      const changedDuringSave = normaliseEol(liveContent) !== normaliseEol(content)
      get().updateTab(id, {
        path: target,
        name: target.split(/[\\/]/).pop() ?? target,
        language,
        mode: modeForPath(target).mode,
        dirty: changedDuringSave,
        content: changedDuringSave ? liveContent : content,
        savedContent: normaliseEol(content),
      })
      // Watch every saved path: the first save and Save As used to leave the
      // new file unwatched, and the old path's watcher running.
      if (previous && previous !== target) unwatchFile(previous)
      watchFile(target)
      get().toast(tr('toast.saved', { name: target.split(/[\\/]/).pop() ?? target }), 'success')
      sfx('save')
    } catch (err) {
      get().toast(tr('toast.saveFailed', { error: String(err) }), 'error')
      return false
    }

    // Recent-file bookkeeping is not part of the save. A failure to update it
    // must not report a file that is already on disk as failed.
    try {
      await window.api.recent.add(target)
      const files = await window.api.recent.list()
      set((s) => ({ settings: { ...s.settings, recentFiles: files } }))
    } catch {
      /* the save itself succeeded */
    }
    return true
  },

  reopenTab: async (id, encoding) => {
    const tab = get().tabs.find((entry) => entry.id === id)
    if (!tab?.path) return
    try {
      const payload = await window.api.fs.readFile(tab.path, encoding)
      if (payload.binary) {
        get().toast(tr('toast.binaryFile'), 'error')
        return
      }
      // Reopen replaces the buffer, so unsaved edits are discarded explicitly
      // by the command; the tab is clean afterwards.
      get().updateTab(id, { ...diskPatch(payload), dirty: false })
      get().toast(`Reopened as ${encoding}`, 'success')
    } catch (err) {
      get().toast(tr('toast.couldNotOpen', { name: tab.name, error: String(err) }), 'error')
    }
  },

  saveAll: async () => {
    // Read the list fresh on every iteration: saving one tab updates the
    // store (dirty flag, path after Save As), so a stale snapshot would miss
    // or double-save the remaining files.
    for (const id of get().tabs.map((tab) => tab.id)) {
      const tab = get().tabs.find((entry) => entry.id === id)
      if (tab?.dirty) await get().saveTab(id)
    }
  },

  setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

  saveSettings: async () => {
    try {
      await window.api.settings.save(get().settings)
      lastSettingsError = ''
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      // A failing disk must not produce a toast on every keystroke.
      if (message !== lastSettingsError) {
        lastSettingsError = message
        get().toast(tr('toast.settingsFailed', { error: message }), 'error')
      }
    }
  },

  setSidePanel: (panel) => set({ sidePanel: panel, sidebarVisible: true }),
  setBottomTab: (tab) => set({ bottomTab: tab, bottomPanelVisible: true }),
  setBottomPanelVisible: (visible) => set({ bottomPanelVisible: visible }),
  toggleSidebar: () => set((s) => ({ sidebarVisible: !s.sidebarVisible })),
  setPalette: (open) => set({ paletteOpen: open }),
  setPaletteMode: (mode) => set({ paletteMode: mode, paletteOpen: true }),
  setCompareData: (data) => set({ compareData: data }),
  setExternalChange: (change) => set({ externalChange: change }),
  resolveExternalChange: async (action) => {
    const change = get().externalChange
    set({ externalChange: null })
    if (!change) return
    // The user decided to keep the version in the editor.
    if (action === 'keep') return
    const state = get()
    const tab = state.tabs.find((t) => samePath(t.path, change.path))
    if (!tab) return
    // Re-read at the moment the user confirms. The snapshot shown by the
    // dialog was taken when the watcher fired and may be minutes old.
    let payload: FilePayload
    try {
      payload = await window.api.fs.readFile(change.path)
    } catch (err) {
      state.toast(tr('toast.couldNotOpen', { name: change.name, error: String(err) }), 'error')
      return
    }
    if (payload.binary) {
      state.updateTab(tab.id, { readonly: true })
      state.toast(tr('toast.binaryFile'), 'error')
      return
    }
    if (action === 'reload') {
      // Apply the same flags as a normal open: a file that grew past the edit
      // limit, or is now truncated, must become read-only instead of becoming
      // a smaller editable buffer that overwrites the rest on the next save.
      state.updateTab(tab.id, { ...diskPatch(payload), dirty: false })
      state.toast(tr('toast.fileReloaded', { name: tab.name }))
      return
    }
    // Open the comparison of the in-editor version against the disk version.
    // Both sides are normalised so a difference in line endings alone never
    // looks like an edit.
    const normalise = (text: string): string => text.replace(/\r\n?/g, '\n')
    state.setCompareData({
      left: normalise(tab.content),
      right: normalise(payload.content),
      leftName: tab.name,
      rightName: change.name,
    })
    state.setDialog('compare', true)
  },
  setDialog: (which, open) => {
    if (which === 'settings') set({ settingsOpen: open })
    if (which === 'about') set({ aboutOpen: open })
    if (which === 'compare') set({ compareOpen: open })
    if (which === 'welcome') set({ welcomeOpen: open })
  },
  setDistractionFree: (on) => set({ distractionFree: on }),
  setSplitView: (on) => set({ splitView: on }),
  setZoom: (z) => set({ zoom: z }),

  toast: (message, kind = 'info') => {
    toastSeq += 1
    const id = toastSeq
    set((s) => ({ toasts: [...s.toasts, { id, message, kind }] }))
    if (kind === 'error') sfx('error')
    setTimeout(() => get().dismissToast(id), 3500)
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setWorkspaceRoot: (root) => {
    set((s) => ({
      workspaceRoot: root,
      workspaceRoots: root ? [...s.workspaceRoots.filter((r) => r !== root), root] : [],
      settings: { ...s.settings, recentWorkspaces: rememberWorkspace(s.settings.recentWorkspaces, root) },
    }))
    void get().saveSettings()
  },
  setWorkspaceRoots: (roots) => {
    const last = roots[roots.length - 1] ?? null
    set((s) => ({
      workspaceRoot: last,
      workspaceRoots: roots,
      settings: { ...s.settings, recentWorkspaces: rememberWorkspace(s.settings.recentWorkspaces, last) },
    }))
    void get().saveSettings()
  },

  persistSession: async () => {
    // A single writer queue and a single payload that always includes the
    // crash trail. See `sessionWrite` above.
    if (!get().settings.restoreSession) return
    await queueSession(sessionPayload())
  },

  /** Persist every open tab (with its content) to the session as a crash trail. */
  saveCrashTrail: async () => {
    await queueSession(sessionPayload())
  },

  /** Re-open any tabs that exist in the crash trail but not in the session. */
  loadCrashTrail: async () => {
    const session = (await window.api.session.load()) as SessionWithTrail
    applyCrashTrail(session, get().tabs, get().settings, set)
  },
}))

export { modeForPath }
export type { Tab }
export const selectActiveTab = (s: AppState): Tab | undefined => s.tabs.find((t) => t.id === s.activeTabId)
export { runCommand }
export type { Eol }
