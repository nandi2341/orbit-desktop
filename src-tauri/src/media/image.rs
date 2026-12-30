use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};
use crate::media::models::{MAX_ARTWORK_BYTES, MAX_ARTWORK_DIMENSION};
use crate::music_models::MusicArtworkMimeType;

const ENTITY: &str = "MusicArtwork";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedImage {
    pub mime_type: MusicArtworkMimeType,
    pub extension: &'static str,
    pub width_px: u32,
    pub height_px: u32,
    pub sha256: String,
    pub byte_size: usize,
}

/// Validates raw image bytes strictly by magic bytes and container header dimensions.
/// Never trusts file extensions or embedded tag MIME labels.
pub fn validate_artwork_bytes(bytes: &[u8]) -> AppResult<ValidatedImage> {
    if bytes.is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "data",
            "Artwork image data is empty.",
        ));
    }
    if bytes.len() > MAX_ARTWORK_BYTES {
        return Err(AppError::validation(
            ENTITY,
            "data",
            "Artwork image exceeds the 10 MB safety limit.",
        ));
    }

    let (mime_type, extension, width_px, height_px) = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        let (w, h) = parse_png_dimensions(bytes)?;
        (MusicArtworkMimeType::Png, "png", w, h)
    } else if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        let (w, h) = parse_jpeg_dimensions(bytes)?;
        (MusicArtworkMimeType::Jpeg, "jpg", w, h)
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        let (w, h) = parse_webp_dimensions(bytes)?;
        (MusicArtworkMimeType::Webp, "webp", w, h)
    } else {
        return Err(AppError::unsupported_format(
            ENTITY,
            "Unsupported artwork format. Only JPEG, PNG, and WebP images are accepted.",
        ));
    };

    if width_px == 0 || height_px == 0 {
        return Err(AppError::validation(
            ENTITY,
            "dimensions",
            "Artwork image has invalid zero dimensions.",
        ));
    }
    if width_px > MAX_ARTWORK_DIMENSION || height_px > MAX_ARTWORK_DIMENSION {
        return Err(AppError::validation(
            ENTITY,
            "dimensions",
            "Artwork image dimensions exceed the 8192px safety limit.",
        ));
    }

    let digest = Sha256::digest(bytes);
    let mut sha256 = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut sha256, "{b:02x}");
    }

    Ok(ValidatedImage {
        mime_type,
        extension,
        width_px,
        height_px,
        sha256,
        byte_size: bytes.len(),
    })
}

fn parse_png_dimensions(bytes: &[u8]) -> AppResult<(u32, u32)> {
    // 8-byte signature + 4-byte length + 4-byte "IHDR" + 4-byte width + 4-byte height
    if bytes.len() < 24 || &bytes[12..16] != b"IHDR" {
        return Err(AppError::validation(
            ENTITY,
            "data",
            "PNG artwork header is truncated or malformed.",
        ));
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    Ok((width, height))
}

fn parse_jpeg_dimensions(bytes: &[u8]) -> AppResult<(u32, u32)> {
    let mut i = 2usize;
    while i + 1 < bytes.len() {
        if bytes[i] != 0xFF {
            i += 1;
            continue;
        }
        while i < bytes.len() && bytes[i] == 0xFF {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let marker = bytes[i];
        i += 1;

        // Standalone markers with no length field.
        if marker == 0x00 || marker == 0x01 || (0xD0..=0xD9).contains(&marker) {
            if marker == 0xD9 || marker == 0xDA {
                break;
            }
            continue;
        }
        if i + 2 > bytes.len() {
            break;
        }
        let seg_len = u16::from_be_bytes([bytes[i], bytes[i + 1]]) as usize;
        if seg_len < 2 || i + seg_len > bytes.len() {
            break;
        }
        // Start Of Frame markers (baseline, progressive, lossless, etc.)
        let is_sof = matches!(
            marker,
            0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF
        );
        if is_sof {
            if seg_len < 7 || i + 7 > bytes.len() {
                return Err(AppError::validation(
                    ENTITY,
                    "data",
                    "JPEG artwork frame header is malformed.",
                ));
            }
            let height = u16::from_be_bytes([bytes[i + 3], bytes[i + 4]]) as u32;
            let width = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
            return Ok((width, height));
        }
        i += seg_len;
    }

    Err(AppError::validation(
        ENTITY,
        "data",
        "Could not determine JPEG artwork dimensions.",
    ))
}

fn parse_webp_dimensions(bytes: &[u8]) -> AppResult<(u32, u32)> {
    if bytes.len() < 20 {
        return Err(AppError::validation(
            ENTITY,
            "data",
            "WebP artwork header is truncated.",
        ));
    }
    let chunk = &bytes[12..16];
    match chunk {
        b"VP8X" => {
            if bytes.len() < 30 {
                return Err(AppError::validation(
                    ENTITY,
                    "data",
                    "WebP VP8X header is truncated.",
                ));
            }
            let width = 1 + u32::from_le_bytes([bytes[24], bytes[25], bytes[26], 0]);
            let height = 1 + u32::from_le_bytes([bytes[27], bytes[28], bytes[29], 0]);
            Ok((width, height))
        }
        b"VP8 " => {
            if bytes.len() < 30 || bytes[23..26] != [0x9D, 0x01, 0x2A] {
                return Err(AppError::validation(
                    ENTITY,
                    "data",
                    "WebP VP8 bitstream header is malformed.",
                ));
            }
            let width = (u16::from_le_bytes([bytes[26], bytes[27]]) & 0x3FFF) as u32;
            let height = (u16::from_le_bytes([bytes[28], bytes[29]]) & 0x3FFF) as u32;
            Ok((width, height))
        }
        b"VP8L" => {
            if bytes.len() < 25 || bytes[20] != 0x2F {
                return Err(AppError::validation(
                    ENTITY,
                    "data",
                    "WebP VP8L header is malformed.",
                ));
            }
            let bits = u32::from_le_bytes([bytes[21], bytes[22], bytes[23], bytes[24]]);
            let width = (bits & 0x3FFF) + 1;
            let height = ((bits >> 14) & 0x3FFF) + 1;
            Ok((width, height))
        }
        _ => Err(AppError::validation(
            ENTITY,
            "data",
            "Unsupported WebP chunk header.",
        )),
    }
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Encodes validated image bytes as RFC 4648 standard base64 (zero external dependencies).
pub fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i] as u32;
        let b1 = if i + 1 < input.len() { input[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if i + 1 < input.len() {
            out.push(B64_TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < input.len() {
            out.push(B64_TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

/// Decodes RFC 4648 base64 (ignoring ASCII whitespace) up to `max_bytes`.
pub fn decode_base64_bounded(input: &str, max_bytes: usize) -> AppResult<Vec<u8>> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }

    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if cleaned.is_empty() || cleaned.len() % 4 != 0 {
        return Err(AppError::validation(
            ENTITY,
            "imageBase64",
            "Invalid base64 image payload.",
        ));
    }
    let estimated = (cleaned.len() / 4) * 3;
    if estimated > max_bytes + 2 {
        return Err(AppError::validation(
            ENTITY,
            "imageBase64",
            "Artwork image exceeds the 10 MB safety limit.",
        ));
    }

    let mut out = Vec::with_capacity(estimated);
    for chunk in cleaned.chunks_exact(4) {
        let a = val(chunk[0]).ok_or_else(|| {
            AppError::validation(ENTITY, "imageBase64", "Invalid base64 character.")
        })?;
        let b = val(chunk[1]).ok_or_else(|| {
            AppError::validation(ENTITY, "imageBase64", "Invalid base64 character.")
        })?;
        let pad_c = chunk[2] == b'=';
        let pad_d = chunk[3] == b'=';
        if pad_c && !pad_d {
            return Err(AppError::validation(
                ENTITY,
                "imageBase64",
                "Invalid base64 padding.",
            ));
        }
        let c = if pad_c {
            0
        } else {
            val(chunk[2]).ok_or_else(|| {
                AppError::validation(ENTITY, "imageBase64", "Invalid base64 character.")
            })?
        };
        let d = if pad_d {
            0
        } else {
            val(chunk[3]).ok_or_else(|| {
                AppError::validation(ENTITY, "imageBase64", "Invalid base64 character.")
            })?
        };
        let triple = ((a as u32) << 18) | ((b as u32) << 12) | ((c as u32) << 6) | (d as u32);
        out.push(((triple >> 16) & 0xFF) as u8);
        if !pad_c {
            out.push(((triple >> 8) & 0xFF) as u8);
        }
        if !pad_d {
            out.push((triple & 0xFF) as u8);
        }
        if out.len() > max_bytes {
            return Err(AppError::validation(
                ENTITY,
                "imageBase64",
                "Artwork image exceeds the 10 MB safety limit.",
            ));
        }
    }
    Ok(out)
}
