//! FlintQode - the native shell.
//!
//! The React application talks to this process through the commands below.
//! Every command is registered here, the state of the services (watchers,
//! terminal, runner and language servers) lives next to it.

mod fs;
mod git;
mod lsp;
mod process;
mod run;
mod search;
mod shell;
mod store;
mod terminal;
mod updater;

use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// Files that were passed on the command line before the webview was ready.
/// The renderer picks them up with `open_files_pending` after it mounted.
#[derive(Default)]
pub struct OpenFiles(pub Mutex<Vec<String>>);

static WINDOW_COUNTER: AtomicUsize = AtomicUsize::new(1);

#[tauri::command]
fn open_files_pending(state: tauri::State<'_, OpenFiles>) -> Vec<String> {
    state
        .0
        .lock()
        .map(|mut files| std::mem::take(&mut *files))
        .unwrap_or_default()
}

#[tauri::command]
fn win_minimize(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|error| error.to_string())
}

#[tauri::command]
fn win_toggle_maximize(window: tauri::WebviewWindow) -> Result<(), String> {
    let maximized = window.is_maximized().unwrap_or(false);
    if maximized {
        window.unmaximize().map_err(|error| error.to_string())
    } else {
        window.maximize().map_err(|error| error.to_string())
    }
}

#[tauri::command]
fn win_close(window: tauri::WebviewWindow) -> Result<(), String> {
    window.close().map_err(|error| error.to_string())
}

/// Destroy the window from the native side. The renderer calls this only
/// after the unsaved-changes prompt is settled; unlike the webview `destroy()`
/// API it needs no extra capability grant, so a close can never be blocked by
/// missing permissions.
#[tauri::command]
fn win_destroy(window: tauri::WebviewWindow) -> Result<(), String> {
    window.destroy().map_err(|error| error.to_string())
}

#[tauri::command]
fn win_is_maximized(window: tauri::WebviewWindow) -> Result<bool, String> {
    window.is_maximized().map_err(|error| error.to_string())
}

#[tauri::command]
fn win_new_window(app: tauri::AppHandle) -> Result<bool, String> {
    let index = WINDOW_COUNTER.fetch_add(1, Ordering::SeqCst) + 1;
    let label = format!("main-{index}");
    let builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("FlintQode")
        .inner_size(1240.0, 820.0)
        .min_inner_size(720.0, 480.0)
        .center();
    #[cfg(target_os = "macos")]
    let builder = builder
        .decorations(true)
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.decorations(false);
    let window = builder.build().map_err(|error| error.to_string())?;
    window.show().map_err(|error| error.to_string())?;
    Ok(true)
}

fn files_from_arguments(arguments: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut files = Vec::new();
    let mut after_separator = false;
    for argument in arguments.into_iter().skip(1) {
        if argument == "--" {
            after_separator = true;
            continue;
        }
        if !after_separator && argument.starts_with('-') {
            continue;
        }
        if let Some(file) = normalize_argument(argument) {
            files.push(file);
        }
    }
    files
}

/// Files passed on the command line. `--` ends option parsing so a file whose
/// name begins with a dash can still be opened.
fn command_line_files() -> Vec<String> {
    files_from_arguments(std::env::args())
}

fn normalize_argument(argument: String) -> Option<String> {
    if !Path::new(&argument).is_file() {
        return None;
    }
    Some(
        std::fs::canonicalize(&argument)
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or(argument),
    )
}

/// Queue files for the renderer and tell a window that is already running.
fn emit_open_files(app: &tauri::AppHandle, files: Vec<String>) {
    if files.is_empty() {
        return;
    }
    let state = app.state::<OpenFiles>();
    if let Ok(mut queue) = state.0.lock() {
        queue.extend(files.clone());
    }
    let _ = app.emit("flintqode:open-files", files);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        // Must be the first plugin: a second launch focuses the running window
        // and hands its file arguments to the existing process.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            emit_open_files(app, files_from_arguments(argv));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(OpenFiles::default())
        .manage(fs::Watchers::default())
        .manage(terminal::TerminalState::default())
        .manage(run::RunState::default())
        .manage(lsp::LspState::default())
        .invoke_handler(tauri::generate_handler![
            store::app_info,
            store::settings_load,
            store::settings_save,
            store::session_load,
            store::session_save,
            store::recent_list,
            store::recent_add,
            store::recent_clear,
            store::report_error,
            fs::fs_read_file,
            fs::fs_write_file,
            fs::fs_read_dir,
            fs::fs_list_recursive,
            fs::fs_stat,
            fs::fs_exists,
            fs::fs_exists_many,
            git::git_status,
            git::git_diff,
            git::git_head_content,
            git::git_log,
            git::git_blame,
            git::git_commit,
            git::git_stage,
            git::git_branch_rename,
            fs::fs_make_dir,
            fs::fs_remove,
            fs::fs_rename,
            fs::fs_copy_file,
            fs::fs_show_in_folder,
            fs::fs_read_text_file,
            fs::fs_write_text_file,
            fs::fs_search,
            fs::fs_replace_in_files,
            fs::fs_watch,
            fs::fs_unwatch,
            shell::shell_open_terminal,
            shell::shell_run,
            run::run_start,
            run::run_stop,
            terminal::terminal_start,
            terminal::terminal_write,
            terminal::terminal_interrupt,
            terminal::terminal_stop,
            terminal::terminal_resize,
            terminal::terminal_new,
            terminal::terminal_close,
            terminal::terminal_list,
            terminal::terminal_active,
            updater::app_check_update,
            updater::app_download_update,
            updater::app_install_update,
            lsp::lsp_start,
            lsp::lsp_did_open,
            lsp::lsp_did_change,
            lsp::lsp_did_close,
            lsp::lsp_request,
            lsp::lsp_stop,
            lsp::lsp_configure,
            win_new_window,
            win_minimize,
            win_toggle_maximize,
            win_close,
            win_destroy,
            win_is_maximized,
            open_files_pending,
        ])
        .setup(|app| {
            store::install_panic_hook(app.handle());
            let files = command_line_files();
            if !files.is_empty() {
                let state = app.state::<OpenFiles>();
                if let Ok(mut queue) = state.0.lock() {
                    queue.extend(files);
                };
            }
            Ok(())
        });

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building the FlintQode window");

    app.run(|app_handle, event| {
        // Finder (and other macOS apps) open files by sending an event to the
        // running application, not by starting it with arguments.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &event {
            let files: Vec<String> = urls
                .iter()
                .filter_map(|url| url.to_file_path().ok())
                .map(|path| path.to_string_lossy().to_string())
                .collect();
            emit_open_files(app_handle, files);
        }
        if let tauri::RunEvent::Exit = event {
            let state = app_handle.state::<lsp::LspState>();
            tauri::async_runtime::block_on(lsp::stop_all(&state));
            let state = app_handle.state::<terminal::TerminalState>();
            tauri::async_runtime::block_on(terminal::stop_all(&state));
            // A running program (and its children) must not outlive the app.
            let state = app_handle.state::<run::RunState>();
            tauri::async_runtime::block_on(run::stop_current(app_handle, &state));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::files_from_arguments;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT: AtomicU64 = AtomicU64::new(0);

    fn temp_file() -> PathBuf {
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "flintqode-cli-test-{}-{id}.txt",
            std::process::id()
        ));
        std::fs::write(&path, b"x").unwrap();
        path
    }

    #[test]
    fn command_line_files_skip_options_and_honour_the_separator() {
        let first = temp_file();
        let second = temp_file();
        let arguments = vec![
            "flintqode".to_string(),
            "--new-window".to_string(),
            first.to_string_lossy().to_string(),
            "--".to_string(),
            second.to_string_lossy().to_string(),
            "does-not-exist.txt".to_string(),
        ];
        let files = files_from_arguments(arguments);
        assert_eq!(files.len(), 2);
        assert!(files[0].ends_with(first.file_name().unwrap().to_str().unwrap()));
        assert!(files[1].ends_with(second.file_name().unwrap().to_str().unwrap()));
        let _ = std::fs::remove_file(first);
        let _ = std::fs::remove_file(second);
    }
}
