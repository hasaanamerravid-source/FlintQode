//! Filesystem commands.
//!
//! The behaviour matches the old Electron main process: byte order marks are
//! detected, UTF-16 and the common legacy encodings are decoded, binary files
//! are reported instead of being opened, and very large files are truncated.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use encoding_rs::Encoding;
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

const MAX_EDIT_BYTES: u64 = 24 * 1024 * 1024;
static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);
const IGNORED: [&str; 34] = [
    "node_modules",
    ".git",
    ".svn",
    ".hg",
    ".idea",
    ".vscode",
    ".vs",
    "dist",
    "build",
    "out",
    "target",
    "bin",
    "obj",
    "vendor",
    ".cache",
    ".next",
    ".nuxt",
    ".svelte-kit",
    ".turbo",
    ".parcel-cache",
    ".gradle",
    ".mvn",
    ".venv",
    "venv",
    "env",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".tox",
    "coverage",
    "htmlcov",
    "site-packages",
    "bower_components",
    "jspm_packages",
];
/// Upper bound for the flattening used by Quick Open. A 50 000-entry list is
/// already unusable; stopping is better than allocating forever.
const MAX_LIST_ENTRIES: usize = 50_000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub mtime: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePayload {
    pub path: String,
    pub content: String,
    pub encoding: String,
    pub eol: String,
    pub binary: bool,
    pub kind: String,
    pub size: u64,
    pub truncated: bool,
    pub truncated_bytes: u64,
}

#[derive(Default)]
pub struct Watchers(pub Mutex<HashMap<String, (RecommendedWatcher, PathBuf)>>);

/// Detect the dominant line ending of a text buffer.
pub fn detect_eol(text: &str) -> &'static str {
    let bytes = text.as_bytes();
    let mut crlf = 0u64;
    let mut lf = 0u64;
    let mut cr = 0u64;
    let mut index = 0usize;
    while index < bytes.len() {
        match bytes[index] {
            b'\r' => {
                if bytes.get(index + 1) == Some(&b'\n') {
                    crlf += 1;
                    index += 1;
                } else {
                    cr += 1;
                }
            }
            b'\n' => lf += 1,
            _ => {}
        }
        index += 1;
    }
    if crlf == 0 && lf == 0 && cr == 0 {
        return "\n";
    }
    if crlf >= lf && crlf >= cr {
        "\r\n"
    } else if cr >= lf {
        "\r"
    } else {
        "\n"
    }
}

/// Normalise every line ending to `\n` for the editor.
pub fn normalize_eol(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// Apply a line ending style to `\n`-normalised text.
pub fn apply_eol(text: &str, eol: &str) -> String {
    match eol {
        "\r" => text.replace('\n', "\r"),
        "\r\n" => text.replace('\n', "\r\n"),
        _ => text.to_string(),
    }
}

fn detect_bom(bytes: &[u8]) -> (&'static str, usize) {
    if bytes.len() >= 3 && bytes[0] == 0xef && bytes[1] == 0xbb && bytes[2] == 0xbf {
        // Keep the BOM in the encoding label so that saving the file writes it
        // back. Reopening with an explicit encoding decodes it as UTF-8 and
        // strips the marker.
        return ("utf8-bom", 3);
    }
    if bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] == 0xfe {
        return ("utf16-le", 2);
    }
    if bytes.len() >= 2 && bytes[0] == 0xfe && bytes[1] == 0xff {
        return ("utf16-be", 2);
    }
    ("utf8", 0)
}

fn is_probably_binary(bytes: &[u8]) -> bool {
    // A single stray null byte in the first 8 KB no longer makes a file binary.
    // Only a high density of null bytes (typical of real binary data) does.
    let sample: Vec<u8> = bytes.iter().copied().take(8000).collect();
    if sample.is_empty() {
        return false;
    }
    let nulls = sample.iter().filter(|b| **b == 0).count();
    (nulls * 100) / sample.len() > 5
}

/// Decode a buffer. Returns the text, the encoding and whether it is binary.
///
/// A file that is not valid UTF-8 is not decoded lossily as UTF-8: that would
/// replace every non-ASCII byte with U+FFFD and the next save would write the
/// replacement characters back. Instead the encoding is detected (Windows-1252,
/// Shift-JIS, GBK, …) and its name is returned so the save uses it too.
pub fn decode_text(bytes: &[u8]) -> (String, String, bool) {
    let (encoding, skip) = detect_bom(bytes);
    let utf16 = encoding == "utf16-le" || encoding == "utf16-be";
    if !utf16 && is_probably_binary(bytes) {
        return (String::new(), "binary".to_string(), true);
    }
    let body = &bytes[skip..];
    if encoding == "utf16-le" {
        return (
            encoding_rs::UTF_16LE.decode(body).0.into_owned(),
            encoding.to_string(),
            false,
        );
    }
    if encoding == "utf16-be" {
        return (
            encoding_rs::UTF_16BE.decode(body).0.into_owned(),
            encoding.to_string(),
            false,
        );
    }
    if let Ok(text) = std::str::from_utf8(body) {
        return (text.to_string(), encoding.to_string(), false);
    }
    let (detected, text) = detect_legacy(body);
    (text, detected, false)
}

/// Decode with an explicitly chosen encoding (the "Reopen with encoding"
/// action). Unknown labels are an error, not a silent UTF-8 fallback.
fn decode_with_encoding(bytes: &[u8], encoding: &str) -> Result<String, String> {
    let label = encoding.trim().to_lowercase();
    if matches!(label.as_str(), "" | "utf8" | "utf8-bom") {
        return Ok(encoding_rs::UTF_8.decode(bytes).0.into_owned());
    }
    if label == "utf16-le" || label == "utf16le" {
        return Ok(encoding_rs::UTF_16LE.decode(bytes).0.into_owned());
    }
    if label == "utf16-be" || label == "utf16be" {
        return Ok(encoding_rs::UTF_16BE.decode(bytes).0.into_owned());
    }
    if label == "cp437" {
        return Ok(decode_cp437(bytes));
    }
    let codec = Encoding::for_label(label.as_bytes())
        .ok_or_else(|| format!("Unknown encoding: {encoding}"))?;
    Ok(codec.decode(bytes).0.into_owned())
}

/// Detect a legacy encoding for a byte sequence that is not valid UTF-8.
fn detect_legacy(bytes: &[u8]) -> (String, String) {
    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(bytes, true);
    let encoding = detector.guess(None, true);
    let (text, _, _) = encoding.decode(bytes);
    (encoding.name().to_ascii_lowercase(), text.into_owned())
}

/// The OEM 437 code page is not part of `encoding_rs` (it is an OEM code page,
/// not a WHATWG encoding), so it is mapped explicitly.
const CP437: [char; 256] = [
    '\u{0}', '\u{1}', '\u{2}', '\u{3}', '\u{4}', '\u{5}', '\u{6}', '\u{7}', '\u{8}', '\u{9}',
    '\u{a}', '\u{b}', '\u{c}', '\u{d}', '\u{e}', '\u{f}', '\u{10}', '\u{11}', '\u{12}', '\u{13}',
    '\u{14}', '\u{15}', '\u{16}', '\u{17}', '\u{18}', '\u{19}', '\u{1a}', '\u{1b}', '\u{1c}',
    '\u{1d}', '\u{1e}', '\u{1f}', ' ', '!', '"', '#', '$', '%', '&', '\'', '(', ')', '*', '+', ',',
    '-', '.', '/', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ':', ';', '<', '=', '>', '?',
    '@', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R',
    'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', '[', '\\', ']', '^', '_', '`', 'a', 'b', 'c', 'd', 'e',
    'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x',
    'y', 'z', '{', '|', '}', '~', '\u{7f}', '\u{c7}', '\u{fc}', '\u{e9}', '\u{e2}', '\u{e4}',
    '\u{e0}', '\u{e5}', '\u{e7}', '\u{ea}', '\u{eb}', '\u{e8}', '\u{ef}', '\u{ee}', '\u{ec}',
    '\u{c4}', '\u{c5}', '\u{c9}', '\u{e6}', '\u{c6}', '\u{f4}', '\u{f6}', '\u{f2}', '\u{fb}',
    '\u{f9}', '\u{ff}', '\u{d6}', '\u{dc}', '\u{a2}', '\u{a3}', '\u{a5}', '\u{20a7}', '\u{192}',
    '\u{e1}', '\u{ed}', '\u{f3}', '\u{fa}', '\u{f1}', '\u{d1}', '\u{aa}', '\u{ba}', '\u{bf}',
    '\u{2310}', '\u{ac}', '\u{bd}', '\u{bc}', '\u{a1}', '\u{ab}', '\u{bb}', '\u{2591}', '\u{2592}',
    '\u{2593}', '\u{2502}', '\u{2524}', '\u{2561}', '\u{2562}', '\u{2556}', '\u{2555}', '\u{2563}',
    '\u{2551}', '\u{2557}', '\u{255d}', '\u{255c}', '\u{255b}', '\u{2510}', '\u{2514}', '\u{2534}',
    '\u{252c}', '\u{251c}', '\u{2500}', '\u{253c}', '\u{255e}', '\u{255f}', '\u{255a}', '\u{2554}',
    '\u{2569}', '\u{2566}', '\u{2560}', '\u{2550}', '\u{256c}', '\u{2567}', '\u{2568}', '\u{2564}',
    '\u{2565}', '\u{2559}', '\u{2558}', '\u{2552}', '\u{2553}', '\u{256b}', '\u{256a}', '\u{2518}',
    '\u{250c}', '\u{2588}', '\u{2584}', '\u{258c}', '\u{2590}', '\u{2580}', '\u{3b1}', '\u{df}',
    '\u{393}', '\u{3c0}', '\u{3a3}', '\u{3c3}', '\u{b5}', '\u{3c4}', '\u{3a6}', '\u{398}',
    '\u{3a9}', '\u{3b4}', '\u{221e}', '\u{3c6}', '\u{3b5}', '\u{2229}', '\u{2261}', '\u{b1}',
    '\u{2265}', '\u{2264}', '\u{2320}', '\u{2321}', '\u{f7}', '\u{2248}', '\u{b0}', '\u{2219}',
    '\u{b7}', '\u{221a}', '\u{207f}', '\u{b2}', '\u{25a0}', '\u{a0}',
];

fn decode_cp437(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| CP437[*byte as usize]).collect()
}

fn encode_cp437(text: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(text.len());
    for character in text.chars() {
        let Some(index) = CP437.iter().position(|candidate| *candidate == character) else {
            return Err(format!(
                "This file cannot be saved as OEM 437: {character:?} has no representation in that encoding."
            ));
        };
        out.push(index as u8);
    }
    Ok(out)
}

/// Encode text for writing. A BOM is added when the encoding asks for one.
///
/// `encoding_rs` intentionally has no UTF-16 encoder (the WHATWG output
/// encoding of UTF-16 is UTF-8), so UTF-16 is encoded here. Legacy codecs
/// report characters they could not represent; writing the substitution
/// entities they produce would corrupt the file, so the save fails instead.
pub fn encode_text(text: &str, encoding: &str) -> Result<Vec<u8>, String> {
    let label = encoding.trim().to_lowercase();
    if label == "utf16-le" || label == "utf16le" {
        let mut out = Vec::with_capacity(2 + text.len() * 2);
        out.extend_from_slice(&[0xff, 0xfe]);
        for unit in text.encode_utf16() {
            out.extend_from_slice(&unit.to_le_bytes());
        }
        return Ok(out);
    }
    if label == "utf16-be" || label == "utf16be" {
        let mut out = Vec::with_capacity(2 + text.len() * 2);
        out.extend_from_slice(&[0xfe, 0xff]);
        for unit in text.encode_utf16() {
            out.extend_from_slice(&unit.to_be_bytes());
        }
        return Ok(out);
    }
    if label == "cp437" {
        return encode_cp437(text);
    }
    let mut out = Vec::new();
    let codec: &'static Encoding = match label.as_str() {
        "" | "utf8" | "utf8-bom" => {
            if label == "utf8-bom" {
                out.extend_from_slice(&[0xef, 0xbb, 0xbf]);
            }
            encoding_rs::UTF_8
        }
        other => Encoding::for_label(other.as_bytes())
            .ok_or_else(|| format!("Unknown encoding: {encoding}"))?,
    };
    let (encoded, _, had_unmappable) = codec.encode(text);
    if had_unmappable {
        return Err(format!(
            "This file cannot be saved as {encoding}: some characters have no representation in that encoding."
        ));
    }
    out.extend_from_slice(&encoded);
    Ok(out)
}

fn detect_kind(path: &str, text: &str) -> String {
    let extension = Path::new(path)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_lowercase();
    if ["html", "htm", "xhtml"].contains(&extension.as_str()) {
        return "html".to_string();
    }
    if ["md", "markdown", "mdx", "mdown"].contains(&extension.as_str()) {
        return "markdown".to_string();
    }
    if ["csv", "tsv"].contains(&extension.as_str()) {
        return "csv".to_string();
    }
    // Only an actual HTML document, not every XML/JSX/comment that starts with
    // `<`. The previous check turned logs and XML into HTML.
    let head: String = text.chars().take(200).collect::<String>().to_lowercase();
    let head = head.trim_start();
    if head.starts_with("<!doctype html") || head.starts_with("<html") {
        return "html".to_string();
    }
    "text".to_string()
}

fn to_entry(path: &Path, metadata: &fs::Metadata) -> DirEntry {
    let mtime = metadata
        .modified()
        .ok()
        .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
        .map(|value| value.as_millis() as f64)
        .unwrap_or(0.0);
    DirEntry {
        name: path
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| path.to_string_lossy().to_string()),
        path: path.to_string_lossy().to_string(),
        is_dir: metadata.is_dir(),
        size: metadata.len(),
        mtime,
    }
}

/// Resolve an existing path (no-op when the file does not exist yet).
/// Windows canonical paths start with `\\?\`. That prefix is valid for the
/// Win32 API but breaks `cmd.exe`, `explorer /select` and file URIs, so strip
/// it before a path reaches the renderer or another program.
fn strip_verbatim(path: String) -> String {
    #[cfg(windows)]
    {
        if let Some(rest) = path.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        if let Some(rest) = path.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
    }
    path
}

fn canonical_existing(path: &str) -> String {
    strip_verbatim(
        std::fs::canonicalize(path)
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|_| path.to_string()),
    )
}

/// Resolve the parent folder of a path that may not exist yet, so that
/// different spellings of the same folder compare equal on Windows and macOS.
fn canonical_target(path: &str) -> String {
    let target = Path::new(path);
    if let Some(parent) = target.parent() {
        if let Ok(parent) = std::fs::canonicalize(parent) {
            if let Some(name) = target.file_name() {
                return strip_verbatim(parent.join(name).to_string_lossy().to_string());
            }
        }
    }
    strip_verbatim(path.to_string())
}

/// Write a file through a sibling temporary file and a rename.
///
/// `fs::write` truncates the target before writing, so a crash in the middle
/// leaves an empty file. The rename is atomic on every supported platform (and
/// falls back to remove-and-rename on the Windows filesystems that refuse to
/// replace an existing file).
pub fn write_atomic(path: &str, bytes: &[u8]) -> Result<(), String> {
    let target = Path::new(path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let name = target
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    // A unique suffix keeps two saves of the same file in one process from
    // sharing a temporary path (which would truncate or interleave them).
    let unique = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or(0);
    let temporary = target.with_file_name(format!(
        ".{name}.flintqode-{}-{nanos}-{unique}.tmp",
        std::process::id()
    ));
    {
        let mut file = File::create(&temporary).map_err(|error| error.to_string())?;
        if let Err(error) = file.write_all(bytes).and_then(|()| file.sync_all()) {
            let _ = fs::remove_file(&temporary);
            return Err(error.to_string());
        }
    }
    // Keep the permissions of the file that is replaced (a rename would
    // otherwise reset them to the default of the temporary file).
    if let Ok(metadata) = fs::metadata(target) {
        let _ = fs::set_permissions(&temporary, metadata.permissions());
    }
    // `rename` replaces the target atomically on Unix and on Windows
    // (`MoveFileEx` with `MOVEFILE_REPLACE_EXISTING`). Never delete the target
    // first: if the second rename failed, the original file would be gone.
    if let Err(error) = fs::rename(&temporary, target) {
        let _ = fs::remove_file(&temporary);
        return Err(error.to_string());
    }
    // Make the rename durable on Unix. A failure here does not undo a save
    // that already happened, so it is ignored.
    #[cfg(unix)]
    if let Some(parent) = target.parent() {
        if let Ok(directory) = File::open(parent) {
            let _ = directory.sync_all();
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn fs_read_file(path: String, encoding: Option<String>) -> Result<FilePayload, String> {
    tauri::async_runtime::spawn_blocking(move || fs_read_file_blocking(&path, encoding.as_deref()))
        .await
        .map_err(|error| error.to_string())?
}

/// Reading, decoding and normalising a file can take megabytes of work. Keep
/// it off the main thread so the window never stops painting while a file opens.
fn fs_read_file_blocking(path: &str, forced: Option<&str>) -> Result<FilePayload, String> {
    // Canonicalize so that the same file opened with different casing always
    // resolves to the same path everywhere in the renderer.
    let path = canonical_existing(path);
    let mut buffer = Vec::new();
    let mut size = 0u64;
    let mut limit = 0u64;
    // A missing or unreadable file is an error, not an empty document. The
    // renderer shows the message in a toast instead of opening a fake empty
    // tab that the user could overwrite.
    let file = File::open(&path).map_err(|error| format!("Could not open {}: {error}", path))?;
    if let Ok(metadata) = file.metadata() {
        size = metadata.len();
        limit = size.min(MAX_EDIT_BYTES);
        buffer.reserve(limit as usize);
    }
    if limit > 0 {
        file.take(limit)
            .read_to_end(&mut buffer)
            .map_err(|error| format!("Could not read {}: {error}", path))?;
    }

    let (bom_encoding, bom_skip) = detect_bom(&buffer);
    let forced = forced
        .map(|label| label.trim().to_lowercase())
        .filter(|label| !label.is_empty());
    let encoding = forced.clone().unwrap_or_else(|| bom_encoding.to_string());
    let utf16 = matches!(
        encoding.as_str(),
        "utf16-le" | "utf16le" | "utf16-be" | "utf16be" | "utf-16le" | "utf-16be"
    );
    if !utf16 && is_probably_binary(&buffer) {
        return Ok(FilePayload {
            path,
            content: String::new(),
            encoding: "binary".to_string(),
            eol: "\n".to_string(),
            binary: true,
            kind: "binary".to_string(),
            size,
            truncated: false,
            truncated_bytes: 0,
        });
    }

    // Reopening with an explicit encoding: remove a UTF-8 BOM when the caller
    // chose UTF-8 with BOM so the marker does not become a visible character.
    let skip = if forced.as_deref() == Some("utf8-bom") {
        bom_skip
    } else if forced.is_some() {
        0
    } else {
        bom_skip
    };

    let truncated = size > MAX_EDIT_BYTES;
    if truncated {
        truncate_for_edit(&mut buffer, skip, utf16);
    }

    let decoded = match forced.as_deref() {
        Some(label) if label != "utf8" && label != "utf8-bom" => {
            decode_with_encoding(&buffer[skip..], label)?
        }
        Some(_) => encoding_rs::UTF_8.decode(&buffer[skip..]).0.into_owned(),
        None => decode_text(&buffer).0,
    };
    let kind = detect_kind(&path, &decoded);
    Ok(FilePayload {
        path,
        content: normalize_eol(&decoded),
        encoding: encoding.to_string(),
        eol: detect_eol(&decoded).to_string(),
        binary: false,
        kind,
        size,
        truncated,
        truncated_bytes: if truncated {
            size.saturating_sub(buffer.len() as u64)
        } else {
            0
        },
    })
}

/// The read limit can land in the middle of a UTF-8 sequence, a UTF-16 code
/// unit or a surrogate pair. Drop the incomplete tail so the truncated buffer
/// still decodes cleanly instead of ending in U+FFFD.
fn truncate_for_edit(buffer: &mut Vec<u8>, skip: usize, utf16: bool) {
    if utf16 {
        let body = buffer.len().saturating_sub(skip);
        let mut end = skip + (body - body % 2);
        // A high surrogate whose low half was cut off is not valid on its own.
        if end >= skip + 2 {
            let little_endian = skip == 2 && buffer.len() >= 2 && buffer[0] == 0xff;
            let unit = if little_endian {
                u16::from_le_bytes([buffer[end - 2], buffer[end - 1]])
            } else {
                u16::from_be_bytes([buffer[end - 2], buffer[end - 1]])
            };
            if (0xd800..=0xdbff).contains(&unit) {
                end -= 2;
            }
        }
        buffer.truncate(end);
        return;
    }
    if let Err(error) = std::str::from_utf8(&buffer[skip..]) {
        let invalid_at = skip + error.valid_up_to();
        let incomplete = match error.error_len() {
            Some(length) => invalid_at + length >= buffer.len(),
            None => true,
        };
        if incomplete {
            buffer.truncate(invalid_at);
        }
    }
    // Do not end a truncated text file with half of a CRLF pair.
    if buffer.last() == Some(&b'\r') {
        buffer.pop();
    }
}

#[tauri::command]
pub async fn fs_write_file(
    path: String,
    content: String,
    encoding: String,
    eol: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_write_file_blocking(&path, &content, &encoding, &eol)
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Encoding, the temporary file and `sync_all` can stall on a slow disk.
fn fs_write_file_blocking(
    path: &str,
    content: &str,
    encoding: &str,
    eol: &str,
) -> Result<(), String> {
    // The file may not exist yet: canonicalize the parent folder instead, so
    // mixed separators and casing still resolve to one consistent path. When
    // the file exists, resolve symlinks so a save writes the target instead of
    // replacing the link with a regular file.
    let path = if Path::new(path).exists() {
        canonical_existing(path)
    } else {
        canonical_target(path)
    };
    let payload = apply_eol(&normalize_eol(content), eol);
    let bytes = encode_text(&payload, encoding)?;
    write_atomic(&path, &bytes)
}

#[tauri::command]
pub async fn fs_read_dir(path: String) -> Vec<DirEntry> {
    tauri::async_runtime::spawn_blocking(move || fs_read_dir_blocking(&path))
        .await
        .unwrap_or_default()
}

fn fs_read_dir_blocking(path: &str) -> Vec<DirEntry> {
    let dir = Path::new(path);
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut result = Vec::new();
    for entry in entries.flatten() {
        let full = entry.path();
        // `DirEntry::metadata` does not follow symlinks, so a symlinked
        // directory looked like a file and could not be expanded. `fs::metadata`
        // follows the link, like `fs_stat` already does.
        if let Ok(metadata) = fs::metadata(&full) {
            result.push(to_entry(&full, &metadata));
        }
    }
    result.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    result
}

#[tauri::command]
pub async fn fs_list_recursive(path: String, max_depth: Option<u32>) -> Vec<DirEntry> {
    tauri::async_runtime::spawn_blocking(move || fs_list_recursive_blocking(path, max_depth))
        .await
        .unwrap_or_default()
}

fn fs_list_recursive_blocking(path: String, max_depth: Option<u32>) -> Vec<DirEntry> {
    let limit = max_depth.unwrap_or(12);
    let mut result = Vec::new();
    let mut stack = vec![(PathBuf::from(path), 0u32)];
    while let Some((dir, depth)) = stack.pop() {
        if depth > limit || result.len() >= MAX_LIST_ENTRIES {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if result.len() >= MAX_LIST_ENTRIES {
                break;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            // Hidden files are listed (`.github`, `.env`, `.gitignore` are
            // real project files); only the heavy generated folders are
            // skipped. This matches what search sees.
            if IGNORED.contains(&name.as_str()) {
                continue;
            }
            let full = entry.path();
            let Ok(metadata) = fs::metadata(&full) else {
                continue;
            };
            result.push(to_entry(&full, &metadata));
            if metadata.is_dir() {
                stack.push((full, depth + 1));
            }
        }
    }
    result
}

#[tauri::command]
pub async fn fs_stat(path: String) -> Option<DirEntry> {
    tauri::async_runtime::spawn_blocking(move || fs_stat_blocking(&path))
        .await
        .unwrap_or_default()
}

fn fs_stat_blocking(path: &str) -> Option<DirEntry> {
    let full = Path::new(path);
    let metadata = fs::metadata(full).ok()?;
    Some(to_entry(full, &metadata))
}

#[tauri::command]
pub async fn fs_exists(path: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || Path::new(&path).exists())
        .await
        .unwrap_or(false)
}

/// Check many paths in one blocking job. Startup used to wait for one IPC
/// round trip per recent file and session tab, which dominated cold starts on
/// slow disks.
#[tauri::command]
pub async fn fs_exists_many(paths: Vec<String>) -> Vec<bool> {
    tauri::async_runtime::spawn_blocking(move || {
        paths.iter().map(|path| Path::new(path).exists()).collect()
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub async fn fs_make_dir(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&path).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn fs_remove(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs_remove_blocking(&path))
        .await
        .map_err(|error| error.to_string())?
}

fn fs_remove_blocking(path: &str) -> Result<(), String> {
    // Remove exactly what the user pointed at. Canonicalizing first would
    // follow a symlink and delete the tree it points to instead of the link.
    let link = std::fs::symlink_metadata(path).map_err(|error| error.to_string())?;
    if link.file_type().is_symlink() {
        return match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        };
    }
    let resolved = canonical_existing(path);
    let target = Path::new(&resolved);
    // Refuse drive roots, the user's home and the current directory. A typo in
    // a "delete folder" command must not be able to wipe a whole account.
    if target.parent().is_none() {
        return Err("Refusing to remove a filesystem root".to_string());
    }
    if let Some(home) = home_dir() {
        if target == home {
            return Err("Refusing to remove the home folder".to_string());
        }
    }
    if let Ok(current) = std::env::current_dir() {
        if target == current {
            return Err("Refusing to remove the current folder".to_string());
        }
    }
    if target.is_dir() {
        fs::remove_dir_all(target).map_err(|error| error.to_string())
    } else {
        match fs::remove_file(target) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .and_then(|path| std::fs::canonicalize(path).ok())
}

#[tauri::command]
pub async fn fs_rename(from: String, to: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs_rename_blocking(&from, &to))
        .await
        .map_err(|error| error.to_string())?
}

fn fs_rename_blocking(from: &str, to: &str) -> Result<(), String> {
    // A symlink is moved as a link. Canonicalizing it would move the target.
    let is_link = std::fs::symlink_metadata(from)
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false);
    // Canonical paths keep watcher keys and the renderer's tab paths in sync.
    let from = if is_link {
        from.to_string()
    } else {
        canonical_existing(from)
    };
    let to = canonical_target(to);
    // `exists()` follows links, so a dangling symlink at the destination would
    // be silently replaced. Check the entry itself.
    if std::fs::symlink_metadata(&to).is_ok() {
        return Err(format!("{to} already exists"));
    }
    match fs::rename(&from, &to) {
        Ok(()) => Ok(()),
        // A move across filesystems needs a copy and a delete.
        Err(error) if cross_device(&error) => {
            if is_link {
                // Copying would copy the target's contents, not the link.
                return Err("Cannot move a symbolic link across filesystems".to_string());
            }
            fs::copy(&from, &to).map_err(|error| error.to_string())?;
            fs::remove_file(&from).map_err(|error| error.to_string())?;
            Ok(())
        }
        Err(error) => Err(error.to_string()),
    }
}

/// `ErrorKind::CrossesDevices` is newer than the crate's MSRV, so check the
/// raw OS error instead.
fn cross_device(error: &std::io::Error) -> bool {
    #[cfg(unix)]
    {
        error.raw_os_error() == Some(libc::EXDEV)
    }
    #[cfg(windows)]
    {
        // ERROR_NOT_SAME_DEVICE
        error.raw_os_error() == Some(17)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = error;
        false
    }
}

#[tauri::command]
pub async fn fs_copy_file(from: String, to: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs_copy_file_blocking(&from, &to))
        .await
        .map_err(|error| error.to_string())?
}

fn fs_copy_file_blocking(from: &str, to: &str) -> Result<(), String> {
    let from = canonical_existing(from);
    let to = canonical_target(to);
    if Path::new(&to).exists() {
        return Err(format!("{to} already exists"));
    }
    fs::copy(&from, &to)
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn fs_show_in_folder(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs_show_in_folder_blocking(&path))
        .await
        .map_err(|error| error.to_string())?
}

fn fs_show_in_folder_blocking(path: &str) -> Result<(), String> {
    let target = Path::new(path);
    #[cfg(target_os = "windows")]
    {
        crate::process::spawn_detached("explorer", &[format!("/select,{}", target.display())], None)
            .map_err(|error| error.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        crate::process::spawn_detached(
            "open",
            &["-R".to_string(), target.display().to_string()],
            None,
        )
        .map_err(|error| error.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        // Open the folder itself when the target is a folder; `xdg-open` on the
        // parent would show the containing directory instead.
        let folder = if target.is_dir() {
            target
        } else {
            target.parent().unwrap_or(target)
        };
        crate::process::spawn_detached("xdg-open", &[folder.display().to_string()], None)
            .map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub async fn fs_read_text_file(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || fs_read_text_file_blocking(&path))
        .await
        .map_err(|error| error.to_string())?
}

/// Read a settings-like text file, applying the same 24 MB cap as the editor.
fn fs_read_text_file_blocking(path: &str) -> Result<String, String> {
    let path = canonical_existing(path);
    let file = File::open(&path).map_err(|error| error.to_string())?;
    let size = file.metadata().map(|metadata| metadata.len()).unwrap_or(0);
    let limit = size.min(MAX_EDIT_BYTES);
    let mut buffer = Vec::with_capacity(limit as usize);
    file.take(limit)
        .read_to_end(&mut buffer)
        .map_err(|error| error.to_string())?;
    match String::from_utf8(buffer) {
        // A UTF-8 BOM is not part of the JSON/TOML text; a parser must not see
        // it as the first character.
        Ok(text) => Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string()),
        Err(error) => {
            let valid_up_to = error.utf8_error().valid_up_to();
            let incomplete_tail = error.utf8_error().error_len().is_none();
            // The cap can cut a multi-byte character in half. That is not a
            // corrupt file, so drop the incomplete tail instead of failing.
            if size > MAX_EDIT_BYTES && incomplete_tail {
                let bytes = error.into_bytes();
                Ok(String::from_utf8_lossy(&bytes[..valid_up_to]).into_owned())
            } else {
                Err(error.to_string())
            }
        }
    }
}

#[tauri::command]
pub async fn fs_write_text_file(path: String, text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs_write_text_file_blocking(&path, &text))
        .await
        .map_err(|error| error.to_string())?
}

fn fs_write_text_file_blocking(path: &str, text: &str) -> Result<(), String> {
    let target = if Path::new(path).exists() {
        canonical_existing(path)
    } else {
        canonical_target(path)
    };
    write_atomic(&target, text.as_bytes())
}

#[tauri::command]
pub fn fs_watch(app: AppHandle, state: State<'_, Watchers>, path: String) -> Result<(), String> {
    // The renderer subscribes with the exact string it passed in, while the
    // watcher is registered on the canonical path. Emit both spellings so the
    // event is found on case-insensitive and symlinked file systems.
    let requested = path.clone();
    let path = canonical_existing(&path);
    let target = PathBuf::from(&path);
    // Watch the parent folder instead of the file. inotify watches an inode,
    // and the atomic save used by the editor (and most external tools)
    // replaces the inode, so a file watch stops firing after the first save.
    let folder = target
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| target.clone());
    let file_name = target.file_name().map(|name| name.to_os_string());
    let watched = path.clone();
    let handle = app.clone();
    let mut watcher =
        notify::recommended_watcher(move |result: notify::Result<notify::Event>| match result {
            Ok(event) => {
                if !matches!(
                    event.kind,
                    EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_)
                ) {
                    return;
                }
                // Only events for this file are interesting; the folder may
                // contain hundreds of other files.
                let hit = match &file_name {
                    Some(name) => event
                        .paths
                        .iter()
                        .any(|candidate| candidate.file_name() == Some(name.as_os_str())),
                    None => true,
                };
                if hit {
                    let _ = handle.emit("fs:changed", requested.clone());
                    if watched != requested {
                        let _ = handle.emit("fs:changed", watched.clone());
                    }
                }
            }
            Err(error) => eprintln!("[flintqode] watcher: {error}"),
        })
        .map_err(|error| error.to_string())?;

    watcher
        .watch(&folder, RecursiveMode::NonRecursive)
        .map_err(|error| error.to_string())?;

    if let Ok(mut watchers) = state.0.lock() {
        if let Some((mut old, old_folder)) = watchers.remove(&path) {
            let _ = old.unwatch(&old_folder);
        }
        watchers.insert(path, (watcher, folder));
    }
    Ok(())
}

#[tauri::command]
pub fn fs_unwatch(state: State<'_, Watchers>, path: String) -> Result<(), String> {
    let path = canonical_existing(&path);
    if let Ok(mut watchers) = state.0.lock() {
        if let Some((mut watcher, folder)) = watchers.remove(&path) {
            let _ = watcher.unwatch(&folder);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn fs_search(request: crate::search::SearchRequest) -> crate::search::SearchResult {
    tauri::async_runtime::spawn_blocking(move || crate::search::search_in_files(&request))
        .await
        .unwrap_or_else(|_| crate::search::SearchResult::default())
}

#[tauri::command]
pub async fn fs_replace_in_files(
    request: crate::search::SearchRequest,
) -> crate::search::ReplaceResult {
    tauri::async_runtime::spawn_blocking(move || crate::search::replace_in_files(&request))
        .await
        .unwrap_or_else(|_| crate::search::ReplaceResult::default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf8_bom_is_written_and_detected() {
        let bytes = encode_text("héllo\n", "utf8-bom").expect("utf8-bom is encodable");
        assert_eq!(&bytes[..3], &[0xef, 0xbb, 0xbf]);
        let (text, encoding, binary) = decode_text(&bytes);
        assert_eq!(text, "héllo\n");
        assert_eq!(encoding, "utf8-bom");
        assert!(!binary);
    }

    #[test]
    fn utf16_round_trips_with_a_bom() {
        for label in ["utf16-le", "utf16-be"] {
            let bytes = encode_text("a\né", label).expect("utf16 is encodable");
            let (text, encoding, binary) = decode_text(&bytes);
            assert_eq!(text, "a\né", "{label}");
            assert_eq!(encoding, label);
            assert!(!binary);
        }
    }

    #[test]
    fn cp437_is_not_silently_saved_as_utf8() {
        // 0x80 is Ç in CP437 and not valid UTF-8 on its own. CP437 has no
        // reliable auto-detection (the same byte is € in Windows-1252), so it
        // is selected explicitly when reopening.
        let bytes = vec![0x80, b'\n'];
        let text = decode_with_encoding(&bytes, "cp437").unwrap();
        assert_eq!(text, "Ç\n");
        assert_eq!(encode_text(&text, "cp437").unwrap(), bytes);
    }

    #[test]
    fn unmappable_text_is_reported_instead_of_replaced() {
        let error = encode_text("日本語", "windows-1252").expect_err("not encodable");
        assert!(error.contains("cannot be saved"), "{error}");
    }

    #[test]
    fn an_unknown_encoding_is_an_error() {
        let error = encode_text("x", "definitely-not-a-codec").expect_err("unknown codec");
        assert!(error.contains("Unknown encoding"), "{error}");
        assert!(decode_with_encoding(b"x", "definitely-not-a-codec").is_err());
    }

    #[test]
    fn utf8_text_is_left_alone() {
        let (text, encoding, binary) = decode_text("plain\n".as_bytes());
        assert_eq!(text, "plain\n");
        assert_eq!(encoding, "utf8");
        assert!(!binary);
    }
}
