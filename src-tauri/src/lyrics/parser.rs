use std::fmt::Write as _;

use roxmltree::{Document, Node, ParsingOptions};
use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::lyrics::models::{
    LyricsFormat, LyricsSyncKind, ParsedLyrics, ParsedLyricsLine, ParsedLyricsWord,
    MAX_LYRICS_OFFSET_MS, MAX_RAW_LYRICS_BYTES, MIN_LYRICS_OFFSET_MS, PARSED_LYRICS_SCHEMA_VERSION,
};

const MAX_TIMESTAMP_MS: i64 = 24 * 60 * 60 * 1000; // 24 hours sanity ceiling for a single track.
const MAX_TTML_NODES: u32 = 20_000;
const MAX_TTML_DEPTH: usize = 16;

const TTML_NS: &str = "http://www.w3.org/ns/ttml";
const XML_NS: &str = "http://www.w3.org/XML/1998/namespace";
const ITUNES_TTML_NS: &str = "http://music.apple.com/lyric-ttml-internal";

/// Structured metadata tags extracted from LRC/ELRC/TTML sources.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LyricsMetadata {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub by: Option<String>,
    pub creator_tool: Option<String>,
    pub creator_version: Option<String>,
    pub length_ms: Option<i64>,
    pub offset_ms: i64,
    pub language: Option<String>,
}

/// Output of parsing a bounded local lyrics payload.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ParsedLyricsDocument {
    pub format: LyricsFormat,
    pub sync_kind: LyricsSyncKind,
    pub parsed: ParsedLyrics,
    pub metadata: LyricsMetadata,
    pub warnings: Vec<String>,
}

/// Explicit parse failure categories so callers map cleanly to `LyricsStatus`
/// without confusing malformed/unsupported content with instrumental tracks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LyricsParseError {
    EmptyContent,
    SizeLimitExceeded,
    UnsupportedFormat(String),
    InvalidInput(String),
}

impl std::fmt::Display for LyricsParseError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::EmptyContent => f.write_str("Lyrics content is empty."),
            Self::SizeLimitExceeded => {
                f.write_str("Lyrics content exceeds the 1 MiB safety limit.")
            }
            Self::UnsupportedFormat(msg) => write!(f, "Unsupported lyrics format: {msg}"),
            Self::InvalidInput(msg) => write!(f, "Invalid lyrics content: {msg}"),
        }
    }
}

impl std::error::Error for LyricsParseError {}

impl LyricsParseError {
    pub fn to_app_error(&self, entity: &str) -> AppError {
        match self {
            Self::EmptyContent | Self::InvalidInput(_) => {
                AppError::validation(entity, "rawText", self.to_string())
            }
            Self::SizeLimitExceeded => AppError::validation(entity, "rawText", self.to_string()),
            Self::UnsupportedFormat(_) => AppError::unsupported_format(entity, self.to_string()),
        }
    }
}

/// Strips a leading UTF-8 BOM, normalizes CRLF/CR to LF, and enforces size/NUL checks.
pub fn normalize_lyrics_text(raw: &str) -> Result<String, LyricsParseError> {
    if raw.len() > MAX_RAW_LYRICS_BYTES {
        return Err(LyricsParseError::SizeLimitExceeded);
    }
    if raw.contains('\0') {
        return Err(LyricsParseError::UnsupportedFormat(
            "Binary content (NUL byte) is not supported as lyrics text.".to_string(),
        ));
    }
    let without_bom = raw.strip_prefix('\u{FEFF}').unwrap_or(raw);
    let normalized = without_bom.replace("\r\n", "\n").replace('\r', "\n");
    Ok(normalized)
}

/// Parses plain-text lyrics without fabricating timestamps.
/// Preserves intentional internal blank lines while trimming outer blank lines.
pub fn parse_plain_lyrics(raw: &str) -> Result<ParsedLyricsDocument, LyricsParseError> {
    let normalized = normalize_lyrics_text(raw)?;
    let raw_lines: Vec<&str> = normalized.split('\n').collect();

    let Some(first) = raw_lines.iter().position(|l| !l.trim().is_empty()) else {
        return Err(LyricsParseError::EmptyContent);
    };
    let last = raw_lines
        .iter()
        .rposition(|l| !l.trim().is_empty())
        .unwrap_or(first);

    let lines = raw_lines[first..=last]
        .iter()
        .map(|line| {
            let trimmed_end = line.trim_end_matches([' ', '\t']);
            ParsedLyricsLine {
                start_ms: None,
                end_ms: None,
                text: if trimmed_end.trim().is_empty() {
                    String::new()
                } else {
                    trimmed_end.to_string()
                },
                words: Vec::new(),
            }
        })
        .collect();

    Ok(ParsedLyricsDocument {
        format: LyricsFormat::Plain,
        sync_kind: LyricsSyncKind::Plain,
        parsed: ParsedLyrics {
            schema_version: PARSED_LYRICS_SCHEMA_VERSION,
            sync_kind: LyricsSyncKind::Plain,
            language: None,
            lines,
        },
        metadata: LyricsMetadata::default(),
        warnings: Vec::new(),
    })
}

/// Parses standard LRC or Enhanced LRC (word-level `<mm:ss.xx>` timestamps).
/// Automatically classifies output as `LineSynced` (`Lrc`) or `WordSynced` (`EnhancedLrc`).
pub fn parse_lrc_lyrics(raw: &str) -> Result<ParsedLyricsDocument, LyricsParseError> {
    parse_lrc_internal(raw, false)
}

/// Strictly parses Enhanced LRC and validates word-level timestamp ordering.
pub fn parse_enhanced_lrc_lyrics(raw: &str) -> Result<ParsedLyricsDocument, LyricsParseError> {
    parse_lrc_internal(raw, true)
}

fn parse_lrc_internal(
    raw: &str,
    strict_word_timing: bool,
) -> Result<ParsedLyricsDocument, LyricsParseError> {
    let normalized = normalize_lyrics_text(raw)?;
    let mut metadata = LyricsMetadata::default();
    let mut warnings = Vec::new();
    let mut entries: Vec<(i64, usize, ParsedLyricsLine)> = Vec::new();
    let mut has_word_sync = false;
    let mut seq = 0usize;

    for (line_idx, raw_line) in normalized.split('\n').enumerate() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }

        // Collect all leading `[...]` tags before lyric text.
        let mut cursor = trimmed;
        let mut timestamps: Vec<i64> = Vec::new();
        let mut matched_metadata = false;
        let mut malformed_leading_tag = false;

        while cursor.starts_with('[') {
            let Some(close_idx) = cursor.find(']') else {
                malformed_leading_tag = true;
                break;
            };
            let tag = &cursor[1..close_idx];
            if let Some(ts) = parse_bracket_timestamp_ms(tag) {
                if !(0..=MAX_TIMESTAMP_MS).contains(&ts) {
                    warnings.push(format!(
                        "Line {}: timestamp out of range [{tag}]",
                        line_idx + 1
                    ));
                    malformed_leading_tag = true;
                } else {
                    timestamps.push(ts);
                }
                cursor = &cursor[close_idx + 1..];
            } else if let Some((key, value)) = tag.split_once(':') {
                let key_norm = key.trim().to_ascii_lowercase();
                let val_trimmed = value.trim();
                if is_lrc_metadata_key(&key_norm) {
                    apply_lrc_metadata(
                        &key_norm,
                        val_trimmed,
                        line_idx + 1,
                        &mut metadata,
                        &mut warnings,
                    );
                    matched_metadata = true;
                    cursor = &cursor[close_idx + 1..];
                } else {
                    // Looks like a malformed timestamp like `[99:99.00]` or `[01:60.00]`.
                    if key.chars().all(|c| c.is_ascii_digit())
                        && val_trimmed.chars().all(|c| c.is_ascii_digit() || c == '.')
                    {
                        warnings.push(format!("Line {}: invalid timestamp [{tag}]", line_idx + 1));
                        malformed_leading_tag = true;
                        cursor = &cursor[close_idx + 1..];
                    } else {
                        warnings.push(format!(
                            "Line {}: ignored unknown LRC tag [{tag}]",
                            line_idx + 1
                        ));
                        matched_metadata = true;
                        cursor = &cursor[close_idx + 1..];
                    }
                }
            } else {
                warnings.push(format!(
                    "Line {}: ignored malformed bracket tag [{tag}]",
                    line_idx + 1
                ));
                malformed_leading_tag = true;
                cursor = &cursor[close_idx + 1..];
            }
        }

        if timestamps.is_empty() {
            if !matched_metadata && malformed_leading_tag {
                // Skip pure malformed timestamp line without crashing.
                continue;
            }
            if !matched_metadata {
                warnings.push(format!(
                    "Line {}: skipped untimed line in LRC input",
                    line_idx + 1
                ));
            }
            continue;
        }

        // Preserve leading untimed/timed word text verbatim.
        let lyric_body = cursor.trim_start_matches([' ', '\t']);

        for start_ms in timestamps {
            let (text, words, line_warnings) =
                parse_enhanced_words(lyric_body, start_ms, line_idx + 1, strict_word_timing)?;
            warnings.extend(line_warnings);
            if !words.is_empty() {
                has_word_sync = true;
            }
            entries.push((
                start_ms,
                seq,
                ParsedLyricsLine {
                    start_ms: Some(start_ms),
                    end_ms: None,
                    text,
                    words,
                },
            ));
            seq += 1;
        }
    }

    if entries.is_empty() {
        return Err(LyricsParseError::InvalidInput(
            "No valid timed lyric lines found in LRC content.".to_string(),
        ));
    }

    // Stable sort by timestamp, preserving source order for duplicate timestamps.
    entries.sort_by_key(|(ts, order, _)| (*ts, *order));
    let lines: Vec<ParsedLyricsLine> = entries.into_iter().map(|(_, _, line)| line).collect();

    let (format, sync_kind) = if has_word_sync {
        (LyricsFormat::EnhancedLrc, LyricsSyncKind::WordSynced)
    } else {
        (LyricsFormat::Lrc, LyricsSyncKind::LineSynced)
    };

    Ok(ParsedLyricsDocument {
        format,
        sync_kind,
        parsed: ParsedLyrics {
            schema_version: PARSED_LYRICS_SCHEMA_VERSION,
            sync_kind,
            language: metadata.language.clone(),
            lines,
        },
        metadata,
        warnings,
    })
}

/// Parses inline `<mm:ss.xx>` / `<mm:ss.xxx>` word timestamps inside an LRC line body.
/// Keeps untimed prefix text before the first `<ts>` marker intact.
fn parse_enhanced_words(
    body: &str,
    line_start_ms: i64,
    line_no: usize,
    strict_word_timing: bool,
) -> Result<(String, Vec<ParsedLyricsWord>, Vec<String>), LyricsParseError> {
    if !body.contains('<') {
        return Ok((body.trim_end().to_string(), Vec::new(), Vec::new()));
    }

    let mut warnings = Vec::new();
    let mut words: Vec<ParsedLyricsWord> = Vec::new();
    let mut full_text = String::with_capacity(body.len());
    let mut untimed_prefix = String::new();
    let mut last_word_ts: Option<i64> = None;
    let mut rest = body;
    let mut saw_any_word_tag = false;
    let mut invalidated = false;

    while let Some(open_idx) = rest.find('<') {
        let before = &rest[..open_idx];
        let after_open = &rest[open_idx + 1..];
        let Some(close_idx) = after_open.find('>') else {
            // Unclosed `<` treated as literal text.
            full_text.push_str(rest);
            if let Some(last) = words.last_mut() {
                last.text.push_str(rest);
            } else {
                untimed_prefix.push_str(rest);
            }
            rest = "";
            break;
        };

        let tag = &after_open[..close_idx];
        if let Some(ts) = parse_bracket_timestamp_ms(tag) {
            saw_any_word_tag = true;
            if !(0..=MAX_TIMESTAMP_MS).contains(&ts) {
                let msg = format!("Line {line_no}: word timestamp out of range <{tag}>");
                if strict_word_timing {
                    return Err(LyricsParseError::InvalidInput(msg));
                }
                warnings.push(msg);
                invalidated = true;
            } else if ts < line_start_ms {
                let msg = format!("Line {line_no}: word timestamp <{tag}> precedes line timestamp");
                if strict_word_timing {
                    return Err(LyricsParseError::InvalidInput(msg));
                }
                warnings.push(msg);
                invalidated = true;
            } else if let Some(prev) = last_word_ts {
                if ts < prev {
                    let msg = format!("Line {line_no}: word timestamp <{tag}> is out of order");
                    if strict_word_timing {
                        return Err(LyricsParseError::InvalidInput(msg));
                    }
                    warnings.push(msg);
                    invalidated = true;
                }
            }

            if !before.is_empty() {
                full_text.push_str(before);
                if let Some(last) = words.last_mut() {
                    last.text.push_str(before);
                } else {
                    untimed_prefix.push_str(before);
                }
            }

            // If there was untimed text before the very first word timestamp, anchor it at line_start_ms.
            if words.is_empty() && !untimed_prefix.trim().is_empty() {
                words.push(ParsedLyricsWord {
                    start_ms: line_start_ms,
                    end_ms: Some(ts),
                    text: untimed_prefix.clone(),
                });
                untimed_prefix.clear();
            } else if let Some(last) = words.last_mut() {
                if ts >= last.start_ms {
                    last.end_ms = Some(ts);
                }
            }

            last_word_ts = Some(ts);
            words.push(ParsedLyricsWord {
                start_ms: ts,
                end_ms: None,
                text: String::new(),
            });
            rest = &after_open[close_idx + 1..];
        } else {
            // Non-timestamp angle brackets (e.g., `<note>`) preserved literally.
            let literal = &rest[..open_idx + 1 + close_idx + 1];
            full_text.push_str(literal);
            if let Some(last) = words.last_mut() {
                last.text.push_str(literal);
            } else {
                untimed_prefix.push_str(literal);
            }
            rest = &after_open[close_idx + 1..];
        }
    }

    if !rest.is_empty() {
        full_text.push_str(rest);
        if let Some(last) = words.last_mut() {
            last.text.push_str(rest);
        }
    }

    if !saw_any_word_tag {
        return Ok((body.trim_end().to_string(), Vec::new(), warnings));
    }

    if invalidated {
        return Ok((full_text.trim_end().to_string(), Vec::new(), warnings));
    }

    // Trim trailing empty placeholder word tags (e.g., closing `<00:04.20>` end marker).
    while let Some(last) = words.last() {
        if last.text.trim().is_empty() {
            let end_ts = last.start_ms;
            words.pop();
            if let Some(prev) = words.last_mut() {
                if end_ts >= prev.start_ms {
                    prev.end_ms = Some(end_ts);
                }
            }
        } else {
            break;
        }
    }

    // Normalize trailing whitespace inside individual word spans while keeping display text intact.
    for word in &mut words {
        word.text = word.text.trim().to_string();
    }
    words.retain(|w| !w.text.is_empty());

    Ok((full_text.trim_end().to_string(), words, warnings))
}

/// Deterministic serializer for standard line-synced LRC (metadata in canonical order,
/// timestamps formatted as `[mm:ss.xxx]`, lines sorted stably by `start_ms`).
pub fn serialize_lrc(
    parsed: &ParsedLyrics,
    metadata: &LyricsMetadata,
) -> Result<String, LyricsParseError> {
    serialize_lrc_internal(parsed, metadata, false)
}

/// Deterministic serializer for Enhanced LRC (includes inline `<mm:ss.xxx>` word timestamps
/// only for lines that already contain real word-level timing; never fabricates them).
pub fn serialize_enhanced_lrc(
    parsed: &ParsedLyrics,
    metadata: &LyricsMetadata,
) -> Result<String, LyricsParseError> {
    serialize_lrc_internal(parsed, metadata, true)
}

fn serialize_lrc_internal(
    parsed: &ParsedLyrics,
    metadata: &LyricsMetadata,
    include_words: bool,
) -> Result<String, LyricsParseError> {
    let mut out = String::new();
    push_lrc_meta(&mut out, "ti", metadata.title.as_deref());
    push_lrc_meta(&mut out, "ar", metadata.artist.as_deref());
    push_lrc_meta(&mut out, "al", metadata.album.as_deref());
    push_lrc_meta(&mut out, "by", metadata.by.as_deref());
    push_lrc_meta(&mut out, "re", metadata.creator_tool.as_deref());
    push_lrc_meta(&mut out, "ve", metadata.creator_version.as_deref());
    if let Some(len_ms) = metadata.length_ms.filter(|v| *v >= 0) {
        let total_secs = len_ms / 1000;
        let _ = writeln!(
            out,
            "[length:{:02}:{:02}]",
            total_secs / 60,
            total_secs % 60
        );
    }
    if metadata.offset_ms != 0 {
        let clamped = metadata
            .offset_ms
            .clamp(MIN_LYRICS_OFFSET_MS, MAX_LYRICS_OFFSET_MS);
        let _ = writeln!(out, "[offset:{clamped}]");
    }

    let mut ordered: Vec<(i64, usize, &ParsedLyricsLine)> = Vec::new();
    for (idx, line) in parsed.lines.iter().enumerate() {
        let Some(start_ms) = line.start_ms else {
            return Err(LyricsParseError::InvalidInput(
                "Cannot serialize untimed plain lyric line as LRC.".to_string(),
            ));
        };
        if !(0..=MAX_TIMESTAMP_MS).contains(&start_ms) {
            return Err(LyricsParseError::InvalidInput(
                "Line timestamp out of range during LRC serialization.".to_string(),
            ));
        }
        ordered.push((start_ms, idx, line));
    }

    if ordered.is_empty() {
        return Err(LyricsParseError::EmptyContent);
    }

    ordered.sort_by_key(|(ts, idx, _)| (*ts, *idx));

    for (start_ms, _, line) in ordered {
        let _ = write!(out, "[{}]", format_lrc_timestamp_ms(start_ms));
        if include_words && !line.words.is_empty() {
            for (w_idx, word) in line.words.iter().enumerate() {
                if w_idx > 0 {
                    out.push(' ');
                }
                let _ = write!(
                    out,
                    "<{}>{}",
                    format_lrc_timestamp_ms(word.start_ms),
                    word.text
                );
            }
            if let Some(end_ms) = line.words.last().and_then(|w| w.end_ms) {
                let _ = write!(out, "<{}>", format_lrc_timestamp_ms(end_ms));
            }
            out.push('\n');
        } else {
            let _ = writeln!(out, "{}", line.text);
        }
    }

    Ok(out.trim_end_matches('\n').to_string())
}

/// Parses a safe, bounded subset of TTML lyrics using `roxmltree`.
///
/// Supported:
/// - Namespaces: standard TTML (`http://www.w3.org/ns/ttml`), `xml:lang`, metadata tags.
/// - `<tt>`, `<body>`, `<div>`, `<p begin/end>`, nested `<span>` (up to depth 16), `<br/>`.
/// - Clock times (`HH:MM:SS(.fff)`, `MM:SS(.fff)`, `SS(.fff)`) and offset times (`h`/`m`/`s`/`ms`).
///
/// Not supported (rejected or warned explicitly, never panics):
/// - DTD declarations, external XML entities, external resource resolution.
/// - Frame-based (`f`) or tick-based (`t`) timing expressions, SMPTE timecodes.
/// - Complex region/animation/styling layout profiles or proprietary timing extensions.
pub fn parse_ttml_lyrics(raw: &str) -> Result<ParsedLyricsDocument, LyricsParseError> {
    let normalized = normalize_lyrics_text(raw)?;
    if normalized.trim().is_empty() {
        return Err(LyricsParseError::EmptyContent);
    }

    let options = ParsingOptions {
        allow_dtd: false,
        nodes_limit: MAX_TTML_NODES,
        entity_resolver: None,
    };
    let doc = Document::parse_with_options(&normalized, options)
        .map_err(|err| LyricsParseError::InvalidInput(format!("Malformed TTML XML: {err}")))?;

    let root = doc.root_element();
    if root.tag_name().name() != "tt" {
        return Err(LyricsParseError::UnsupportedFormat(format!(
            "Expected <tt> root element, found <{}>.",
            root.tag_name().name()
        )));
    }
    if let Some(ns) = root.tag_name().namespace() {
        if ns != TTML_NS {
            return Err(LyricsParseError::UnsupportedFormat(format!(
                "Unsupported XML namespace on <tt>: {ns}"
            )));
        }
    }

    let mut warnings = Vec::new();
    let mut metadata = LyricsMetadata {
        language: root
            .attribute((XML_NS, "lang"))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        ..LyricsMetadata::default()
    };

    if let Some(timing) = root.attribute((ITUNES_TTML_NS, "timing")) {
        if !matches!(timing, "Word" | "Line" | "None") {
            warnings.push(format!("Unrecognized itunes:timing attribute: {timing}"));
        }
    }

    let mut lines: Vec<ParsedLyricsLine> = Vec::new();
    let mut has_line_sync = false;
    let mut has_word_sync = false;

    for child in root.children().filter(Node::is_element) {
        match child.tag_name().name() {
            "head" => extract_ttml_head_metadata(child, &mut metadata),
            "body" => {
                if metadata.language.is_none() {
                    metadata.language = child
                        .attribute((XML_NS, "lang"))
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string);
                }
                collect_ttml_body_nodes(
                    child,
                    0,
                    &mut lines,
                    &mut has_line_sync,
                    &mut has_word_sync,
                    &mut warnings,
                )?;
            }
            _ => {}
        }
    }

    if lines.is_empty() {
        return Err(LyricsParseError::InvalidInput(
            "TTML document contains no readable lyric paragraphs.".to_string(),
        ));
    }

    let sync_kind = if has_word_sync {
        LyricsSyncKind::WordSynced
    } else if has_line_sync {
        LyricsSyncKind::LineSynced
    } else {
        LyricsSyncKind::Plain
    };

    Ok(ParsedLyricsDocument {
        format: LyricsFormat::Ttml,
        sync_kind,
        parsed: ParsedLyrics {
            schema_version: PARSED_LYRICS_SCHEMA_VERSION,
            sync_kind,
            language: metadata.language.clone(),
            lines,
        },
        metadata,
        warnings,
    })
}

fn extract_ttml_head_metadata(head: Node<'_, '_>, metadata: &mut LyricsMetadata) {
    for node in head.descendants().filter(Node::is_element) {
        let local = node.tag_name().name();
        let text = node
            .text()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        match local {
            "title" if metadata.title.is_none() => metadata.title = text,
            "name" if metadata.artist.is_none() => metadata.artist = text,
            _ => {}
        }
    }
}

fn collect_ttml_body_nodes(
    node: Node<'_, '_>,
    depth: usize,
    lines: &mut Vec<ParsedLyricsLine>,
    has_line_sync: &mut bool,
    has_word_sync: &mut bool,
    warnings: &mut Vec<String>,
) -> Result<(), LyricsParseError> {
    if depth > MAX_TTML_DEPTH {
        return Err(LyricsParseError::UnsupportedFormat(
            "TTML nesting exceeds maximum supported depth (16).".to_string(),
        ));
    }

    for child in node.children().filter(Node::is_element) {
        match child.tag_name().name() {
            "div" | "body" => {
                collect_ttml_body_nodes(
                    child,
                    depth + 1,
                    lines,
                    has_line_sync,
                    has_word_sync,
                    warnings,
                )?;
            }
            "p" => {
                let start_ms = match child.attribute("begin") {
                    Some(v) => Some(parse_ttml_time_ms(v)?),
                    None => None,
                };
                let end_ms = match child.attribute("end") {
                    Some(v) => Some(parse_ttml_time_ms(v)?),
                    None => None,
                };
                if let (Some(s), Some(e)) = (start_ms, end_ms) {
                    if e < s {
                        return Err(LyricsParseError::InvalidInput(format!(
                            "TTML <p> end ({e}ms) precedes begin ({s}ms)."
                        )));
                    }
                }
                if start_ms.is_some() {
                    *has_line_sync = true;
                }

                let mut text = String::new();
                let mut words = Vec::new();
                collect_ttml_inline(child, 0, &mut text, &mut words, warnings)?;

                if !words.is_empty() {
                    *has_word_sync = true;
                    // Check ordering gently; enforce non-negative and end >= start already in parse.
                }

                let normalized_text = collapse_inline_whitespace(&text);
                if !normalized_text.is_empty() || !words.is_empty() {
                    let effective_start = start_ms.or_else(|| words.first().map(|w| w.start_ms));
                    let effective_end = end_ms.or_else(|| words.last().and_then(|w| w.end_ms));
                    if effective_start.is_some() {
                        *has_line_sync = true;
                    }
                    lines.push(ParsedLyricsLine {
                        start_ms: effective_start,
                        end_ms: effective_end,
                        text: normalized_text,
                        words,
                    });
                }
            }
            other => {
                warnings.push(format!("Ignored unsupported TTML element <{other}>"));
            }
        }
    }
    Ok(())
}

fn collect_ttml_inline(
    node: Node<'_, '_>,
    depth: usize,
    text_out: &mut String,
    words: &mut Vec<ParsedLyricsWord>,
    warnings: &mut Vec<String>,
) -> Result<(), LyricsParseError> {
    if depth > MAX_TTML_DEPTH {
        return Err(LyricsParseError::UnsupportedFormat(
            "TTML span nesting exceeds maximum supported depth (16).".to_string(),
        ));
    }

    for child in node.children() {
        if child.is_text() {
            if let Some(t) = child.text() {
                text_out.push_str(t);
            }
        } else if child.is_element() {
            match child.tag_name().name() {
                "br" => text_out.push(' '),
                "span" => {
                    let begin_attr = child.attribute("begin");
                    let end_attr = child.attribute("end");
                    if begin_attr.is_some() {
                        let start_ms = parse_ttml_time_ms(begin_attr.unwrap())?;
                        let end_ms = match end_attr {
                            Some(e) => {
                                let parsed_end = parse_ttml_time_ms(e)?;
                                if parsed_end < start_ms {
                                    return Err(LyricsParseError::InvalidInput(format!(
                                        "TTML <span> end ({parsed_end}ms) precedes begin ({start_ms}ms)."
                                    )));
                                }
                                Some(parsed_end)
                            }
                            None => None,
                        };
                        let mut span_text = String::new();
                        let mut nested_words = Vec::new();
                        collect_ttml_inline(
                            child,
                            depth + 1,
                            &mut span_text,
                            &mut nested_words,
                            warnings,
                        )?;
                        let clean = collapse_inline_whitespace(&span_text);
                        if !text_out.is_empty() && !text_out.ends_with(' ') && !clean.is_empty() {
                            // Preserve separation between adjacent timed spans if XML omitted whitespace.
                            if let Some(prev_raw) = child.prev_sibling() {
                                if prev_raw.is_element() {
                                    text_out.push(' ');
                                }
                            }
                        }
                        text_out.push_str(&clean);

                        if !nested_words.is_empty() {
                            words.extend(nested_words);
                        } else if !clean.is_empty() {
                            words.push(ParsedLyricsWord {
                                start_ms,
                                end_ms,
                                text: clean,
                            });
                        }
                    } else {
                        // Untimed wrapper span: recurse cleanly so nested timed spans or text stay intact.
                        collect_ttml_inline(child, depth + 1, text_out, words, warnings)?;
                    }
                }
                other => {
                    warnings.push(format!("Ignored inline TTML element <{other}>"));
                }
            }
        }
    }
    Ok(())
}

/// Auto-detects format using optional file extension hint first, then content sniffing.
pub fn parse_lyrics_auto(
    raw: &str,
    extension_hint: Option<&str>,
) -> Result<ParsedLyricsDocument, LyricsParseError> {
    if let Some(ext) = extension_hint.map(|s| s.trim_start_matches('.').to_ascii_lowercase()) {
        match ext.as_str() {
            "ttml" => return parse_ttml_lyrics(raw),
            "lrc" => return parse_lrc_lyrics(raw),
            "txt" => {
                // Allow LRC text inside a .txt file only when explicitly timed; otherwise plain.
                let normalized = normalize_lyrics_text(raw)?;
                if looks_like_lrc(&normalized) {
                    return parse_lrc_lyrics(&normalized);
                }
                return parse_plain_lyrics(&normalized);
            }
            other => {
                return Err(LyricsParseError::UnsupportedFormat(format!(
                    "File extension '.{other}' is not supported (use .lrc, .ttml, or .txt)."
                )));
            }
        }
    }

    let normalized = normalize_lyrics_text(raw)?;
    let trimmed = normalized.trim_start();
    if trimmed.is_empty() {
        return Err(LyricsParseError::EmptyContent);
    }
    if trimmed.starts_with("<?xml") || trimmed.starts_with("<tt") {
        return parse_ttml_lyrics(&normalized);
    }
    if looks_like_lrc(&normalized) {
        return parse_lrc_lyrics(&normalized);
    }
    parse_plain_lyrics(&normalized)
}

fn looks_like_lrc(normalized: &str) -> bool {
    normalized.split('\n').any(|line| {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix('[') {
            if let Some(end) = rest.find(']') {
                return parse_bracket_timestamp_ms(&rest[..end]).is_some();
            }
        }
        false
    })
}

fn is_lrc_metadata_key(key: &str) -> bool {
    matches!(
        key,
        "ar" | "ti" | "al" | "by" | "re" | "ve" | "length" | "offset"
    )
}

fn apply_lrc_metadata(
    key: &str,
    val: &str,
    line_no: usize,
    metadata: &mut LyricsMetadata,
    warnings: &mut Vec<String>,
) {
    if val.is_empty() {
        return;
    }
    match key {
        "ti" => metadata.title = Some(val.to_string()),
        "ar" => metadata.artist = Some(val.to_string()),
        "al" => metadata.album = Some(val.to_string()),
        "by" => metadata.by = Some(val.to_string()),
        "re" => metadata.creator_tool = Some(val.to_string()),
        "ve" => metadata.creator_version = Some(val.to_string()),
        "length" => match parse_bracket_timestamp_ms(val) {
            Some(ms) if (0..=MAX_TIMESTAMP_MS).contains(&ms) => metadata.length_ms = Some(ms),
            _ => warnings.push(format!("Line {line_no}: ignored invalid [length:{val}]")),
        },
        "offset" => match val.parse::<i64>() {
            Ok(ms) if (MIN_LYRICS_OFFSET_MS..=MAX_LYRICS_OFFSET_MS).contains(&ms) => {
                metadata.offset_ms = ms;
            }
            _ => warnings.push(format!(
                "Line {line_no}: ignored out-of-range or invalid [offset:{val}]"
            )),
        },
        _ => {}
    }
}

/// Parses `mm:ss`, `mm:ss.x`, `mm:ss.xx`, `mm:ss.xxx` into integer milliseconds.
fn parse_bracket_timestamp_ms(tag: &str) -> Option<i64> {
    let (mins_str, sec_part) = tag.split_once(':')?;
    if mins_str.is_empty() || !mins_str.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let mins: i64 = mins_str.parse().ok()?;
    let (secs_str, frac_str) = match sec_part.split_once('.') {
        Some((s, f)) => (s, Some(f)),
        None => match sec_part.split_once(':') {
            // Support rare `[mm:ss:xx]` centisecond variant.
            Some((s, f)) => (s, Some(f)),
            None => (sec_part, None),
        },
    };
    if secs_str.is_empty() || !secs_str.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let secs: i64 = secs_str.parse().ok()?;
    if secs >= 60 {
        return None;
    }
    let ms = match frac_str {
        None => 0_i64,
        Some(f) if f.len() == 1 && f.bytes().all(|b| b.is_ascii_digit()) => {
            f.parse::<i64>().ok()? * 100
        }
        Some(f) if f.len() == 2 && f.bytes().all(|b| b.is_ascii_digit()) => {
            f.parse::<i64>().ok()? * 10
        }
        Some(f) if f.len() == 3 && f.bytes().all(|b| b.is_ascii_digit()) => {
            f.parse::<i64>().ok()?
        }
        Some(_) => return None,
    };
    mins.checked_mul(60)?
        .checked_add(secs)?
        .checked_mul(1000)?
        .checked_add(ms)
}

fn format_lrc_timestamp_ms(ms: i64) -> String {
    let clamped = ms.max(0);
    let total_secs = clamped / 1000;
    let mins = total_secs / 60;
    let secs = total_secs % 60;
    let millis = clamped % 1000;
    format!("{mins:02}:{secs:02}.{millis:03}")
}

/// Parses TTML clock-time (`HH:MM:SS(.fff)`, `MM:SS(.fff)`, `SS(.fff)`) or offset-time (`h|m|s|ms`).
/// Rejects frame (`f`) and tick (`t`) expressions explicitly.
fn parse_ttml_time_ms(raw: &str) -> Result<i64, LyricsParseError> {
    let s = raw.trim();
    if s.is_empty() {
        return Err(LyricsParseError::InvalidInput(
            "Empty TTML timestamp.".to_string(),
        ));
    }
    if s.ends_with('f') || s.ends_with('t') {
        return Err(LyricsParseError::UnsupportedFormat(format!(
            "TTML frame/tick time expression '{s}' is not supported."
        )));
    }
    if let Some(val) = s.strip_suffix("ms") {
        let num = parse_nonneg_decimal(val, s)?;
        let ms = num.round() as i64;
        return validate_ttml_range(ms, s);
    }
    if let Some(val) = s.strip_suffix('s') {
        let num = parse_nonneg_decimal(val, s)?;
        let ms = (num * 1000.0).round() as i64;
        return validate_ttml_range(ms, s);
    }
    if let Some(val) = s.strip_suffix('m') {
        let num = parse_nonneg_decimal(val, s)?;
        let ms = (num * 60_000.0).round() as i64;
        return validate_ttml_range(ms, s);
    }
    if let Some(val) = s.strip_suffix('h') {
        let num = parse_nonneg_decimal(val, s)?;
        let ms = (num * 3_600_000.0).round() as i64;
        return validate_ttml_range(ms, s);
    }

    let parts: Vec<&str> = s.split(':').collect();
    let total_ms = match parts.as_slice() {
        [secs_f] => {
            let num = parse_nonneg_decimal(secs_f, s)?;
            (num * 1000.0).round() as i64
        }
        [mins_s, secs_f] => {
            let mins: i64 = mins_s.parse().map_err(|_| {
                LyricsParseError::InvalidInput(format!("Invalid TTML minutes in '{s}'."))
            })?;
            let secs = parse_nonneg_decimal(secs_f, s)?;
            if mins < 0 || secs >= 60.0 {
                return Err(LyricsParseError::InvalidInput(format!(
                    "Out-of-range TTML time expression '{s}'."
                )));
            }
            mins * 60_000 + (secs * 1000.0).round() as i64
        }
        [hours_s, mins_s, secs_f] => {
            let hours: i64 = hours_s.parse().map_err(|_| {
                LyricsParseError::InvalidInput(format!("Invalid TTML hours in '{s}'."))
            })?;
            let mins: i64 = mins_s.parse().map_err(|_| {
                LyricsParseError::InvalidInput(format!("Invalid TTML minutes in '{s}'."))
            })?;
            let secs = parse_nonneg_decimal(secs_f, s)?;
            if hours < 0 || !(0..60).contains(&mins) || secs >= 60.0 {
                return Err(LyricsParseError::InvalidInput(format!(
                    "Out-of-range TTML time expression '{s}'."
                )));
            }
            hours * 3_600_000 + mins * 60_000 + (secs * 1000.0).round() as i64
        }
        _ => {
            return Err(LyricsParseError::UnsupportedFormat(format!(
                "Unsupported TTML time expression '{s}'."
            )));
        }
    };

    validate_ttml_range(total_ms, s)
}

fn parse_nonneg_decimal(num_str: &str, full: &str) -> Result<f64, LyricsParseError> {
    let val: f64 = num_str.parse().map_err(|_| {
        LyricsParseError::InvalidInput(format!("Invalid TTML numeric value in '{full}'."))
    })?;
    if !val.is_finite() || val < 0.0 {
        return Err(LyricsParseError::InvalidInput(format!(
            "TTML timestamp must be non-negative in '{full}'."
        )));
    }
    Ok(val)
}

fn validate_ttml_range(ms: i64, full: &str) -> Result<i64, LyricsParseError> {
    if !(0..=MAX_TIMESTAMP_MS).contains(&ms) {
        return Err(LyricsParseError::InvalidInput(format!(
            "TTML timestamp out of range in '{full}'."
        )));
    }
    Ok(ms)
}

fn collapse_inline_whitespace(input: &str) -> String {
    input.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn push_lrc_meta(out: &mut String, key: &str, value: Option<&str>) {
    if let Some(v) = value.map(str::trim).filter(|s| !s.is_empty()) {
        let _ = writeln!(out, "[{key}:{v}]");
    }
}
