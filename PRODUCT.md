# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

People who edit code, Markdown notes and plain text on a desktop, on Windows,
macOS or Linux. They want Notepad's immediacy with a code editor's depth, and
they work offline on their own machine.

## Product Purpose

FlintQode is a native desktop code editor built with Tauri 2, Rust, SolidJS 2
and CodeMirror 6. It exists to be a fast, small, honest editor: one window that
opens instantly, edits text, understands code and Markdown, and never phones
home. Success means the editor feels native on every platform, the interface
never lies about what a control does, and no feature exists only as decoration.

## Positioning

A desktop editor whose whole native shell is Rust and whose UI is a thin
SolidJS layer over the system webview - no bundled browser or Node runtime -
so installers stay tiny, startup stays fast, and the app behaves like an
operating-system citizen rather than an Electron app.

## Operating Context

- Files are opened from disk, a folder, the command line, drag-drop or the
  clipboard; sessions and recent files are restored on the next launch.
- Projects are plain folders; `.flintqode.json` configures a project and is
  trusted only after confirmation.
- Language servers, shells and language runtimes are installed on the user's
  machine; FlintQode integrates them but bundles no general-purpose runtime
  (ADR 0006).
- Settings, session and recent files are human-readable JSON in the platform
  application-data folder (ADR 0003).
- The renderer also runs in a plain browser for interface work, without the
  native bridge.

## Capabilities and Constraints

- Editor: tabs, 136 language ids, syntax highlighting, folding, minimap,
  Markdown preview, find & replace, bookmarks, line tools, text transforms,
  compare documents, split view, session restore, encodings and line endings.
- Language servers: hand-written JSON-RPC client, one process per language
  group, diagnostics, definition, references (ADR 0002).
- Tools: integrated PTY terminal, run-file, git gutter and basic git commands,
  project-wide search and replace, command palette, integrated updater.
- Native shell: Tauri 2 with a narrow capability file; the webview has no
  Node.js access.
- Constraints: no telemetry and no cloud sync; extensions/plugin runtime were
  removed (1.7.0) because they executed unsandboxed code; the interface ships
  in English only until complete reviewed catalogues exist.

## Brand Commitments

The name FlintQode, the flint-and-spark mark (`src-tauri/icons/icon-source.png`),
and the tagline "a desktop code editor". Voice: plain, concrete, no hype.

## Evidence on Hand

Working application in this repository; documentation in `docs/`; the public
site in `docs/*.html`; ADRs in `docs/adr/`. No testimonials, customers,
benchmarks or pricing exist, and none may be invented.

## Product Principles

1. Truth in the interface: every control changes behaviour or is deleted.
2. Local first: the user's files and data stay on the user's machine.
3. Narrow bridge, strong native side: the OS work belongs to Rust.
4. Fast by default: small binary, quick start, bounded work on big inputs.
5. Subtraction over accumulation: fewer, complete features beat many partial ones.
