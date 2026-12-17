use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::Path;

use crate::time_util::now_iso_utc;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CameraKeyEntry {
    #[serde(default)]
    pub section: Option<String>,
    pub hash: String,
    pub name: String,
    pub key: String,
    #[serde(default)]
    pub reformers: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum DiffSectionName {
    KeyDiffs,
    AxisDiffs,
}

impl DiffSectionName {
    fn as_str(self) -> &'static str {
        match self {
            Self::KeyDiffs => "keyDiffs",
            Self::AxisDiffs => "axisDiffs",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UnbindHashes {
    key_diffs: Vec<String>,
    axis_diffs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupFileItem {
    rel_path: String,
    existed: bool,
    backup_file: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupManifest {
    created_at: String,
    #[serde(default)]
    unbind_hashes: Option<UnbindHashes>,
    files: Vec<BackupFileItem>,
}

#[derive(Debug, Clone)]
struct DiffEntrySpan {
    hash: String,
    line_start: usize,
    end_after_comma: usize,
    end_with_newline: usize,
    raw_entry: String,
}

#[derive(Debug, Clone)]
struct DiffSectionSpan {
    line_start: usize,
    open_brace: usize,
    end_with_newline: usize,
    entries: Vec<DiffEntrySpan>,
    entry_map: HashMap<String, usize>,
}

fn find_matching_brace_raw(text: &str, open_idx: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut depth = 0usize;
    let mut in_string: Option<u8> = None;
    let mut i = open_idx;
    while i < bytes.len() {
        let ch = bytes[i];
        if let Some(q) = in_string {
            if ch == b'\\' {
                i += 2;
                continue;
            }
            if ch == q {
                in_string = None;
            }
            i += 1;
            continue;
        }
        if ch == b'"' || ch == b'\'' {
            in_string = Some(ch);
        } else if ch == b'{' {
            depth += 1;
        } else if ch == b'}' {
            depth = depth.saturating_sub(1);
            if depth == 0 {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

fn parse_lua_quoted_string(text: &str, quote_idx: usize) -> Option<(String, usize)> {
    let bytes = text.as_bytes();
    let quote_char = *bytes.get(quote_idx)?;
    if quote_char != b'"' && quote_char != b'\'' {
        return None;
    }
    let mut out = String::new();
    let mut i = quote_idx + 1;
    while i < bytes.len() {
        let ch = bytes[i];
        if ch == b'\\' && i + 1 < bytes.len() {
            let next_ch = text[i + 1..].chars().next()?;
            out.push(next_ch);
            i += 1 + next_ch.len_utf8();
            continue;
        }
        if ch == quote_char {
            return Some((out, i + 1));
        }
        let c = text[i..].chars().next()?;
        out.push(c);
        i += c.len_utf8();
    }
    None
}

fn scan_line_start(text: &str, idx: usize) -> usize {
    let bytes = text.as_bytes();
    let mut pos = idx;
    while pos > 0 && (bytes[pos - 1] == b' ' || bytes[pos - 1] == b'\t') {
        pos -= 1;
    }
    pos
}

fn scan_trailing_end(text: &str, close_brace: usize) -> (usize, usize) {
    let bytes = text.as_bytes();
    let mut end_after_comma = close_brace + 1;
    while end_after_comma < bytes.len()
        && (bytes[end_after_comma] == b' ' || bytes[end_after_comma] == b'\t')
    {
        end_after_comma += 1;
    }
    if end_after_comma < bytes.len() && bytes[end_after_comma] == b',' {
        end_after_comma += 1;
    } else {
        end_after_comma = close_brace + 1;
    }

    let mut end_with_newline = end_after_comma;
    while end_with_newline < bytes.len()
        && (bytes[end_with_newline] == b' ' || bytes[end_with_newline] == b'\t')
    {
        end_with_newline += 1;
    }
    if end_with_newline < bytes.len() && bytes[end_with_newline] == b'\r' {
        end_with_newline += 1;
    }
    if end_with_newline < bytes.len() && bytes[end_with_newline] == b'\n' {
        end_with_newline += 1;
    }
    (end_after_comma, end_with_newline)
}

#[derive(Debug)]
struct TopLevelEntry {
    key: String,
    line_start: usize,
    block_open: usize,
    block_close: usize,
    end_after_comma: usize,
    end_with_newline: usize,
}

fn parse_top_level_table_entries(
    text: &str,
    open_brace: usize,
    close_brace: usize,
) -> Vec<TopLevelEntry> {
    let bytes = text.as_bytes();
    let mut results = Vec::new();
    let mut i = open_brace + 1;

    while i < close_brace {
        let ch = bytes[i];
        if matches!(ch, b' ' | b'\t' | b'\r' | b'\n' | b',') {
            i += 1;
            continue;
        }
        if ch == b'-' && i + 1 < close_brace && bytes[i + 1] == b'-' {
            let Some(nl_rel) = text[i..].find('\n') else {
                break;
            };
            let nl = i + nl_rel;
            if nl >= close_brace {
                break;
            }
            i = nl + 1;
            continue;
        }
        if ch == b'[' {
            let key_start = i;
            let mut p = i + 1;
            while p < close_brace && (bytes[p] == b' ' || bytes[p] == b'\t') {
                p += 1;
            }
            if let Some((key, next_idx)) = parse_lua_quoted_string(text, p) {
                p = next_idx;
                while p < close_brace && (bytes[p] == b' ' || bytes[p] == b'\t') {
                    p += 1;
                }
                if p < close_brace && bytes[p] == b']' {
                    p += 1;
                    while p < close_brace && bytes[p].is_ascii_whitespace() {
                        p += 1;
                    }
                    if p < close_brace && bytes[p] == b'=' {
                        p += 1;
                        while p < close_brace && bytes[p].is_ascii_whitespace() {
                            p += 1;
                        }
                        if p < close_brace && bytes[p] == b'{' {
                            if let Some(block_close) = find_matching_brace_raw(text, p) {
                                if block_close <= close_brace {
                                    let (end_after_comma, end_with_newline) =
                                        scan_trailing_end(text, block_close);
                                    results.push(TopLevelEntry {
                                        key,
                                        line_start: scan_line_start(text, key_start),
                                        block_open: p,
                                        block_close,
                                        end_after_comma,
                                        end_with_newline,
                                    });
                                    i = end_after_comma;
                                    continue;
                                }
                            }
                        }
                    }
                }
            }
        }
        if ch == b'"' || ch == b'\'' {
            i = parse_lua_quoted_string(text, i)
                .map(|(_, next)| next)
                .unwrap_or(i + 1);
            continue;
        }
        if ch == b'{' {
            i = find_matching_brace_raw(text, i)
                .map(|c| c + 1)
                .unwrap_or(i + 1);
            continue;
        }
        let step = text[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        i += step;
    }

    results
}

fn parse_diff_sections(text: &str) -> (HashMap<DiffSectionName, DiffSectionSpan>, bool) {
    let mut sections = HashMap::new();
    let mut has_other = false;
    let diff_re = Regex::new(r"local\s+diff\s*=\s*\{").unwrap();
    let Some(m) = diff_re.find(text) else {
        return (sections, has_other);
    };
    let diff_open = m.end() - 1;
    let Some(diff_close) = find_matching_brace_raw(text, diff_open) else {
        return (sections, has_other);
    };

    for sec in parse_top_level_table_entries(text, diff_open, diff_close) {
        let sec_kind = match sec.key.as_str() {
            "keyDiffs" => DiffSectionName::KeyDiffs,
            "axisDiffs" => DiffSectionName::AxisDiffs,
            _ => {
                if !parse_top_level_table_entries(text, sec.block_open, sec.block_close).is_empty()
                {
                    has_other = true;
                }
                continue;
            }
        };
        let raw_entries = parse_top_level_table_entries(text, sec.block_open, sec.block_close);
        let mut entries = Vec::with_capacity(raw_entries.len());
        let mut entry_map = HashMap::with_capacity(raw_entries.len());
        for (idx, child) in raw_entries.into_iter().enumerate() {
            entry_map.insert(child.key.clone(), idx);
            entries.push(DiffEntrySpan {
                hash: child.key,
                line_start: child.line_start,
                end_after_comma: child.end_after_comma,
                end_with_newline: child.end_with_newline,
                raw_entry: text[child.line_start..child.end_after_comma].to_string(),
            });
        }
        sections.insert(
            sec_kind,
            DiffSectionSpan {
                line_start: sec.line_start,
                open_brace: sec.block_open,
                end_with_newline: sec.end_with_newline,
                entries,
                entry_map,
            },
        );
    }

    (sections, has_other)
}

fn supplemental_camera_keys() -> Vec<CameraKeyEntry> {
    (0..10u32)
        .map(|idx| CameraKeyEntry {
            section: None,
            hash: format!("d{}pnilu406cdnilvdnilvpnilvunil", 396 + idx),
            name: format!("Custom Snap View  {idx}"),
            key: format!("Num{idx}"),
            reformers: vec!["LWin".to_string()],
        })
        .collect()
}

fn strip_added_block_in_entry(entry_text: &str) -> String {
    let added_re = Regex::new(r#"[\t ]*\["added"\]\s*=\s*\{"#).unwrap();
    let Some(m) = added_re.find(entry_text) else {
        return entry_text.to_string();
    };
    let open_idx = m.end() - 1;
    let Some(close_idx) = find_matching_brace_raw(entry_text, open_idx) else {
        return entry_text.to_string();
    };
    let bytes = entry_text.as_bytes();
    let mut end_idx = close_idx + 1;
    while end_idx < bytes.len() && matches!(bytes[end_idx], b',' | b'\r' | b'\n') {
        let ch = bytes[end_idx];
        end_idx += 1;
        if ch == b'\n' {
            break;
        }
    }
    format!("{}{}", &entry_text[..m.start()], &entry_text[end_idx..])
}

fn lua_quote(s: &str) -> String {
    let escaped = s.replace('\\', "\\\\").replace('"', "\\\"");
    format!("\"{escaped}\"")
}

fn build_removed_entry_lua(entry: &CameraKeyEntry) -> String {
    let mut lines = vec![
        format!("\t\t[{}] = {{", lua_quote(&entry.hash)),
        format!("\t\t\t[\"name\"] = {},", lua_quote(&entry.name)),
        "\t\t\t[\"removed\"] = {".to_string(),
        "\t\t\t\t[1] = {".to_string(),
        format!("\t\t\t\t\t[\"key\"] = {},", lua_quote(&entry.key)),
    ];
    if !entry.reformers.is_empty() {
        lines.push("\t\t\t\t\t[\"reformers\"] = {".to_string());
        for (idx, r) in entry.reformers.iter().enumerate() {
            lines.push(format!("\t\t\t\t\t\t[{}] = {},", idx + 1, lua_quote(r)));
        }
        lines.push("\t\t\t\t\t},".to_string());
    }
    lines.push("\t\t\t\t},".to_string());
    lines.push("\t\t\t},".to_string());
    lines.push("\t\t},".to_string());
    lines.join("\n")
}

fn patch_diff_section(
    existing_content: &str,
    section_name: DiffSectionName,
    entries: &[CameraKeyEntry],
) -> String {
    if entries.is_empty() {
        return existing_content.to_string();
    }

    let section_token = format!("[\"{}\"]", section_name.as_str());
    if existing_content.is_empty() || !existing_content.contains("local diff") {
        let body = entries
            .iter()
            .map(build_removed_entry_lua)
            .collect::<Vec<_>>()
            .join("\n");
        return format!("local diff = {{\n\t{section_token} = {{\n{body}\n\t}},\n}}\nreturn diff\n");
    }

    let mut updated = existing_content.to_string();
    for entry in entries {
        let hash_header = format!("[{}]", lua_quote(&entry.hash));
        let Some(h_idx) = updated.find(&hash_header) else {
            continue;
        };
        let Some(eq_rel) = updated[h_idx..].find('=') else {
            continue;
        };
        let eq_idx = h_idx + eq_rel;
        let Some(open_rel) = updated[eq_idx..].find('{') else {
            continue;
        };
        let open_idx = eq_idx + open_rel;
        let Some(close_idx) = find_matching_brace_raw(&updated, open_idx) else {
            continue;
        };
        let block = &updated[open_idx..=close_idx];
        let cleaned = strip_added_block_in_entry(block);
        if cleaned != block {
            updated = format!("{}{}{}", &updated[..open_idx], cleaned, &updated[close_idx + 1..]);
        }
    }

    let Some(section_idx) = updated.find(&section_token) else {
        let diff_re = Regex::new(r"local\s+diff\s*=\s*\{").unwrap();
        let Some(dm) = diff_re.find(&updated) else {
            return updated;
        };
        let diff_open = dm.end() - 1;
        let body = entries
            .iter()
            .map(build_removed_entry_lua)
            .collect::<Vec<_>>()
            .join("\n");
        let section_text = format!("\n\t{section_token} = {{\n{body}\n\t}},");
        return format!(
            "{}{}{}",
            &updated[..diff_open + 1],
            section_text,
            &updated[diff_open + 1..]
        );
    };

    let Some(open_rel) = updated[section_idx..].find('{') else {
        return updated;
    };
    let open_brace = section_idx + open_rel;
    let missing: Vec<&CameraKeyEntry> = entries
        .iter()
        .filter(|e| !updated.contains(&format!("[{}]", lua_quote(&e.hash))))
        .collect();
    if missing.is_empty() {
        return updated;
    }

    let insert_text = format!(
        "\n{}",
        missing
            .into_iter()
            .map(build_removed_entry_lua)
            .collect::<Vec<_>>()
            .join("\n")
    );
    format!(
        "{}{}{}",
        &updated[..open_brace + 1],
        insert_text,
        &updated[open_brace + 1..]
    )
}

pub fn patch_keyboard_diff_lua(existing_content: &str, entries: &[CameraKeyEntry]) -> String {
    patch_diff_section(existing_content, DiffSectionName::KeyDiffs, entries)
}

pub fn patch_mouse_diff_lua(existing_content: &str, entries: &[CameraKeyEntry]) -> String {
    let key_entries: Vec<CameraKeyEntry> = entries
        .iter()
        .filter(|e| e.section.as_deref().unwrap_or("keyDiffs") == "keyDiffs")
        .cloned()
        .collect();
    let axis_entries: Vec<CameraKeyEntry> = entries
        .iter()
        .filter(|e| e.section.as_deref() == Some("axisDiffs"))
        .cloned()
        .collect();
    let out = patch_diff_section(existing_content, DiffSectionName::KeyDiffs, &key_entries);
    patch_diff_section(&out, DiffSectionName::AxisDiffs, &axis_entries)
}

pub fn restore_diff_lua_content(
    current_content: &str,
    original_content: &str,
    managed_key_hashes: &HashSet<String>,
    managed_axis_hashes: &HashSet<String>,
) -> (String, bool) {
    if current_content.is_empty() || !current_content.contains("local diff") {
        let (orig_secs, orig_other) = parse_diff_sections(original_content);
        let has_any = orig_other || orig_secs.values().any(|s| !s.entries.is_empty());
        return (original_content.to_string(), has_any);
    }

    let (orig_parsed, _) = parse_diff_sections(original_content);
    let (cur_parsed, _) = parse_diff_sections(current_content);
    let added_re = Regex::new(r#"\["added"\]\s*="#).unwrap();
    let diff_re = Regex::new(r"local\s+diff\s*=\s*\{").unwrap();

    let mut edits: Vec<(usize, usize, String)> = Vec::new();

    for section_name in [DiffSectionName::KeyDiffs, DiffSectionName::AxisDiffs] {
        let hashes = match section_name {
            DiffSectionName::KeyDiffs => managed_key_hashes,
            DiffSectionName::AxisDiffs => managed_axis_hashes,
        };
        let orig_section = orig_parsed.get(&section_name);
        let cur_section = cur_parsed.get(&section_name);

        if let Some(cur_sec) = cur_section {
            for cur_entry in &cur_sec.entries {
                if !hashes.contains(&cur_entry.hash) {
                    continue;
                }
                if let Some(orig_entry) = orig_section
                    .and_then(|os| os.entry_map.get(&cur_entry.hash).map(|&i| &os.entries[i]))
                {
                    edits.push((
                        cur_entry.line_start,
                        cur_entry.end_after_comma,
                        orig_entry.raw_entry.clone(),
                    ));
                } else if !added_re.is_match(&cur_entry.raw_entry) {
                    edits.push((cur_entry.line_start, cur_entry.end_with_newline, String::new()));
                }
            }

            if let Some(orig_sec) = orig_section {
                let missing_orig: Vec<&DiffEntrySpan> = orig_sec
                    .entries
                    .iter()
                    .filter(|oe| {
                        hashes.contains(&oe.hash) && !cur_sec.entry_map.contains_key(&oe.hash)
                    })
                    .collect();
                if !missing_orig.is_empty() {
                    let repl = format!(
                        "\n{}",
                        missing_orig
                            .into_iter()
                            .map(|e| e.raw_entry.as_str())
                            .collect::<Vec<_>>()
                            .join("\n")
                    );
                    edits.push((cur_sec.open_brace + 1, cur_sec.open_brace + 1, repl));
                }
            }
        } else if let Some(orig_sec) = orig_section {
            let orig_managed: Vec<&DiffEntrySpan> = orig_sec
                .entries
                .iter()
                .filter(|oe| hashes.contains(&oe.hash))
                .collect();
            if !orig_managed.is_empty() {
                if let Some(dm) = diff_re.find(current_content) {
                    let diff_open = dm.end() - 1;
                    let body = orig_managed
                        .into_iter()
                        .map(|e| e.raw_entry.as_str())
                        .collect::<Vec<_>>()
                        .join("\n");
                    edits.push((
                        diff_open + 1,
                        diff_open + 1,
                        format!("\n\t[\"{}\"] = {{\n{body}\n\t}},", section_name.as_str()),
                    ));
                }
            }
        }
    }

    edits.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    let mut merged = current_content.to_string();
    for (start, end, replacement) in edits {
        merged = format!("{}{}{}", &merged[..start], replacement, &merged[end..]);
    }

    let (mut final_parsed, mut has_other) = parse_diff_sections(&merged);
    let mut empty_deletes: Vec<(usize, usize)> = final_parsed
        .iter()
        .filter_map(|(sec_name, sec_span)| {
            if sec_span.entries.is_empty() && !orig_parsed.contains_key(sec_name) {
                Some((sec_span.line_start, sec_span.end_with_newline))
            } else {
                None
            }
        })
        .collect();
    if !empty_deletes.is_empty() {
        empty_deletes.sort_by(|a, b| b.0.cmp(&a.0));
        for (start, end) in empty_deletes {
            merged = format!("{}{}", &merged[..start], &merged[end..]);
        }
        let reparsed = parse_diff_sections(&merged);
        final_parsed = reparsed.0;
        has_other = reparsed.1;
    }

    let has_remaining = has_other || final_parsed.values().any(|s| !s.entries.is_empty());
    (merged, has_remaining)
}

fn backup_dir(dcs_saved_games_dir: &Path) -> PathBufBuf {
    dcs_saved_games_dir
        .join("Scripts")
        .join("DCSBetterCamera")
        .join("input_backup")
}

type PathBufBuf = std::path::PathBuf;

fn keys_json_path(dcs_saved_games_dir: &Path) -> PathBufBuf {
    dcs_saved_games_dir
        .join("Scripts")
        .join("DCSBetterCamera")
        .join("camera_view_keys.json")
}

fn mouse_keys_json_path(dcs_saved_games_dir: &Path) -> PathBufBuf {
    dcs_saved_games_dir
        .join("Scripts")
        .join("DCSBetterCamera")
        .join("camera_mouse_keys.json")
}

fn read_managed_hashes(
    dcs_saved_games_dir: &Path,
    manifest: Option<&BackupManifest>,
) -> (HashSet<String>, HashSet<String>) {
    let mut key_diffs: HashSet<String> = supplemental_camera_keys()
        .into_iter()
        .map(|s| s.hash)
        .collect();
    let mut axis_diffs = HashSet::new();

    if let Some(m) = manifest {
        if let Some(uh) = &m.unbind_hashes {
            key_diffs.extend(uh.key_diffs.iter().cloned());
            axis_diffs.extend(uh.axis_diffs.iter().cloned());
        }
    }

    if let Ok(raw) = fs::read_to_string(keys_json_path(dcs_saved_games_dir)) {
        if let Ok(parsed) = serde_json::from_str::<Vec<CameraKeyEntry>>(&raw) {
            for e in parsed {
                if !e.hash.is_empty() {
                    key_diffs.insert(e.hash);
                }
            }
        }
    }

    if let Ok(raw) = fs::read_to_string(mouse_keys_json_path(dcs_saved_games_dir)) {
        if let Ok(parsed) = serde_json::from_str::<Vec<CameraKeyEntry>>(&raw) {
            for e in parsed {
                if e.hash.is_empty() {
                    continue;
                }
                if e.section.as_deref() == Some("axisDiffs") {
                    axis_diffs.insert(e.hash);
                } else {
                    key_diffs.insert(e.hash);
                }
            }
        }
    }

    (key_diffs, axis_diffs)
}

pub fn get_key_unbind_status(dcs_saved_games_dir: &Path) -> (bool, bool, bool) {
    let ready = keys_json_path(dcs_saved_games_dir).exists();
    let backup_exists = backup_dir(dcs_saved_games_dir).join("manifest.json").exists();
    (ready, backup_exists, backup_exists)
}

fn relative_string(base: &Path, target: &Path) -> String {
    target
        .strip_prefix(base)
        .unwrap_or(target)
        .to_string_lossy()
        .to_string()
}

pub fn unbind_camera_keys(dcs_saved_games_dir: &Path) -> Result<usize, String> {
    let keys_path = keys_json_path(dcs_saved_games_dir);
    if !keys_path.exists() {
        return Err("Camera key list not exported yet. Launch DCS once into a mission so DCSBetterCameraHook.lua can generate camera_view_keys.json.".to_string());
    }
    let raw_entries: Vec<CameraKeyEntry> =
        serde_json::from_str(&fs::read_to_string(&keys_path).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    if raw_entries.is_empty() {
        return Err("camera_view_keys.json is empty".to_string());
    }

    let seen_hashes: HashSet<String> = raw_entries.iter().map(|e| e.hash.clone()).collect();
    let mut entries = raw_entries;
    for sup in supplemental_camera_keys() {
        if !seen_hashes.contains(&sup.hash) {
            entries.push(sup);
        }
    }

    let mouse_entries: Vec<CameraKeyEntry> = fs::read_to_string(mouse_keys_json_path(dcs_saved_games_dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let key_hash_set: BTreeSet<String> = entries
        .iter()
        .map(|e| e.hash.clone())
        .chain(
            mouse_entries
                .iter()
                .filter(|e| e.section.as_deref().unwrap_or("keyDiffs") == "keyDiffs")
                .map(|e| e.hash.clone()),
        )
        .collect();
    let axis_hash_set: BTreeSet<String> = mouse_entries
        .iter()
        .filter(|e| e.section.as_deref() == Some("axisDiffs"))
        .map(|e| e.hash.clone())
        .collect();

    let input_root = dcs_saved_games_dir.join("Config").join("Input");
    let mut kb_targets = BTreeSet::new();
    let mut mouse_targets = BTreeSet::new();
    kb_targets.insert(input_root.join("Default").join("keyboard").join("Keyboard.diff.lua"));
    if !mouse_entries.is_empty() {
        mouse_targets.insert(input_root.join("Default").join("mouse").join("Mouse.diff.lua"));
    }
    if let Ok(read_dir) = fs::read_dir(&input_root) {
        for ent in read_dir.flatten() {
            if !ent.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            kb_targets.insert(ent.path().join("keyboard").join("Keyboard.diff.lua"));
            if !mouse_entries.is_empty() {
                mouse_targets.insert(ent.path().join("mouse").join("Mouse.diff.lua"));
            }
        }
    }

    let bak_dir = backup_dir(dcs_saved_games_dir);
    let manifest_path = bak_dir.join("manifest.json");
    if manifest_path.exists() {
        let mut existing_manifest: BackupManifest =
            serde_json::from_str(&fs::read_to_string(&manifest_path).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        let (merged_keys, merged_axes) =
            read_managed_hashes(dcs_saved_games_dir, Some(&existing_manifest));
        let tracked: HashSet<String> = existing_manifest
            .files
            .iter()
            .map(|f| f.rel_path.clone())
            .collect();
        let mut next_bak_idx = existing_manifest.files.len();
        let mut updated_count = 0usize;

        for item in &existing_manifest.files {
            let target_path = dcs_saved_games_dir.join(&item.rel_path);
            let orig_raw = if item.existed {
                item.backup_file
                    .as_ref()
                    .and_then(|bf| fs::read_to_string(bak_dir.join(bf)).ok())
                    .unwrap_or_default()
            } else {
                String::new()
            };
            let base_content = if let Ok(cur) = fs::read_to_string(&target_path) {
                restore_diff_lua_content(&cur, &orig_raw, &merged_keys, &merged_axes).0
            } else {
                orig_raw
            };
            if let Some(parent) = target_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let is_mouse = item.rel_path.to_ascii_lowercase().ends_with("mouse.diff.lua");
            if is_mouse && !mouse_entries.is_empty() {
                fs::write(&target_path, patch_mouse_diff_lua(&base_content, &mouse_entries))
                    .map_err(|e| e.to_string())?;
                updated_count += 1;
            } else if !is_mouse {
                fs::write(&target_path, patch_keyboard_diff_lua(&base_content, &entries))
                    .map_err(|e| e.to_string())?;
                updated_count += 1;
            }
        }

        for file_path in kb_targets.iter().chain(mouse_targets.iter()) {
            let rel_path = relative_string(dcs_saved_games_dir, file_path);
            if tracked.contains(&rel_path) {
                continue;
            }
            let is_mouse = rel_path.to_ascii_lowercase().ends_with("mouse.diff.lua");
            let existed = file_path.exists();
            let raw = if existed {
                fs::read_to_string(file_path).unwrap_or_default()
            } else {
                String::new()
            };
            let backup_file = if existed {
                let bf = format!(
                    "{}.diff.{next_bak_idx}.bak",
                    if is_mouse { "Mouse" } else { "Keyboard" }
                );
                next_bak_idx += 1;
                fs::write(bak_dir.join(&bf), &raw).map_err(|e| e.to_string())?;
                Some(bf)
            } else {
                if let Some(parent) = file_path.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                None
            };
            let patched = if is_mouse {
                patch_mouse_diff_lua(&raw, &mouse_entries)
            } else {
                patch_keyboard_diff_lua(&raw, &entries)
            };
            fs::write(file_path, patched).map_err(|e| e.to_string())?;
            existing_manifest.files.push(BackupFileItem {
                rel_path,
                existed,
                backup_file,
            });
            updated_count += 1;
        }

        let combined_keys: BTreeSet<String> = merged_keys.into_iter().chain(key_hash_set).collect();
        let combined_axes: BTreeSet<String> = merged_axes.into_iter().chain(axis_hash_set).collect();
        existing_manifest.unbind_hashes = Some(UnbindHashes {
            key_diffs: combined_keys.into_iter().collect(),
            axis_diffs: combined_axes.into_iter().collect(),
        });
        fs::write(
            &manifest_path,
            serde_json::to_string_pretty(&existing_manifest).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        return Ok(updated_count);
    }

    fs::create_dir_all(&input_root).map_err(|e| e.to_string())?;
    fs::create_dir_all(&bak_dir).map_err(|e| e.to_string())?;

    let mut manifest = BackupManifest {
        created_at: now_iso_utc(),
        unbind_hashes: Some(UnbindHashes {
            key_diffs: key_hash_set.into_iter().collect(),
            axis_diffs: axis_hash_set.into_iter().collect(),
        }),
        files: Vec::new(),
    };

    let mut idx = 0usize;
    let all_targets: Vec<(&PathBufBuf, bool)> = kb_targets
        .iter()
        .map(|p| (p, false))
        .chain(mouse_targets.iter().map(|p| (p, true)))
        .collect();

    for (file_path, is_mouse) in all_targets {
        let rel_path = relative_string(dcs_saved_games_dir, file_path);
        let existed = file_path.exists();
        let backup_file = if existed {
            let raw = fs::read_to_string(file_path).map_err(|e| e.to_string())?;
            let bf = format!(
                "{}.diff.{idx}.bak",
                if is_mouse { "Mouse" } else { "Keyboard" }
            );
            idx += 1;
            fs::write(bak_dir.join(&bf), &raw).map_err(|e| e.to_string())?;
            let patched = if is_mouse {
                patch_mouse_diff_lua(&raw, &mouse_entries)
            } else {
                patch_keyboard_diff_lua(&raw, &entries)
            };
            fs::write(file_path, patched).map_err(|e| e.to_string())?;
            Some(bf)
        } else {
            if let Some(parent) = file_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let patched = if is_mouse {
                patch_mouse_diff_lua("", &mouse_entries)
            } else {
                patch_keyboard_diff_lua("", &entries)
            };
            fs::write(file_path, patched).map_err(|e| e.to_string())?;
            None
        };
        manifest.files.push(BackupFileItem {
            rel_path,
            existed,
            backup_file,
        });
    }

    let count = manifest.files.len();
    fs::write(
        &manifest_path,
        serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    Ok(count)
}

pub fn restore_camera_keys(dcs_saved_games_dir: &Path) -> Result<usize, String> {
    let bak_dir = backup_dir(dcs_saved_games_dir);
    let manifest_path = bak_dir.join("manifest.json");
    if !manifest_path.exists() {
        return Ok(0);
    }

    let manifest: BackupManifest =
        serde_json::from_str(&fs::read_to_string(&manifest_path).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    let (managed_keys, managed_axes) = read_managed_hashes(dcs_saved_games_dir, Some(&manifest));

    let mut restored_count = 0usize;
    for item in &manifest.files {
        let target_path = dcs_saved_games_dir.join(&item.rel_path);
        let bak_path = if item.existed {
            item.backup_file.as_ref().map(|bf| bak_dir.join(bf))
        } else {
            None
        };
        let orig_raw = bak_path
            .as_ref()
            .and_then(|bp| fs::read_to_string(bp).ok())
            .unwrap_or_default();

        if item.existed {
            let Some(bp) = bak_path.filter(|p| p.exists()) else {
                continue;
            };
            if let Some(parent) = target_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            if !target_path.exists() {
                fs::copy(bp, &target_path).map_err(|e| e.to_string())?;
            } else {
                let cur_raw = fs::read_to_string(&target_path).map_err(|e| e.to_string())?;
                let (content, _) =
                    restore_diff_lua_content(&cur_raw, &orig_raw, &managed_keys, &managed_axes);
                fs::write(&target_path, content).map_err(|e| e.to_string())?;
            }
            restored_count += 1;
        } else {
            if !target_path.exists() {
                continue;
            }
            let cur_raw = fs::read_to_string(&target_path).map_err(|e| e.to_string())?;
            let (content, has_remaining) =
                restore_diff_lua_content(&cur_raw, "", &managed_keys, &managed_axes);
            if has_remaining {
                fs::write(&target_path, content).map_err(|e| e.to_string())?;
            } else {
                let _ = fs::remove_file(&target_path);
            }
            restored_count += 1;
        }
    }

    let _ = fs::remove_dir_all(&bak_dir);
    Ok(restored_count)
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::time_util::now_epoch_ms;

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("dcs-cam-{tag}-{}", now_epoch_ms()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn backs_up_unbinds_and_restores_keyboard_diff_cleanly() {
        let dir = temp_dir("unbind");
        let mod_dir = dir.join("Scripts").join("DCSBetterCamera");
        fs::create_dir_all(&mod_dir).unwrap();
        fs::write(
            mod_dir.join("camera_view_keys.json"),
            r#"[{"hash":"dnilp19u20cdnilvdnilvpnilvunil","name":"View Left slow","key":"Num4","reformers":[]}]"#,
        )
        .unwrap();

        let f16_dir = dir.join("Config").join("Input").join("F-16C_50").join("keyboard");
        fs::create_dir_all(&f16_dir).unwrap();
        let f16_path = f16_dir.join("Keyboard.diff.lua");
        let original_f16 = "local diff = {\n\t[\"keyDiffs\"] = {\n\t\t[\"d123pnilunilcdnilvdnilvpnilvunil\"] = {\n\t\t\t[\"name\"] = \"Existing User Bind\",\n\t\t},\n\t\t[\"d405pnilu406cdnilvdnilvpnilvunil\"] = {\n\t\t\t[\"added\"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t[\"key\"] = \"Num9\",\n\t\t\t\t},\n\t\t\t},\n\t\t\t[\"name\"] = \"Custom Snap View  9\",\n\t\t\t[\"removed\"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t[\"key\"] = \"Num9\",\n\t\t\t\t\t[\"reformers\"] = {\n\t\t\t\t\t\t[1] = \"LWin\",\n\t\t\t\t\t},\n\t\t\t\t},\n\t\t\t},\n\t\t},\n\t},\n}\nreturn diff\n";
        fs::write(&f16_path, original_f16).unwrap();

        let modified = unbind_camera_keys(&dir).unwrap();
        assert_eq!(modified, 2);
        assert!(get_key_unbind_status(&dir).1);

        let patched = fs::read_to_string(&f16_path).unwrap();
        assert!(patched.contains("Existing User Bind"));
        assert!(patched.contains("dnilp19u20cdnilvdnilvpnilvunil"));
        assert!(!patched.contains("[\"added\"]"));

        let restored = restore_camera_keys(&dir).unwrap();
        assert_eq!(restored, 2);
        assert_eq!(fs::read_to_string(&f16_path).unwrap(), original_f16);
        assert!(!dir.join("Config").join("Input").join("Default").join("keyboard").join("Keyboard.diff.lua").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn preserves_post_unbind_user_binds_across_reapply_and_restore() {
        let dir = temp_dir("preserve");
        let mod_dir = dir.join("Scripts").join("DCSBetterCamera");
        fs::create_dir_all(&mod_dir).unwrap();
        fs::write(
            mod_dir.join("camera_view_keys.json"),
            r#"[{"hash":"dnilp19u20cdnilvdnilvpnilvunil","name":"View Left slow","key":"Num4","reformers":[]}]"#,
        )
        .unwrap();

        let f18_dir = dir.join("Config").join("Input").join("FA-18C_hornet").join("keyboard");
        fs::create_dir_all(&f18_dir).unwrap();
        let f18_path = f18_dir.join("Keyboard.diff.lua");
        let orig_f18 = "local diff = {\n\t[\"keyDiffs\"] = {\n\t\t[\"d405pnilu406cdnilvdnilvpnilvunil\"] = {\n\t\t\t[\"added\"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t[\"key\"] = \"F15\",\n\t\t\t\t},\n\t\t\t},\n\t\t\t[\"name\"] = \"Custom Snap View  9\",\n\t\t},\n\t},\n}\nreturn diff\n";
        fs::write(&f18_path, orig_f18).unwrap();

        unbind_camera_keys(&dir).unwrap();

        let default_kb = dir.join("Config").join("Input").join("Default").join("keyboard").join("Keyboard.diff.lua");
        let cur_f18 = fs::read_to_string(&f18_path).unwrap().replace(
            "\t[\"keyDiffs\"] = {",
            "\t[\"keyDiffs\"] = {\n\t\t[\"d84pnilunilcdnilvdnilvpnilvunil\"] = {\n\t\t\t[\"added\"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t[\"key\"] = \"M\",\n\t\t\t\t},\n\t\t\t},\n\t\t\t[\"name\"] = \"Master Arm Switch\",\n\t\t},",
        );
        fs::write(&f18_path, cur_f18).unwrap();
        let cur_def = fs::read_to_string(&default_kb).unwrap().replace(
            "\t[\"keyDiffs\"] = {",
            "\t[\"keyDiffs\"] = {\n\t\t[\"d350pnilu351cdnilvdnilvpnilvunil\"] = {\n\t\t\t[\"added\"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t[\"key\"] = \"Space\",\n\t\t\t\t},\n\t\t\t},\n\t\t\t[\"name\"] = \"Weapon Release\",\n\t\t},",
        );
        fs::write(&default_kb, cur_def).unwrap();

        unbind_camera_keys(&dir).unwrap();
        assert!(fs::read_to_string(&f18_path).unwrap().contains("Master Arm Switch"));
        assert!(fs::read_to_string(&default_kb).unwrap().contains("Weapon Release"));

        restore_camera_keys(&dir).unwrap();
        let restored_f18 = fs::read_to_string(&f18_path).unwrap();
        assert!(restored_f18.contains("Master Arm Switch"));
        assert!(restored_f18.contains("[\"key\"] = \"F15\""));
        assert!(!restored_f18.contains("dnilp19u20cdnilvdnilvpnilvunil"));
        let restored_def = fs::read_to_string(&default_kb).unwrap();
        assert!(restored_def.contains("Weapon Release"));
        assert!(!restored_def.contains("dnilp19u20cdnilvdnilvpnilvunil"));
        let _ = fs::remove_dir_all(&dir);
    }
}
