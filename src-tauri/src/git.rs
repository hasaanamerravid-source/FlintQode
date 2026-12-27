//! Minimal Git integration: branch display and diff gutter markers.
//!
//! Everything shells out to `git`; there is no third-party Rust crate to add.

use std::path::Path;
use std::process::Stdio;

use serde::Serialize;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Create a git command that never opens a console window on Windows, never
/// prompts for credentials and never starts a pager.
fn git_command() -> std::process::Command {
    let mut command = std::process::Command::new("git");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_PAGER", "cat")
        .args(["-c", "core.quotepath=off"]);
    command
}

/// The top level of the repository that contains `path`, not the folder of the
/// file. Git paths in status/diff output are relative to this directory.
fn repo_root(path: &str) -> String {
    let candidate = if Path::new(path).is_dir() {
        path
    } else {
        Path::new(path)
            .parent()
            .and_then(|parent| parent.to_str())
            .filter(|value| !value.is_empty())
            .unwrap_or(".")
    };
    git_run(candidate, &["rev-parse", "--show-toplevel"])
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| candidate.to_string())
}

/// A pathspec relative to the repository root, so git does not reject an
/// absolute path that it considers outside the repository.
fn relative_to(root: &str, path: &str) -> String {
    Path::new(path)
        .strip_prefix(root)
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|_| path.to_string())
}

fn git_run(cwd: &str, args: &[&str]) -> Option<String> {
    let output = git_command().args(args).current_dir(cwd).output().ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusFile {
    pub path: String,
    pub status: String,
    pub additions: u32,
    pub deletions: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepoStatus {
    pub branch: String,
    pub dirty: bool,
    pub files: Vec<GitStatusFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub repo_root: String,
    pub status: Option<GitRepoStatus>,
}

#[tauri::command]
pub async fn git_status(path: String) -> Result<GitStatus, String> {
    tauri::async_runtime::spawn_blocking(move || git_status_blocking(&path))
        .await
        .map_err(|error| error.to_string())?
}

/// `git status` launches three processes and scans the whole repository. It
/// must not run on the main thread of the webview.
fn git_status_blocking(path: &str) -> Result<GitStatus, String> {
    let root = repo_root(path);
    let inside = git_run(&root, &["rev-parse", "--is-inside-work-tree"])
        .is_some_and(|value| value == "true");
    // `symbolic-ref` also works in a repository without commits, where
    // `rev-parse --abbrev-ref HEAD` fails. Detached HEAD has no symbolic ref,
    // so fall back to git's "HEAD".
    let branch = git_run(&root, &["symbolic-ref", "--short", "-q", "HEAD"])
        .or_else(|| git_run(&root, &["rev-parse", "--abbrev-ref", "HEAD"]))
        .unwrap_or_default();
    let mut status = GitRepoStatus {
        branch,
        dirty: false,
        files: Vec::new(),
    };

    // Show unstaged + staged changes. `-z` keeps paths verbatim (no quoting)
    // and separates records with NUL, so spaces, tabs and non-ASCII characters
    // survive. Porcelain v2 uses '.' for an unmodified side of XY.
    let status_text = git_run(
        &root,
        &["status", "--porcelain=v2", "-z", "--untracked-files=all"],
    )
    .unwrap_or_default();
    let mut records = status_text.split('\0');
    while let Some(record) = records.next() {
        if record.is_empty() {
            continue;
        }
        let (code, rel_path) = match record.as_bytes().first() {
            Some(b'1') => {
                let fields: Vec<&str> = record.splitn(9, ' ').collect();
                if fields.len() < 9 {
                    continue;
                }
                (fields[1].to_uppercase(), fields[8].to_string())
            }
            Some(b'2') => {
                let fields: Vec<&str> = record.splitn(10, ' ').collect();
                // A rename/copy record is followed by the original path.
                let _original = records.next();
                if fields.len() < 10 {
                    continue;
                }
                (fields[1].to_uppercase(), fields[9].to_string())
            }
            Some(b'u') => {
                let fields: Vec<&str> = record.splitn(11, ' ').collect();
                if fields.len() < 11 {
                    continue;
                }
                (fields[1].to_uppercase(), fields[10].to_string())
            }
            Some(b'?') => ("??".to_string(), record[2..].to_string()),
            _ => continue,
        };
        let rel_path = rel_path.trim_matches('"').to_string();
        if rel_path.is_empty() {
            continue;
        }
        status.dirty = true;
        status.files.push(GitStatusFile {
            path: rel_path,
            status: code,
            additions: 0,
            deletions: 0,
        });
    }

    // Line-level additions/deletions for the diff against HEAD (staged and
    // unstaged). `-z` puts the paths after NUL separators; a rename record has
    // an empty path field followed by the old and new paths.
    if let Some(diff) = git_run(&root, &["diff", "HEAD", "--numstat", "--unified=0", "-z"])
        .or_else(|| git_run(&root, &["diff", "--numstat", "--unified=0", "-z"]))
    {
        let mut fields = diff.split('\0');
        while let Some(record) = fields.next() {
            if record.is_empty() {
                continue;
            }
            let mut columns = record.splitn(3, '\t');
            let (Some(add), Some(del), Some(path_field)) =
                (columns.next(), columns.next(), columns.next())
            else {
                continue;
            };
            let path = if path_field.is_empty() {
                let _old = fields.next();
                fields.next().unwrap_or("")
            } else {
                path_field
            };
            if path.is_empty() {
                continue;
            }
            if let Some(entry) = status.files.iter_mut().find(|file| file.path == path) {
                entry.additions = add.parse().unwrap_or(0);
                entry.deletions = del.parse().unwrap_or(0);
            }
        }
    }

    Ok(GitStatus {
        repo_root: root,
        status: if inside { Some(status) } else { None },
    })
}

#[tauri::command]
pub async fn git_diff(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || git_diff_blocking(&path))
        .await
        .map_err(|error| error.to_string())?
}

/// A diff is a process launch. Keep it off the main thread so typing never
/// waits for git (the editor debounces these requests as well).
fn git_diff_blocking(path: &str) -> Result<String, String> {
    let root = repo_root(path);
    let rel = relative_to(&root, path);
    git_run(&root, &["diff", "HEAD", "--no-color", "--", &rel])
        .or_else(|| git_run(&root, &["diff", "--no-color", "--", &rel]))
        .ok_or_else(|| "No diff available".to_string())
}

/// The committed (HEAD) text of a file, or `None` when the file has no
/// committed version yet (an untracked file or a repository without commits).
/// The gutter needs this to diff the live buffer against HEAD instead of
/// against the last save on disk.
#[tauri::command]
pub async fn git_head_content(path: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || git_head_content_blocking(&path))
        .await
        .map_err(|error| error.to_string())?
}

fn git_head_content_blocking(path: &str) -> Result<Option<String>, String> {
    let root = repo_root(path);
    let inside = git_run(&root, &["rev-parse", "--is-inside-work-tree"])
        .is_some_and(|value| value == "true");
    if !inside {
        return Err("Not a git repository".to_string());
    }
    let rel = relative_to(&root, path);
    let spec = format!("HEAD:{rel}");
    let output = git_command()
        .args(["show", &spec])
        .current_dir(&root)
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        // An untracked file or an unborn HEAD has no committed version. The
        // caller uses an empty base, so every line shows as added.
        return Ok(None);
    }
    // Keep the exact bytes (including the final newline) so the line diff
    // stays aligned with the editor buffer.
    Ok(Some(String::from_utf8_lossy(&output.stdout).to_string()))
}

#[tauri::command]
pub async fn git_log(path: String, limit: u32) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || git_log_blocking(&path, limit))
        .await
        .map_err(|error| error.to_string())?
}

fn git_log_blocking(path: &str, limit: u32) -> Result<Vec<String>, String> {
    let root = repo_root(path);
    let limit = limit.clamp(1, 100);
    let log = git_run(
        &root,
        &[
            "log",
            "--no-color",
            "--pretty=format:%h %an %s",
            "-n",
            &limit.to_string(),
        ],
    )
    .ok_or_else(|| "No git history".to_string())?;
    Ok(log.lines().map(|line| line.to_string()).collect())
}

#[tauri::command]
pub async fn git_blame(path: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || git_blame_blocking(&path))
        .await
        .map_err(|error| error.to_string())?
}

fn git_blame_blocking(path: &str) -> Result<Vec<String>, String> {
    let root = repo_root(path);
    let rel = relative_to(&root, path);
    // `--` keeps a path that starts with a dash from becoming a git option.
    let blame = git_run(&root, &["blame", "--line-porcelain", "--", &rel])
        .ok_or_else(|| "Could not blame file".to_string())?;
    // One entry per final line: "<line>\t<commit>\t<author>\t<summary>".
    // `--line-porcelain` repeats the metadata for every line, separated by a
    // tab-prefixed content line.
    let mut out: Vec<String> = Vec::new();
    let mut commit = String::new();
    let mut author = String::new();
    let mut summary = String::new();
    let mut line_number = 0usize;
    for line in blame.lines() {
        let header: Vec<&str> = line.split(' ').collect();
        if header.len() >= 4
            && header[0].len() == 40
            && header[0]
                .chars()
                .all(|character| character.is_ascii_hexdigit())
        {
            commit = header[0][..8].to_string();
            line_number = header[2].parse().unwrap_or(line_number);
            author.clear();
            summary.clear();
            continue;
        }
        if let Some(value) = line.strip_prefix("author ") {
            author = value.to_string();
        } else if let Some(value) = line.strip_prefix("summary ") {
            summary = value.to_string();
        } else if line.starts_with('\t') {
            out.push(format!("{line_number}\t{commit}\t{author}\t{summary}"));
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn git_commit(cwd: String, message: String) -> Result<String, String> {
    if message.trim().is_empty() {
        return Err("A commit message is required".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        run_git_output(&cwd, &["commit", "-m", &message], true)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn git_stage(cwd: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run_git_output(&cwd, &["add", "."], false))
        .await
        .map_err(|error| error.to_string())?
}

/** Reject names git would treat as an option or an invalid ref. */
fn valid_branch_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('-')
        && !name.starts_with('/')
        && !name.starts_with('.')
        && !name.ends_with('/')
        && !name.ends_with('.')
        && !name.ends_with(".lock")
        && !name.contains("..")
        && !name.contains("@{")
        && !name.contains("//")
        && !name.contains(char::is_whitespace)
        && !name
            .split('/')
            .any(|component| component.is_empty() || component.starts_with('.'))
        && !name.chars().any(|c| {
            c.is_control() || matches!(c, '~' | '^' | ':' | '?' | '*' | '[' | ']' | '\\' | '\u{7f}')
        })
}

#[tauri::command]
pub async fn git_branch_rename(cwd: String, name: String) -> Result<String, String> {
    if !valid_branch_name(&name) {
        return Err("That branch name is not valid".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        run_git_output(&cwd, &["branch", "-m", &name], false)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn run_git_output(cwd: &str, args: &[&str], null_stdin: bool) -> Result<String, String> {
    let root = repo_root(cwd);
    let mut command = git_command();
    command.args(args).current_dir(&root);
    if null_stdin {
        command.stdin(Stdio::null());
    }
    let output = command.output().map_err(|error| error.to_string())?;
    if !output.status.success() {
        // `git commit` with nothing to commit prints the explanation on
        // stdout, with an empty stderr.
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let message = if !stderr.is_empty() {
            stderr
        } else if !stdout.is_empty() {
            stdout
        } else {
            format!("git {} failed", args.first().copied().unwrap_or("command"))
        };
        return Err(message);
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[cfg(test)]
mod tests {
    use super::valid_branch_name;

    #[test]
    fn branch_names_cannot_be_git_options_or_bad_refs() {
        assert!(valid_branch_name("feature/parser-fix"));
        assert!(!valid_branch_name("-D"));
        assert!(!valid_branch_name("feature..old"));
        assert!(!valid_branch_name("has space"));
        assert!(!valid_branch_name("bad~name"));
        assert!(!valid_branch_name(""));
        assert!(!valid_branch_name(".hidden"));
        assert!(!valid_branch_name("feature/.hidden"));
        assert!(!valid_branch_name("feature@{1}"));
        assert!(!valid_branch_name("release.lock"));
        assert!(!valid_branch_name("double//slash"));
        assert!(!valid_branch_name("bad[name]"));
    }
}
