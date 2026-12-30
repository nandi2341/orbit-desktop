export type LyricsSyncKind = 'none' | 'plain' | 'line_synced' | 'word_synced';

/** Normalized word- or syllable-level timing span inside a parsed lyrics line. */
export interface ParsedLyricsWord {
  startMs: number;
  endMs?: number;
  text: string;
}

/** Normalized line entry matching Rust `ParsedLyricsLine` (`parsed_json`). */
export interface ParsedLyricsLine {
  startMs?: number;
  endMs?: number;
  text: string;
  words?: ParsedLyricsWord[];
}

/** Format-independent parsed lyrics payload matching Rust `ParsedLyrics`. */
export interface ParsedLyrics {
  schemaVersion: number;
  syncKind: LyricsSyncKind;
  language?: string;
  lines: ParsedLyricsLine[];
}
