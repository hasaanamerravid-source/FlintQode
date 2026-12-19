# FlintQode roadmap

Working plan for the next releases, built from three audits of this repository
(renderer, native backend, history/ADRs) on 2026-12-19. It is a proposal, not a
promise: the release checklist records what actually ships.

Out of scope by decision: an extension/plugin marketplace that runs code, AI
assistant features, cloud sync or telemetry, and a return to decorative UI.
Data-only customisation (themes, keymaps) stays allowed.

## Landed for v1.8.1

- Settings access restored (menu, palette, `Ctrl+,`); focus mode leaves with
  Escape; zoom and arrow-key shortcut matching repaired; overloaded bindings
  resolved; highlight-active-line wired; Replace All confirms first.
- Accessibility labels on settings rows, the palette, toggles and icon buttons;
  a 2px focus ring.
- Density pass, dead settings removed, 29 unused declarations removed and
  enforced by the type check.

## Landed for v1.8.0 "Quiet Terminal"

### Interface

- A new visual world replacing Aurora Slate: monochrome surfaces with one
  signal colour, mono type for the interface, hairline rules instead of boxes,
  square corners, no shadow or motion. Both light and dark themes.
- Chrome restructure: the labelled tool strip replaces the icon rail, the title
  bar is the tab strip, and the bottom panel reads as a drawer.
- PRODUCT.md records the product truth the design work builds on.

### Bug fixes

- The terminal now sends xterm's fitted size to the PTY (full-screen programs
  work), and the docs describe the real PTY instead of the old pipe.
- Deleting or renaming a symlink acts on the link, never on its target.
- Native panics are written to `logs/flintqode.log` before the release build
  aborts.
- A corrupt `settings.json`/`session.json` is preserved as `.corrupt-<stamp>`
  instead of being silently overwritten.
- The run process tree is stopped when the app exits.
- LSP rename and code actions apply their text edits (previously they only
  jumped and toasted success).

## Next: v1.9 candidates

Ranked by value, fit with the ADRs and effort. Sizes: S (a day), M (a week),
L (a project).

| # | Feature | Why | Size |
| --- | --- | --- | --- |
| 1 | Explorer file operations: new file/folder, inline rename, delete to trash, duplicate, context menu | The bridge already has every command; the tree never calls them. Most expected missing feature in a file editor | M |
| 2 | Editor command completion: fold/unfold/fold all, toggle comment, insert line above/below, add cursor above/below, expose the 12 text transforms already implemented | Commands exist in CodeMirror or in `transforms.ts` but are unreachable from the palette or menu | S-M |
| 3 | LSP loop: format document/selection, `didSave`, apply server-initiated `workspace/applyEdit`, surface request errors, server status panel | The client is solid but only talks half a conversation | M |
| 4 | Real snippets: tab stops via `snippet()`/`snippetCompletion`, per-language snippet files | Placeholders currently land literally in the document | S |
| 5 | Terminal: reattach sessions after reload (`terminal_list`), login shell for the user's PATH, session cap | The PTY backend is done; the renderer under-uses it | S |
| 6 | Source control panel: changed files, per-file stage/unstage/discard, commit box, branch switch, history and blame view | Git is command-toast only today; `git_log`/`git_blame` have no UI | L |
| 7 | Search UX: honour `.gitignore`, replace preview, search history, search in selection | Search is bounded and fast; the panel is thin | M |
| 8 | Split view groups: two different documents side by side, move a tab between groups | Today a split duplicates the same file | M |
| 9 | Workspace trust: persist decisions, Restricted Mode banner, revoke UI | Trust is re-confirmed every launch today | S-M |
| 10 | Data safety: external-change check before overwrite, recycle-bin delete, per-file write errors in replace | Continues the save-conflict guard that just landed | M |
| 11 | Performance budget in CI | The baseline exists but `npm run check` never reads it; ADR 0006 asks for a profile before native work | S |
| 12 | Documentation truth gate: the shortcut table, the architecture terminal section and the audit script checked in CI | `docs/README.md` promises source-backed statements | S |

## Later

- **Cross-platform in-app updates** (Windows/macOS): the updater is Linux `.deb`
  only, while the website promises in-app updates. Needs signed artifacts first.
- **Signed and notarized releases** (Apple, Windows): prerequisite for updates
  that Trust can accept.
- **Per-window state isolation**: terminals, language servers, run state and
  search share static Rust state across windows.
- **Translated catalogues**: the runtime is ready; a language returns only with
  a complete, reviewed catalogue.
- **LSP completion and formatting client capabilities**, semantic tokens are
  declined by ADR 0002 unless a new ADR replaces it.

## Standing principles

- Every control changes behaviour or is deleted (the 1.7.0 truth pass).
- Smaller, complete features beat many partial ones.
- New native capability needs a profile and measurements first (ADR 0006).
- Plain JSON files, no database (ADR 0003).
