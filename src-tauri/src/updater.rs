//! In-app update helpers (Linux .deb today).
//!
//! The renderer asks for the latest release, downloads the matching asset and
//! installs it through the system package manager. Privilege escalation goes
//! through `pkexec` so the user gets a normal polkit prompt instead of a
//! broken `sudo` in a GUI.
//!
//! Every command is async: the actual work runs in `spawn_blocking` so a slow
//! network or a polkit prompt can never block the webview's event loop. The
//! published update manifest carries exact tag-qualified URLs and GitHub's
//! SHA-256 digests; the updater verifies that digest before install and only
//! falls back to the release API when the manifest cannot be fetched.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::process::Command;
use std::thread::sleep;
use std::time::Duration;
use url::Url;

const NETWORK_ATTEMPTS: u32 = 3;
const RETRY_BASE_MS: u64 = 250;
const UPDATE_MANIFEST_URL: &str =
    "https://hasaanamerravid-source.github.io/FlintQode/assets/data/update-manifest.json";
const RELEASE_API_URL: &str =
    "https://api.github.com/repos/hasaanamerravid-source/FlintQode/releases/latest";
/** Accept only exact HTTPS release URLs from this project. */
fn safe_update_url(url: &str) -> bool {
    let Ok(parsed) = Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "https" || parsed.host_str() != Some("github.com") {
        return false;
    }
    if parsed.username() != "" || parsed.password().is_some() {
        return false;
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return false;
    }
    let path = parsed.path();
    path.starts_with(RELEASE_PATH_PREFIX) && !path.contains("..")
}

const RELEASE_PATH_PREFIX: &str = "/hasaanamerravid-source/FlintQode/releases/download/";

/** Accept only the update file name inside the app's temp folder. */
fn safe_update_dest(dest: &str) -> bool {
    let path = Path::new(dest);
    if !path.is_absolute() {
        return false;
    }
    // The parent must be the real temp folder, not a folder whose name merely
    // starts with it and not a nested directory.
    let expected =
        std::fs::canonicalize(std::env::temp_dir()).unwrap_or_else(|_| std::env::temp_dir());
    let Some(parent) = path.parent() else {
        return false;
    };
    let parent = std::fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
    if parent != expected {
        return false;
    }
    // Never follow a symlink planted in the shared temp folder.
    if std::fs::symlink_metadata(path)
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return false;
    }
    let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
        return false;
    };
    name.starts_with("flintqode-update") && name.ends_with(".deb")
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub url: String,
    pub asset_name: String,
    pub sha256: String,
}

#[derive(Debug)]
struct CommandFailure {
    code: Option<i32>,
    message: String,
}

/// A curl exit code that usually means a temporary network problem.
fn is_transient(failure: &CommandFailure) -> bool {
    matches!(failure.code, Some(6 | 7 | 28 | 35 | 52 | 56))
        || failure.message.contains("timed out")
        || failure.message.contains("Could not resolve host")
        || failure.message.contains("Connection timed out")
}

/// Retry only transient network failures, with bounded exponential backoff.
fn retry_transient<T>(
    label: &str,
    attempts: u32,
    mut operation: impl FnMut() -> Result<T, CommandFailure>,
    pause: impl Fn(Duration),
) -> Result<T, String> {
    let mut last = String::new();
    for attempt in 1..=attempts {
        match operation() {
            Ok(value) => return Ok(value),
            Err(failure) => {
                last = failure.message;
                if !is_transient(&CommandFailure {
                    code: failure.code,
                    message: last.clone(),
                }) || attempt == attempts
                {
                    break;
                }
                pause(Duration::from_millis(
                    RETRY_BASE_MS * (1u64 << (attempt - 1)),
                ));
            }
        }
    }
    Err(format!("{label} failed after {attempts} attempts: {last}"))
}

/// Run a command and return its stdout, or a structured failure.
fn run(program: &str, args: &[&str]) -> Result<String, CommandFailure> {
    let output = Command::new(program)
        .args(args)
        .output()
        .map_err(|error| CommandFailure {
            code: None,
            message: format!("could not start {program}: {error}"),
        })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(CommandFailure {
            code: output.status.code(),
            message: if stderr.trim().is_empty() {
                format!("{program} exited with {}", output.status)
            } else {
                stderr.trim().to_string()
            },
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

/// Compare two dotted versions without pulling in a semver dependency.
/// Missing components count as zero; a prefix like `v` is ignored.
fn parse_version(version: &str) -> Option<Vec<u64>> {
    let value = version.trim().trim_start_matches('v');
    if value.is_empty() {
        return Some(Vec::new());
    }
    // A prerelease or build tag is not offered as a stable update, and a
    // nonsense tag must never compare as newer.
    if value.contains('-') || value.contains('+') {
        return None;
    }
    let mut parts = Vec::new();
    for part in value.split('.') {
        if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
            return None;
        }
        parts.push(part.parse().ok()?);
    }
    Some(parts)
}

fn is_newer(latest: &str, current: &str) -> bool {
    let (Some(latest), Some(current)) = (parse_version(latest), parse_version(current)) else {
        return false;
    };
    for index in 0..latest.len().max(current.len()) {
        let left = *latest.get(index).unwrap_or(&0);
        let right = *current.get(index).unwrap_or(&0);
        if left != right {
            return left > right;
        }
    }
    false
}

fn sha256_from_digest(value: &str) -> String {
    value
        .strip_prefix("sha256:")
        .unwrap_or(value)
        .trim()
        .to_ascii_lowercase()
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn sha256_file(path: &str) -> Result<String, String> {
    let mut file = File::open(path).map_err(|error| format!("could not read {path}: {error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("could not read {path}: {error}"))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

/// Refuse to install anything whose bytes do not match the release manifest.
fn verify_checksum(path: &str, expected: &str) -> Result<(), String> {
    if !is_sha256(expected) {
        return Err(format!(
            "the release has no valid SHA-256 checksum for {path}"
        ));
    }
    let actual = sha256_file(path)?;
    if actual == expected {
        Ok(())
    } else {
        Err(format!(
            "checksum mismatch: expected {expected}, got {actual}"
        ))
    }
}

/// Fetch a small JSON document with bounded timeouts and retries.
fn fetch_json_document(label: &str, url: &str) -> Result<String, String> {
    retry_transient(
        label,
        NETWORK_ATTEMPTS,
        || {
            run(
                "curl",
                &["-fsSL", "--connect-timeout", "10", "--max-time", "60", url],
            )
        },
        sleep,
    )
}

/// Read either the static manifest or GitHub's release JSON.
///
/// The manifest has `version`, `tag` and `assets[]` with `url`/`sha256`;
/// GitHub uses `tag_name`, `browser_download_url` and `digest`. Accepting both
/// shapes keeps the updater working if the manifest has not been published.
fn update_from_json(body: &str, current_version: &str) -> Result<Option<UpdateInfo>, String> {
    let json: serde_json::Value =
        serde_json::from_str(body).map_err(|error| format!("bad update JSON: {error}"))?;
    let tag = json
        .get("tag_name")
        .or_else(|| json.get("tag"))
        .or_else(|| json.get("version"))
        .and_then(|value| value.as_str())
        .unwrap_or("")
        .trim_start_matches('v')
        .to_string();
    if tag.is_empty() || !is_newer(&tag, current_version) {
        return Ok(None);
    }

    // The installer still only handles Linux .deb packages. Prefer that asset
    // and keep the fallback for a manifest with an unexpected asset order.
    let assets = json
        .get("assets")
        .and_then(|value| value.as_array())
        .cloned()
        .unwrap_or_default();
    let asset = assets
        .iter()
        .find(|entry| {
            entry
                .get("name")
                .and_then(|value| value.as_str())
                .map(|name| name.ends_with(".deb"))
                .unwrap_or(false)
        })
        .or_else(|| assets.first());
    let Some(asset) = asset else {
        return Err(format!("release {tag} has no downloadable asset"));
    };
    let name = asset
        .get("name")
        .and_then(|value| value.as_str())
        .unwrap_or("")
        .to_string();
    let url = asset
        .get("browser_download_url")
        .or_else(|| asset.get("url"))
        .and_then(|value| value.as_str())
        .unwrap_or("")
        .to_string();
    let sha256 = asset
        .get("digest")
        .or_else(|| asset.get("sha256"))
        .and_then(|value| value.as_str())
        .map(sha256_from_digest)
        .unwrap_or_default();
    if !safe_update_url(&url) {
        return Err(format!(
            "release {tag} has an unexpected download URL for {name}"
        ));
    }
    if !is_sha256(&sha256) {
        return Err(format!("the release asset {name} has no usable checksum"));
    }
    Ok(Some(UpdateInfo {
        version: tag,
        url,
        asset_name: name,
        sha256,
    }))
}

fn check_update_blocking(current_version: &str) -> Result<Option<UpdateInfo>, String> {
    // The static manifest uses exact tag-qualified URLs. Only when it cannot be
    // fetched do we fall back to GitHub's release API; neither path relies on a
    // browser-style `/releases/latest` redirect.
    match fetch_json_document("update manifest", UPDATE_MANIFEST_URL) {
        Ok(body) => update_from_json(&body, current_version),
        Err(manifest_error) => match fetch_json_document("update check", RELEASE_API_URL) {
            Ok(body) => update_from_json(&body, current_version),
            Err(api_error) => Err(format!("{manifest_error}; {api_error}")),
        },
    }
}

fn download_update_blocking(url: &str, dest: &str, expected: &str) -> Result<String, String> {
    if !is_sha256(expected) {
        return Err("the release has no usable checksum; the download was cancelled".to_string());
    }
    let partial = format!("{dest}.part");
    if let Some(parent) = Path::new(&partial).parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("could not create {}: {error}", parent.display()))?;
    }

    let result = (|| -> Result<String, String> {
        let _ = std::fs::remove_file(&partial);
        // Bound both the connection and the whole transfer; a hung download must
        // not leave the app waiting forever.
        retry_transient(
            "update download",
            NETWORK_ATTEMPTS,
            || {
                run(
                    "curl",
                    &[
                        "-fL",
                        "--connect-timeout",
                        "10",
                        "--max-time",
                        "600",
                        // A release package is a few hundred MB at most. A
                        // hijacked/manipulated endpoint cannot fill the disk.
                        "--max-filesize",
                        "536870912",
                        "-o",
                        partial.as_str(),
                        url,
                    ],
                )
            },
            sleep,
        )?;
        verify_checksum(&partial, expected)?;
        let _ = std::fs::remove_file(dest);
        std::fs::rename(&partial, dest)
            .map_err(|error| format!("could not save the update to {dest}: {error}"))?;
        Ok(dest.to_string())
    })();

    // A failed or interrupted transfer must not be offered to the installer.
    if result.is_err() {
        let _ = std::fs::remove_file(&partial);
    }
    result
}

fn install_update_blocking(path: &str, expected: &str) -> Result<String, String> {
    let result = (|| -> Result<String, String> {
        verify_checksum(path, expected)?;
        // pkexec gives the user a real polkit prompt. No silent fallback: an
        // unprivileged dpkg call can touch package state without consent.
        run("pkexec", &["dpkg", "-i", path]).map_err(|error| error.message)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(path);
    }
    result
}

#[tauri::command]
pub async fn app_check_update(current_version: String) -> Result<Option<UpdateInfo>, String> {
    // The in-app installer drives dpkg, so the feature is limited to the Linux
    // package. Other builds link to the download page instead of failing with
    // a confusing pkexec error.
    if !cfg!(target_os = "linux") {
        return Err("In-app updates are only available in the Linux .deb build.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || check_update_blocking(&current_version))
        .await
        .map_err(|error| format!("update check failed: {error}"))?
}

#[tauri::command]
pub async fn app_download_update(
    url: String,
    dest: String,
    sha256: String,
) -> Result<String, String> {
    if !safe_update_url(&url) {
        return Err("the update URL is not a release download from this project".to_string());
    }
    if !safe_update_dest(&dest) {
        return Err("the update destination is outside the app's temp folder".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || download_update_blocking(&url, &dest, &sha256))
        .await
        .map_err(|error| format!("update download failed: {error}"))?
}

#[tauri::command]
pub async fn app_install_update(path: String, sha256: String) -> Result<String, String> {
    if !cfg!(target_os = "linux") {
        return Err("In-app updates are only available in the Linux .deb build.".to_string());
    }
    if !safe_update_dest(&path) {
        return Err(
            "only a downloaded update in the app's temp folder can be installed".to_string(),
        );
    }
    tauri::async_runtime::spawn_blocking(move || install_update_blocking(&path, &sha256))
        .await
        .map_err(|error| format!("update install failed: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::{
        download_update_blocking, install_update_blocking, is_newer, is_sha256, is_transient,
        retry_transient, safe_update_dest, safe_update_url, sha256_file, update_from_json,
        verify_checksum, CommandFailure,
    };
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;
    use url::Url;

    static NEXT_FILE: AtomicU64 = AtomicU64::new(0);

    fn temp_file() -> PathBuf {
        let id = NEXT_FILE.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "flintqode-updater-test-{}-{id}.bin",
            std::process::id()
        ))
    }

    #[test]
    fn a_higher_patch_is_newer() {
        assert!(is_newer("1.4.8", "1.4.7"));
        assert!(!is_newer("1.4.7", "1.4.7"));
    }

    #[test]
    fn a_higher_minor_or_major_is_newer() {
        assert!(is_newer("1.5.0", "1.4.9"));
        assert!(is_newer("2.0.0", "1.9.9"));
    }

    #[test]
    fn a_prefix_and_missing_components_are_handled() {
        assert!(is_newer("v1.5", "1.4.7"));
        assert!(!is_newer("1.4.7.0", "1.4.7"));
        assert!(is_newer("1.4.8", ""));
    }

    #[test]
    fn a_bad_tag_is_not_newer() {
        assert!(!is_newer("nightly", "1.4.7"));
        assert!(!is_newer("", "1.4.7"));
        // A prerelease is not silently treated as a stable release, and an
        // arbitrary suffix must not compare as a valid version.
        assert!(!is_newer("1.8.0-beta.1", "1.7.0"));
        assert!(!is_newer("1.8.0+build5", "1.7.0"));
        assert!(!is_newer("1.8.x", "1.7.0"));
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_in_the_temp_folder_is_not_a_valid_destination() {
        let target = temp_file();
        std::fs::write(&target, b"not an update").unwrap();
        let link =
            std::env::temp_dir().join(format!("flintqode-update-link-{}.deb", std::process::id()));
        let _ = std::fs::remove_file(&link);
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert!(!safe_update_dest(link.to_str().unwrap()));
        let _ = std::fs::remove_file(&link);
        let _ = std::fs::remove_file(&target);
    }

    #[test]
    fn only_bounded_network_failures_are_retried() {
        assert!(is_transient(&CommandFailure {
            code: Some(28),
            message: String::new()
        }));
        assert!(is_transient(&CommandFailure {
            code: None,
            message: "curl: (6) Could not resolve host".to_string(),
        }));
        assert!(!is_transient(&CommandFailure {
            code: Some(22),
            message: "404".to_string()
        }));
    }

    #[test]
    fn retry_exhaustion_reports_the_attempt_count() {
        let mut attempts = 0;
        let result: Result<(), String> = retry_transient(
            "download",
            3,
            || {
                attempts += 1;
                Err(CommandFailure {
                    code: Some(7),
                    message: "connection refused".to_string(),
                })
            },
            |_| (),
        );
        assert_eq!(attempts, 3);
        assert_eq!(
            result.unwrap_err(),
            "download failed after 3 attempts: connection refused"
        );
    }

    #[test]
    fn a_transient_failure_stops_after_it_succeeds() {
        let mut attempts = 0;
        let result: Result<(), String> = retry_transient(
            "check",
            3,
            || {
                attempts += 1;
                if attempts == 1 {
                    Err(CommandFailure {
                        code: Some(28),
                        message: "timed out".to_string(),
                    })
                } else {
                    Ok(())
                }
            },
            |duration| assert_eq!(duration, Duration::from_millis(250)),
        );
        assert_eq!(attempts, 2);
        assert!(result.is_ok());
    }

    #[test]
    fn a_corrupt_download_is_rejected_and_removed() {
        let path = temp_file();
        let destination = path.with_extension("deb");
        let url = Url::from_file_path(&path).unwrap().to_string();
        std::fs::write(&path, b"valid update bytes").unwrap();
        let expected = sha256_file(path.to_str().unwrap()).unwrap();
        assert!(is_sha256(&expected));

        assert_eq!(
            download_update_blocking(&url, destination.to_str().unwrap(), &expected).unwrap(),
            destination.to_str().unwrap()
        );
        assert!(verify_checksum(destination.to_str().unwrap(), &expected).is_ok());
        assert!(install_update_blocking(destination.to_str().unwrap(), &"0".repeat(64)).is_err());
        assert!(!destination.exists());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_checksum_mismatch_never_renames_the_partial_file() {
        let path = temp_file();
        let destination = path.with_extension("deb");
        let url = Url::from_file_path(&path).unwrap().to_string();
        std::fs::write(&path, b"downloaded bytes").unwrap();

        let result = download_update_blocking(&url, destination.to_str().unwrap(), &"1".repeat(64));
        assert!(result.unwrap_err().contains("checksum mismatch"));
        assert!(!destination.exists());
        assert!(!destination.with_extension("part").exists());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_static_manifest_selects_the_deb_asset() {
        let body = r#"{
            "version": "1.4.8",
            "tag": "v1.4.8",
            "assets": [
                {
                    "name": "FlintQode-1.4.8-1.x86_64.rpm",
                    "url": "https://github.com/hasaanamerravid-source/FlintQode/releases/download/v1.4.8/FlintQode-1.4.8-1.x86_64.rpm",
                    "sha256": "1111111111111111111111111111111111111111111111111111111111111111"
                },
                {
                    "name": "FlintQode_1.4.8_amd64.deb",
                    "url": "https://github.com/hasaanamerravid-source/FlintQode/releases/download/v1.4.8/FlintQode_1.4.8_amd64.deb",
                    "sha256": "2222222222222222222222222222222222222222222222222222222222222222"
                }
            ]
        }"#;
        let update = update_from_json(body, "1.4.7").unwrap().unwrap();
        assert_eq!(update.version, "1.4.8");
        assert_eq!(update.asset_name, "FlintQode_1.4.8_amd64.deb");
        assert_eq!(
            update.sha256,
            "2222222222222222222222222222222222222222222222222222222222222222"
        );
        assert!(update.url.ends_with("FlintQode_1.4.8_amd64.deb"));
    }

    #[test]
    fn an_equal_manifest_version_is_not_an_update() {
        let body = r#"{
            "version": "1.4.7",
            "tag": "v1.4.7",
            "assets": []
        }"#;
        assert!(update_from_json(body, "1.4.7").unwrap().is_none());
    }

    #[test]
    fn a_newer_manifest_without_a_checksum_is_rejected() {
        let body = r#"{
            "tag": "v1.4.8",
            "assets": [{
                "name": "FlintQode_1.4.8_amd64.deb",
                "url": "https://github.com/hasaanamerravid-source/FlintQode/releases/download/v1.4.8/FlintQode_1.4.8_amd64.deb"
            }]
        }"#;
        let error = update_from_json(body, "1.4.7").unwrap_err();
        assert!(error.contains("no usable checksum"));
    }

    #[test]
    fn a_manifest_url_outside_the_release_is_rejected() {
        let body = r#"{
            "tag": "v1.4.8",
            "assets": [{
                "name": "FlintQode_1.4.8_amd64.deb",
                "url": "https://example.test/FlintQode_1.4.8_amd64.deb",
                "sha256": "3333333333333333333333333333333333333333333333333333333333333333"
            }]
        }"#;
        let error = update_from_json(body, "1.4.7").unwrap_err();
        assert!(error.contains("unexpected download URL"));
    }

    #[test]
    fn only_exact_https_release_urls_are_accepted() {
        let good = "https://github.com/hasaanamerravid-source/FlintQode/releases/download/v1.6.2/FlintQode_1.6.2_amd64.deb";
        assert!(safe_update_url(good));
        for bad in [
            "file:///etc/passwd",
            "http://github.com/hasaanamerravid-source/FlintQode/releases/download/v1.6.2/a.deb",
            "https://github.com.evil/hasaanamerravid-source/FlintQode/releases/download/v1.6.2/a.deb",
            "https://user@github.com/hasaanamerravid-source/FlintQode/releases/download/v1.6.2/a.deb",
            "https://github.com/hasaanamerravid-source/FlintQode/releases/download/../secret",
            "https://github.com/hasaanamerravid-source/FlintQode/releases/download/v1.6.2/a.deb?x=1",
        ] {
            assert!(!safe_update_url(bad), "accepted unsafe URL: {bad}");
        }
    }

    #[test]
    fn only_the_managed_temp_update_is_a_valid_destination() {
        let managed = std::env::temp_dir().join("flintqode-update.deb");
        assert!(safe_update_dest(managed.to_str().unwrap()));
        assert!(!safe_update_dest(
            std::env::temp_dir().join("secret.txt").to_str().unwrap()
        ));
        assert!(!safe_update_dest("/etc/passwd"));
        assert!(!safe_update_dest("flintqode-update.deb"));
    }
}
