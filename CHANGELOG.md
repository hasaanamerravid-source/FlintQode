# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.8.6] - 2026-12-30

### Changed

- **New visual identity: Precision Workbench.** Matte graphite surfaces, 1px hairlines instead of heavy shadows, off-white ink and one flint-amber accent reserved for active cursors, modified state and focus rings. Typography is a crisp geometric sans for chrome with monospace kept for code, paths, line numbers and status metrics; tokens.css is the single source of truth for both the dark and light themes.
- **Reframed shell.** No top tab strip: open buffers live in a floating breadcrumb/buffer pill at the top of the editor, a minimal vertical rail on the right holds the buffer list, diagnostics count and quick toggles, and a floating command dock at the bottom carries only language, cursor position, encoding/EOL and git branch. True focus mode hides all chrome except the buffer pill and the active editor.
- **Quiet, short motion.** Overlays, palette, menu, toasts, dock and sidebar enter from their edge with 120-180ms cubic-bezier transitions; controls give quick press feedback. Reduced-motion, animations-off and power-save switch all of it off.
- **Original brand icon set.** The generic low-poly crystal is replaced by a bespoke, geometric flint `</>` mark — chiselled amber code brackets around a light slash on a matte-graphite squircle. A reproducible generator (`scripts/generate-brand-icon.py`) feeds `tauri icon`, so every desktop, Windows Store, iOS, Android, favicon and docs icon is regenerated from one 1024px source. The title bar uses a theme-aware vector `FlintMark`, and the settings gear is redrawn as a true toothed gear so it no longer reads as a second sun.
- **Project explorer file operations.** Right-click any file, folder or the tree to create a file or folder inline, rename inline, duplicate files or folders, delete with confirmation, copy the path or reveal in the system file manager. Open tabs follow renames and close when their file is deleted.
- **Editor commands are reachable everywhere.** The menu, command palette and shortcut registry now include toggle comment (`Ctrl+/`), insert line above/below (`Ctrl+Shift+Enter` / `Ctrl+Enter`), add cursor above/below (`Ctrl+Alt+ArrowUp/Down`), and fold/unfold code (`Ctrl+Shift+[` / `Ctrl+Shift+]`, fold all `Ctrl+Alt+[`, unfold all `Ctrl+Alt+]`).
- **Language server formatting.** Format Document (`Shift+Alt+F`) formats the document, or the selection when one is active, through the active language server; importing VS Code keybindings for format, comment and insert-line commands now maps to real commands.
- **Explorer, settings and editor details.** Snappier inline inputs, clearer hover states, visible amber-flint focus rings and better contrast in both themes; Settings keeps its tabs on one row with a scrollable body, and the Updates and About panels trade step-list cards for a quiet, factual layout.

### Fixed

- **The app can no longer get stuck on the "Loading…" gate.** A failed or unavailable native `existsMany` startup check (browser preview, transient IPC error) now keeps recent entries instead of aborting initialization, and a safety timeout plus an `init()` rejection handler always reveal the shell.
- **The Find/Replace widget no longer collides with the buffer pill.** It floats as a compact, wrapping panel below the centered buffer switcher, uses correctly sized checkboxes, and keeps its position when CodeMirror injects its own theme.
- **Command dock menus stay on screen.** Language, encoding and line-ending menus are viewport-clamped so the right-most entries never paint off the edge; they also support full arrow/Home/End keyboard navigation and return focus to their trigger on close.
- **Right-rail buffer popover** closes on Escape and moves focus into the buffer list for keyboard users.
- **Dock clearance.** The bottom panel reserves enough space that the floating command dock never covers the terminal input.

### Performance

- **Smaller initial bundle.** The 60+ language grammars and the Solid runtime are split into separately cached chunks; the main application chunk dropped from ~1,133 kB to ~271 kB (~394 kB to ~85 kB gzip).

## [1.8.5] - 2026-12-27

### Fixed

- **Replace no longer edits the file on open.** Opening the search panel in replace mode now just focuses the replace field instead of clicking a replace button.
- **Saves racing with typing keep the newest text.** A buffer that changed while a write was in flight stays dirty and keeps the live content instead of being marked clean and reverted.
- **Restarted untitled tabs no longer duplicate.** Crash-trail restoration now dedupes by tab id or path.
- **Large clean files restore correctly.** Clean tabs persisted without content are re-read from disk on startup instead of showing and saving an empty buffer.
- **Split panes share edits.** Both editors always join the same per-tab sync group.
- **Restored tabs watch for external changes.**
- **Theme toggle works on the first press with a system dark theme.**
- **Minimap shows live content and the viewport marker tracks line blocks.**
- **Buffer-word completion and snippets work**, using `snippetCompletion` with tab stops and word-prefix matching.
- **Ctrl+G is no longer swallowed by the search keymap.**
- **Menu shortcuts and duplicates corrected**: duplicate line shortcut shown correctly, move-line shortcuts corrected, duplicate entries removed from Navigate/Code/Tools.
- **Git gutter setting now controls the gutter**, and it no longer points at a string instead of a diff source.
- **Power-save / stale arrow-repeat events are dropped** so a released arrow key stops moving the cursor on slow machines.
- **Split panes seed from the live buffer.** The second pane opens on the first pane's document instead of the debounced store copy, and the view registry keeps every pane of a tab.
- **The git gutter diffs HEAD against the live buffer.** A new `git_head_content` command reads the committed text; unsaved edits now show in the gutter instead of the last save on disk.
- **Menu shortcut labels match the command registry.** The Settings shortcut table reads the keys from the registry too.
- **Keymap lists no longer duplicate CodeMirror defaults** (`defaultKeymap`/`standardKeymap` and the completion keymap are not listed twice).
- **The chosen syntax theme is kept in app-background mode**, and the light-theme accent contrast is computed from the WCAG contrast ratio.
- **Stale queued arrow repeats are dropped by timestamp** without stopping a genuinely held key.

### Added

- **Updates panel redesign**: version and latest version, a three-step progress rail, live status message and error retry.
- **Smarter Save As defaults**: extension suggested from the buffer language, relevant filter moved to the top, broader language filter list.
- **IntelliJ-inspired visual polish** with Sublime-speed interaction, first-pass smoothing of chrome and controls.

## [1.8.4] - 2026-12-20

### Fixed

- **The window closes for real.** Destroying a dirty window relied on a Tauri window permission that was not granted, so "Discard and close" rejected silently and left the app open. Destroying now goes through a native `win_destroy` command (the permission is granted as a fallback), and the close sequence is a tested flow with a single in-flight close, bounded save and cleanup timeouts, and a guaranteed destroy after the prompt.

### Added

- Purposeful terminal-like motion: the active tab cursor settles in once, overlays, palette, menu, toasts, dock and sidebar enter from their edge with opacity and transform, and controls give quick press and hover feedback.
- Motion stops for reduced-motion preferences and power-save mode.

### Changed

- Text buttons inside dialogs and the compare toolbar size to their label instead of being squeezed into a square icon button.
- Tab close controls stay visible on touch screens, where there is no hover to reveal them.

## [1.8.3] - 2026-12-20

### Fixed

- **The window always closes.** With an unsaved tab, the close handler could wait forever on a save that failed or a cancelled dialog, leaving no way out but the process manager. Closing now saves, asks once if something cannot be saved, and then always closes.
- The three window buttons follow the desktop convention: round, with the close button turning red on hover.

## [1.8.2] - 2026-12-20

A dead-code and dead-control pass.

### Fixed

- Window controls in the browser preview are disabled with a reason instead of silently doing nothing.
- Converting a file's encoding uses the editor buffer, so unsaved edits are no longer replaced by the file on disk.
- The zoom-in chord also matches when the platform reports `=` with Shift held.
- The Markdown view switcher and the compare mode buttons no longer overlap their own labels.
- The explorer header uses real icons instead of text glyphs.
- The status bar branch no longer runs a git command whose result is discarded.

### Removed

- The never-emitted native menu events (`menu:command`, `menu:accelerators`) and the no-op menu bridge (`setRecent`, `setProfile`, `setKeybindings`, `accelerators`, `setMenuBar`, `setTheme`).

## [1.8.1] - 2026-12-19

A usability fix release for the Quiet Terminal interface.

### Fixed

- **Settings is reachable again**: `Ctrl+,`, the command palette and View › Settings… open it. The only entry point was removed in 1.8.0.
- **Focus mode can always be left**: Escape exits it, and entering it shows a hint.
- **Zoom shortcuts**: `Ctrl+=` / `Ctrl++`, `Ctrl+-` and `Ctrl+0` all resolve again, and Cmd works on macOS.
- **Shortcut matching**: arrow-key bindings match the browser event names, and Cmd is the same chord as Ctrl.
- **Overloaded shortcuts**: Duplicate Line uses `Ctrl+Shift+D` (Ctrl+D stays with select-next-occurrence) and Move Line uses `Alt+Up` / `Alt+Down`.
- **Highlight active line** follows its setting instead of always being on.
- **Replace All in files** asks for confirmation with the match and file counts.
- **Accessibility**: settings rows label their control, the command palette exposes combobox/listbox semantics, toggle buttons report their state, icon-only buttons have names, and the focus ring is 2px.

### Changed

- More air in the interface: 13px text, taller rows, headers and controls.
- The empty terminal is one line with one action.
- Removed the main menu style and minimal toolbar settings: neither changed behaviour any more.
- Removed 29 unused declarations; the web type check now reports unused code.

## [1.8.0] - 2026-12-19

Quiet Terminal: a new interface and a correctness pass over the native edges.

### Added

- A new interface world: monochrome surfaces with one signal colour, monospace interface type, hairline rules instead of boxes, square corners, no shadow and no motion. Light and dark themes share it.
- Chrome restructure: a labelled tool strip replaces the icon rail, the title bar is the tab strip, and the bottom panel reads as a drawer.
- The flint-and-spark symbol is the application mark on its own, without a background tile; every platform icon is regenerated from it.
- `PRODUCT.md` records the product truth, and `docs/roadmap.md` records the next-release plan.

### Changed

- Muted interface text was retuned to keep the 4.5:1 contrast floor in both themes.
- File-type icons are monochrome by default; the icon theme setting still offers the other sets.
- One home per action: the title bar no longer repeats menu and palette actions, the terminal keeps a single new-session control, and the explorer header only shows its controls when a folder is open.
- The explorer with no folder shows recent files and workspaces instead of an empty tree.
- The mint accent of the retired theme migrates to the new default ember; a deliberately chosen accent is kept.
- `docs/architecture.md` now describes the real PTY terminal, and `docs/keyboard-shortcuts.md` matches the registered shortcuts (bookmarks on `Alt+F2`, date/time on `Ctrl+Alt+D`).

### Fixed

- The terminal sends xterm's fitted size to the PTY, so full-screen programs get the right window.
- Deleting or renaming a symbolic link acts on the link, never on the tree it points to.
- Native panics are written to `logs/flintqode.log` before a release build aborts.
- A corrupt settings, session or recent file is kept as `.corrupt-<stamp>` instead of being overwritten by the next save.
- The run process tree is stopped when the application exits.
- Rename Symbol and code actions apply the language server's text edits instead of only jumping to the first one.

## [1.7.0] - 2026-12-03

### Removed

- Extensions marketplace, plugin runtime, Extensions sidebar view and plugin settings. The editor keeps its file, editor and workflow tools and the interface stops advertising a marketplace that does not exist.
- Character map panel, macro commands, the second sound set and the second sound theme. One built-in sound set remains, off by default.

### Changed

- The interface ships in English only; the four half-translated catalogs are gone, and the language settings are no longer offered.

### Fixed

- **Tab now accepts the open completion.** Before, Tab always indented and Enter accepted, so typing a suggestion and pressing Tab silently indented instead of accepting.
- **Bookmarks moved off an overloaded shortcut.** `F2` was claimed by both Rename Symbol and Next Bookmark; bookmarks now use `Alt+F2` and `Alt+Shift+F2`.
- **Transpose moved off an overloaded shortcut.** `Ctrl+T` was claimed by both Workspace Symbols and Transpose Characters; the unadvertised transpose binding was removed.
- **Trim trailing whitespace now edits the buffer** before the save flush, so the file on disk and the editor buffer cannot disagree.

### Security

- The plugin runtime (which could run editor code with full bridge access) is no longer installed or executed.

### Not changed

- Run File still only saves, then runs. It never stops an active process.

## [1.6.2] - 2026-11-29

### Fixed

- Hamburger menu rows are real buttons and use the configured editor profile. Value-taking Format commands now open concrete submenus, so those rows no longer do nothing, and a duplicate separator id was corrected.
- Arrow, Page Up and Page Down autorepeat stops when the physical key is released, including repeats already queued by a slow webview. Focus loss and hiding the window also stop them.
- The title bar and welcome view use the canonical `64x64.png` mark at an exact 18 px. The website screenshots were corrected to the same mark.
- The minimap redraws from editor document and viewport activity instead of a 120 ms polling timer.

### Security

- A project's `.flintqode.json` can no longer choose programs, arguments or working directories until that folder is trusted in the current session; only key bindings remain available before trust. Native language-server configuration rejects relative and project-contained commands.
- In-app updates accept only exact HTTPS GitHub release URLs and a managed temporary `.deb`, install only that managed path, and require `pkexec` with no silent fallback.
- Compiled Run File binaries are reserved atomically in an owner-only directory, so a pre-placed symlink in the shared temp folder cannot redirect the compiler or the run step.
- Markdown HTML export uses the same DOMPurify path as the preview, and file names are escaped. `git blame` separates paths with `--` and branch renames are validated.
- Website download links are checked against the project's release URL prefix, JSON-derived tooltip text is inserted with `textContent`, and security headers are provided for hosts that support them.
- Tauri CSP adds `base-uri 'none'`, `form-action 'none'` and `frame-ancestors 'none'`.

### Changed

- Updated `esbuild` to `^0.28.2`. `npm audit` reports 0 vulnerabilities and the JavaScript tree has no duplicate packages. Cargo's multiple crate versions are transitive Tauri/GTK/tooling artifacts and were left alone.

### Not changed

- Run File still only saves, then runs. It never stops an active process.

## [1.6.1] - 2026-11-29

### Changed

- Flattened the native interface. Surfaces are solid, borders are one pixel, and glass, gradients, soft shadows and interface motion are no longer part of the UI. The CodeMirror caret still blinks.
- Older appearance settings no longer bring decorative effects back after an upgrade. Accent colour, density, UI scale, toolbar mode and syntax theme continue to work.
- Removed the appearance controls for corner radius, glass, gradient, shadows, animation and tab shape.
- Updated app, website and translated copy to say “code editor” consistently.

## [1.6.0] - 2026-11-27

### Added

- Path commands: copy the active file's absolute path, copy its path relative to the open workspace, and reveal the file in the file manager.
- Workspace recall: recent workspace folders appear in the command palette, and “Reopen last workspace” brings back the most recent one.
- Selection commands: expand the selection to a word or a line, and select every match of the word under the caret.
- Two opt-in save settings: save all changed files before Run File, and save the active file when the window loses focus. Both stay off until you enable them.

### Changed

- Opening a workspace records the folder in settings. Recent workspaces whose folders no longer exist are dropped at startup.

## [1.5.2] - 2026-11-27

### Fixed

- **Typing with the Markdown preview open no longer parses on every keystroke.** Parsing runs only while the preview is visible and waits 180 ms after the last edit. The previous HTML stays visible while the new render is prepared.
- **Split editors no longer replace the peer's whole state.** A document edit sends one change list to the peer; selection-only transactions do no peer work.
- **Tab switching does less repeated work.** Returning to a tab reapplies diagnostics to the recreated editor, the git gutter waits for a pause before its first diff, and teardown skips `updateTab` when the text and cursor are unchanged.
- **Cursor, zoom and shortcut handling are quieter.** Unchanged status patches emit no notifications, and shortcuts resolve through a cached map indexed by normalized chord.
- **Search and Explorer stay responsive on large projects.** Search renders 200 hits at a time with a “More” control. Explorer computes one lowercase needle per query and caches each entry's lowercase name.
- **Startup batches file checks.** Recent files and restored tabs share one `fs.existsMany` call, and the session is loaded once for both restore and crash recovery.
- **Superseded searches are cancelled.** The renderer sends a generation token; the native scan checks it inside the worker loop and stops before serializing stale matches.
- **More file and store commands run off the Tauri main thread.** Stats, existence checks, reads and writes, folder operations, settings, recent files, plugin listing and error logging use blocking workers. Text reads keep the existing 24 MB cap.

### Changed

- Rewrote user-facing copy across the app, website, release notes and documentation. Wording is now concrete and keeps the no-telemetry claim separate from opt-in update checks.
- Updated all four locale catalogs to match the revised English strings, including update strings that were still untranslated. The About dialog now lists the current SolidJS renderer stack.

### Added

- Regression suites for editor/tab work (`tests/performanceEditor.test.mts`), search/Explorer limits (`tests/performanceSearch.test.mts`) and startup/native threading (`tests/performanceNative.test.mts`). The existing line-length setting and reactive Problems filtering remain unchanged.

## [1.5.1] - 2026-11-26

### Fixed

- **Typing in large HTML, Markdown and code files no longer freezes the window.** The editor stops copying the entire document on every character, writes the tab content back on a short debounce instead of per keystroke, and no longer bumps the global store version when a tab is already dirty.
- **Switching tabs no longer copies one file's text into another.** The content-sync effect ignores the outgoing editor while a tab switch recreates the view, so the teardown cannot flush the incoming file into the previous tab.
- **The git gutter no longer launches a native `git diff` for every keystroke.** Diffs are debounced by 600 ms, replies from an older request are discarded, and the process runs off the main thread.
- **Open File lists files again.** An "All Files" (`*`) filter is passed to the native picker as no filter instead of as an extension, which some Linux dialogs interpreted as "folders only".
- Language servers receive `didOpen` once per document instead of a full-text copy on every pause, and the diagnostics dedupe key no longer contains the whole document.

### Changed

- File read/write/search/listing, git history and diff commands, settings and session persistence, and terminal/shell launching now run on blocking worker threads instead of the Tauri main thread.
- No-op store updates (same state object) skip listeners and reactive version bumps, cutting effect churn during typing.
- Added regression tests for tab-switch content isolation, no-op dirty flags, LSP `didOpen`, the All Files filter and the diagnostics dedupe key, plus an HTML keystroke fixture in the performance baseline.

## [1.5.0] - 2026-11-25

### Added

- **Optional line-length diagnostics.** The 120-character warning is now a setting, off by default, with a configurable limit and per-language overrides. Problems can be filtered by severity without rescanning the document.
- Terminal sessions survive hiding the panel by default; `terminal.closeOnPanelHide` restores the old close-on-hide behaviour. Closing one tab kills only that shell, and app exit stops every PTY.
- A generated update manifest on GitHub Pages with exact tag-qualified URLs and SHA-256 digests. The website and the in-app updater read it first and fall back to GitHub's release API.
- ADR 0006 records the decision not to add a Java or C++ runtime, the Rust/CodeMirror/SolidJS ownership boundaries, and the profiling gate for any future native addition.
- The release pipeline builds installers only from `v*` tags, runs the full frontend gate on every push, and wires optional Apple and Windows signing secrets into the tagged build.

### Changed

- Editor statistics use incremental deltas after edits instead of recounting the whole document; native search compiles glob patterns once, precomputes line starts and prepares replacements in parallel.
- Update checks, downloads and installs now verify GitHub's SHA-256 digest before install, retry transient failures with bounded backoff and remove partial downloads on failure.
- Text files are checked out with LF line endings on every platform via `.gitattributes`, so Prettier's format gate behaves identically on Windows, macOS and Linux.
- Documentation pages now have a `main` landmark; the static accessibility audit on the download page scores 1.0.

### Fixed

- Enabling the line-length limit reports only lines above the configured value, and disabling it removes those problems immediately.
- A manifest describing the previous release no longer breaks `npm run check` during the window between a version bump and publishing the new assets.

## [1.4.7] - 2026-11-24

### Fixed

- **Check for updates no longer freezes the app.** Release checks, downloads and installs now run in bounded background tasks instead of on the webview's event loop, with timeouts for slow connections. Confirmation uses the existing in-app dialog rather than a blocking browser prompt, and the button shows the current step.
- An update is only offered when the published tag is actually newer than the running version.
- **Removed the "Line is longer than 120 characters" problem.** It was always on, could not be disabled and came back after every edit. Syntax, JSON, Java, TODO/FIXME, trailing whitespace, indentation and end-of-file diagnostics are unchanged.
- **The integrated terminal opens once, in the workspace.** Closing and reopening the panel no longer starts a shell in the filesystem root or home directory first; a single PTY is created with the live workspace/project folder as its working directory.

### Changed

- Performance review confirmed that the native hot paths (file IO, search, PTY, LSP, Git, process supervision) are already Rust with Rayon and dedicated threads. Adding a Java or C++ runtime would add packaging and a second bridge without removing the remaining renderer work, which belongs to CodeMirror and SolidJS. No new language runtime was added.
- The website has a dedicated Stats tab with visitors, clones and installer downloads refreshed from GitHub.

## [1.4.6] - 2026-11-24

### Added

- A VS Code-style Extensions view: browse a bundled marketplace, search by name, publisher or category, open details, and Install, Uninstall, Enable or Disable with one click.
- Install a plugin from a local `.js` or `.json` file straight from the Extensions view; plugin folders use the existing `plugin.js` + `plugin.json` layout.
- Power save mode. It disables glass, gradients, shadows, animations and backdrop effects, pauses minimap polling and stretches session/zoom/LSP/diagnostic background work while keeping the stored appearance preferences intact. Toggle it from Settings, the View menu, or the `View: Toggle power save mode` command.
- Interface scale (85–125%) and a minimal toolbar option for a quieter window.
- Per-token code colours: override keywords, strings, comments, numbers, functions, types, variables and more without changing the editor background. Each token starts on “Auto” and follows the selected syntax theme.

### Changed

- Flatter shell: one hairline under the title bar, consistent tab shapes, unified window controls, and lighter borders and shadows across the rail, dock, dialogs and status bar.
- Removed duplicate chrome: redundant title-bar actions, duplicated menu entries, the Problems/Run icons in the activity rail, and the overlapping terminal Interrupt button.
- The packed webview CSP now permits plugin scripts to run (`new Function`), so only install plugins from sources you trust. Plugin code runs in the renderer and can reach `window.api`; there is no plugin sandbox.
- The browser preview reports the current version and can install extensions into an in-memory catalog.

### Fixed

- The glass opacity slider now writes a real CSS custom property instead of being inert.
- Pill tabs no longer combine a full-radius chip with a straight accent line.
- Plugin reload after install or uninstall now refreshes both the filesystem cache and the command registry.

## [1.4.5] - 2026-11-24

### Added

- Complete SolidJS 2 renderer: fine-grained signals, compiled JSX, Vite 8 and a smaller runtime.
- Aurora Slate design system with a polished dark and light interface, refreshed dialogs, menus, panels and command palette.
- New website screenshots captured from the SolidJS 2 interface, and documentation updated for the final stack.
- ADR 0005 records the SolidJS 2 decision and the preserved native contract.

### Changed

- Node.js 22.12 or newer is required to build from source; CI now uses Node 22.12.
- The renderer uses `@solidjs/web` for JSX types and rendering, while `bridge.ts` and the Rust backend remain unchanged.
- The status bar reads active-tab metadata directly; editor measurements stay in the status store.

### Fixed

- Eliminated Solid 2 effect/write diagnostics in the menu, editor and status bar.
- Corrected the v1.4.5 release notes, download links and OS installer messaging across the website.

### Editor, installer and interface work in 1.4.5

#### Added

- Full editor typography and colour customisation: font family, size, weight, style, line height, letter spacing, ligatures and text, background, caret and selection colours. The changes are live and saved automatically.
- A real three-button Save / Discard / Cancel dialog for unsaved tabs.
- Crash-safe atomic writes for every file, including project-wide replace.
- A visible build number (the commit count) and commit hash in the About dialog and website.
- macOS installer in the CI matrix and on the download page.
- MIT licence throughout the project and website.

#### Changed

- The project is now FlintQode (previously OpenNotes). Existing settings, sessions, macros and `.opennotes.json` project files are migrated automatically.
- Running a file now saves the buffer first, adopts the language of the saved name and reports backend errors in the Run panel.
- `F5` runs the current file; Insert Date/Time moved to `Ctrl+Alt+D`; `Shift+F5` stops the run.
- Settings are loaded defensively and saved with a single debounced write.
- Window maximize and restore now follow the native resize event instead of a 500 ms poll.
- The Rust watcher emits the path the renderer subscribed with, so external changes are detected reliably.

#### Fixed

- `fs_read_file` returns an error instead of a silent empty payload.
- `fs_write_file` and `fs_write_text_file` use atomic temp-file-then-rename writes.
- `fs_rename` and `fs_copy_file` canonicalize their paths.
- Windows paths with spaces are quoted in `shell_open_terminal`.
- `shell_run` reports spawn failures.
- Project search uses `VecDeque` and guards against data loss when replacing.
- Markdown preview never falls back to unsanitised HTML.
- `window.open` uses `noopener,noreferrer`.
- Plugin activation logs at debug level.
- TypeScript pinned to 5.9 so unit tests run on a clean install.
- The 1.75 MB JavaScript bundle is split into domain chunks.

## [1.3.0] - 2026-11-22

### Added

- Git integration: status bar branch, diff gutter markers, blame, commit, stage, rename branch.
- Multi-root workspace: open extra folders as workspace roots.
- LSP: signature help, hover docs, rename symbol, code actions, workspace symbols.
- Export active file to standalone HTML.
- Terminal tabs (multiple PTY sessions per tab, close, rename).
- Rust PTY-backed terminal (real interactive programs, resize support).
- Overwrite mode and scroll-past-end toggles, column selection mode.
- Line transpose, UUID/timestamp generation, ROT13 and case conversion, etc.
- User-installable themes (dashboard) — editor colour palette.

## [1.2.0] - 2026-11-21

### Added

- Safer child-process termination (liveness-checked, no raw negative-PID signals).
- Strict Content Security Policy in the webview.
- External file-change dialog (Reload / Keep / Compare) instead of a toast.
- Version sync script (`scripts/sync-version.mjs`) with `VERSION` as single source of truth.
- macOS builds in the CI matrix.
- Platform-aware download button on the website.

### Changed

- LSP client now only advertises implemented capabilities.
- File watchers are cleaned up reliably (no leaks on tab close).
- Binary detection uses a density threshold instead of a single null byte.
- Truncated files can no longer be saved (data-loss guard).
- Tab IDs use `crypto.randomUUID()`.
- Path canonicalization avoids case-sensitivity bugs.
- Plugin evaluation no longer exposes `window` to plugins.

### Fixed

- Window control buttons (minimize / maximize / close) now use native Rust commands.
- Large-file banner notes that saving is disabled.

## [2.0.0] - 2026-11-20

### Added

- **Native shell with Tauri 2.** The Electron runtime is gone; the
  application is now a small Rust process plus the system webview. The
  interface, the commands, the editors and the tests are unchanged.
- `src-tauri/` — the Rust side: window creation, the typed command surface,
  the file system, project search, the language server host, the terminal
  shell, the runners, the settings/session/recent store and the plugins.
- `src/renderer/src/bridge.ts` — implements the old `window.api` contract on
  top of `invoke()` and `listen()`, so the renderer does not know which
  shell it runs in.
- `src/shared/api.ts` — the typed `window.api` contract, shared by the
  bridge and the renderer.
- `docs/adr/0004-tauri-instead-of-electron.md` — the decision record.

### Changed

- The window is still undecorated and drawn by the application; the title
  bar drag regions use `data-tauri-drag-region`.
- The native menu bar was dropped. The in-app hamburger menu and the command
  palette own every action; `api.menu.*` stays successful but does nothing.
- The unit-test loader uses `module.register()` with TypeScript
  `transpileModule`, so it runs on Node 20.
- Modernised defaults: system theme, `intellij-light` syntax theme, flat
  light/dark palettes, underline tabs, no glass/gradient/shadows.

### Removed

- The Electron main process (`src/main/`), the preload (`src/preload/`),
  `launcher/`, `CMakeLists.txt`, `electron.vite.config.ts`,
  `electron-builder.local.json` and the Electron test harnesses.

## [1.1.0] - 2026-11-21

### Fixed

- **Window close button** now reliably closes the window; added a guard so the
  control never fails silently when the webview handle is unavailable.
- **Theme switching** applies immediately to the whole window (frame, title
  bar and editor) when you change it in Settings.
- Window controls show the right glyph and state after maximise/restore.

### Added

- GitHub Pages website with download links, glass effects and animations.

## [Unreleased]

### Removed

- **Obsidian-style vault features** (vault index, wikilinks, backlinks, tags,
  graph, frontmatter, heading extraction, daily notes).
- **LibreOffice Writer / Word features** (WYSIWYG `Tiptap`, `.docx`/`.rtf`/`.odt`
  conversion via `mammoth`/`docx`/`jszip`, print / PDF export).
- **Locale trim**: `fr`, `ja`, `pt-BR`, `ar` removed; kept `en`, `de`, `es`, `ru`,
  `zh-CN`. All translations, settings, native menu and tests updated.
- **Unused modules / deps**: `core/vault.ts`, `core/wikilinks.ts`,
  `core/richText.ts`, `core/frontmatter.ts`, `RichTextEditor`/`RichToolbar`,
  `BacklinksPanel`/`TagPanel`/`GraphView`/`SearchPanel`, `main/docs/`,
  16 `@tiptap/*`, `docx`, `jszip`, `mammoth`, `tests/frontmatter.test.mts`.
- **Build packaging** (`build.files`) reduced to `out/**/*`, `package.json`,
  `node_modules/iconv-lite/**/*`, `node_modules/safer-buffer/**/*`; `npm install`
  dropped 81 packages.

### Added

- **Five-language interface** (`en`, `de`, `es`, `ru`, `zh-CN`) — `npm run i18n:check` green (537/537 × 4).
- Leaner `EditorPane` (`MarkdownPreview` plain `marked` + DOMPurify,
  `OutlinePanel` local `extractHeadings`, `FileTree` no `vaultRoot`),
  real working buttons (`file.open`, `commandPalette`, `quickSwitcher`).
  - The English catalogue (`src/shared/i18n/en.ts`) is the source of truth.
  - The other languages are plain JSON files in `src/shared/i18n/locales/`.
  - A key that is not translated yet falls back to English, so a half finished
    translation never breaks the application.
  - `npm run i18n:check` proves that every language file matches the English
    catalogue; `npm run i18n:coverage` shows how much is translated.
- Every dialog of the application keeps the keyboard focus inside it, closes
  with the escape key and gives the focus back to the control that opened it.
- The keyboard focus is visible everywhere, and the animations are switched
  off when the system asks for less movement.
- A unit test suite that runs the pure logic of the application without a
  window: `npm run test:unit`.
- A formatter with the settings of the project: `npm run format`.

### Changed

- The native menu is written in the language of the interface and is rebuilt
  when the language changes.
- Every window of the application is created by the same factory, so a second
  window looks exactly like the first one.
- The language servers of a project are now also found when the project
  folder is not named in the settings, but can be derived from the open file.
- The list of the tabs scrolls when there are more tabs than the window can
  show; the button that opens a new file always stays visible.
- The tabs can be walked through with the arrow keys (`Alt` with the arrow
  keys switches the tab from anywhere in the window).
- A jump to a line puts the line into the middle of the window.
- The shortcut of a command is a real shortcut now: the keys that only the
  commands declare (`F12`, `Shift+F12`, `Ctrl+`` `, `Ctrl+Shift+T`) work.
- The shortcut of the user wins over the accelerator of the native menu: the
  menu gives up its accelerator for a command that the user has bound.
- A key is never handled twice: the editor, the native menu and the window
  take turns, and only the first one that handles a key acts.

### Fixed

- A `[[wikilink]]` inside a code block is an example and no longer counted
  as a link of the vault.
- The message of a plugin (`ctx.toast(...)`) is shown again.
- A plugin that cannot be activated no longer leaves its commands behind.
- A plugin may use `export default { … }`, the syntax of the documentation.
- `Ctrl++` can be used as a shortcut (the plus key).
- `Alt` with the arrow keys switches the tab, even without `Ctrl`.
- `Ctrl+Shift+F` belongs to the search in files; the distraction free mode
  moved to `Ctrl+Alt+F`.
- The colour of the window follows the theme again; the call to the removed
  native overlay is gone.
- The launcher starts the packaged application (the process is called
  _FlintQode_ in the task manager) and opens no console window.

## [1.0.0] - 2026-10-19

The first public release.

### Added

- A text editor for code, plain text and Markdown with 129 languages,
  50 colour themes, code folding, a minimap and a find panel.
- Rich text editing for Word (`.docx`), OpenDocument (`.odt`), RTF, HTML and
  CSV, with printing and PDF export.
- Vaults: folders of notes with `[[wikilinks]]`, backlinks, tags, a heading
  outline, a graph and daily notes.
- An integrated terminal, a run panel and 35+ file icon themes.
- Language servers: go to definition, find references, the diagnostics of the
  server in the problems panel.
- A project wide search with regular expressions and a replace in every file.
- A command palette, a quick switcher and a main menu that is drawn by the
  application.
- 18 sound themes that are synthesised in the browser — no audio files are
  shipped.
- A native launcher, so the application can be started with a double click.
