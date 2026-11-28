use rdx_core::error::RdxError;

/// Sanitize a filename for safe filesystem use.
///
/// - Strips path separators and traversal patterns
/// - Removes invalid characters for the current OS
/// - Truncates to a reasonable length
/// - Falls back to a default name if empty
pub fn sanitize(name: &str) -> Result<String, RdxError> {
    if name.is_empty() {
        return Ok("download".to_string());
    }

    // Reject explicit path traversal segments before stripping directories
    if name.split(['/', '\\']).any(|seg| seg == "..") {
        return Err(RdxError::PathTraversal);
    }

    // Strip path components — only keep the filename part
    let name = name
        .rsplit('/')
        .next()
        .unwrap_or(name)
        .rsplit('\\')
        .next()
        .unwrap_or(name);

    // Use sanitize-filename crate for OS-safe names
    let sanitized = sanitize_filename::sanitize_with_options(
        name,
        sanitize_filename::Options {
            truncate: true,
            windows: cfg!(target_os = "windows"),
            replacement: "_",
        },
    );

    if sanitized.is_empty() || sanitized == "." || sanitized == ".." {
        return Ok("download".to_string());
    }

    // Truncate to 200 chars (keeping extension)
    if sanitized.len() > 200 {
        if let Some(dot_pos) = sanitized.rfind('.') {
            let ext = &sanitized[dot_pos..];
            let stem_len = 200 - ext.len().min(20);
            return Ok(format!("{}{}", &sanitized[..stem_len], ext));
        }
        return Ok(sanitized[..200].to_string());
    }

    Ok(sanitized)
}

/// Extract filename from Content-Disposition header.
///
/// Handles both `filename="..."` and `filename*=UTF-8''...` forms.
pub fn from_content_disposition(header: &str) -> Option<String> {
    // Try filename*= first (RFC 5987 extended format)
    if let Some(pos) = header.to_lowercase().find("filename*=") {
        let value = &header[pos + 10..];
        // Format: charset'language'value
        if let Some(tick_pos) = value.find("''") {
            let encoded = value[tick_pos + 2..]
                .split(';')
                .next()
                .unwrap_or("")
                .trim()
                .trim_matches('"');
            if let Ok(decoded) = urlencoding_decode(encoded)
                && !decoded.is_empty()
            {
                return Some(decoded);
            }
        }
    }

    // Try regular filename=
    if let Some(pos) = header.to_lowercase().find("filename=") {
        let value = &header[pos + 9..];
        let value = value.split(';').next().unwrap_or("").trim();
        let value = value.trim_matches('"').trim();
        if !value.is_empty() {
            return Some(value.to_string());
        }
    }

    None
}

/// Extract filename from URL path.
pub fn from_url(url: &url::Url) -> Option<String> {
    let path = url.path();
    let segment = path.rsplit('/').next()?;
    if segment.is_empty() {
        return None;
    }
    // URL-decode the segment
    urlencoding_decode(segment).ok()
}

/// Simple percent-decode (not using a crate for this small utility).
fn urlencoding_decode(s: &str) -> Result<String, std::string::FromUtf8Error> {
    let mut bytes = Vec::new();
    let mut chars = s.bytes();
    while let Some(b) = chars.next() {
        if b == b'%' {
            let h = chars.next().unwrap_or(b'0');
            let l = chars.next().unwrap_or(b'0');
            let hex = [h, l];
            if let Ok(val) = u8::from_str_radix(std::str::from_utf8(&hex).unwrap_or("00"), 16) {
                bytes.push(val);
            } else {
                bytes.push(b'%');
                bytes.push(h);
                bytes.push(l);
            }
        } else if b == b'+' {
            bytes.push(b' ');
        } else {
            bytes.push(b);
        }
    }
    String::from_utf8(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_basic() {
        assert_eq!(sanitize("file.txt").unwrap(), "file.txt");
        assert_eq!(sanitize("").unwrap(), "download");
        assert_eq!(sanitize("path/to/file.txt").unwrap(), "file.txt");
        assert_eq!(sanitize("path\\to\\file.txt").unwrap(), "file.txt");
    }

    #[test]
    fn test_sanitize_path_traversal() {
        assert!(sanitize("../../../etc/passwd").is_err());
        assert!(sanitize("..\\..\\system32\\file").is_err());
    }

    #[test]
    fn test_content_disposition() {
        assert_eq!(
            from_content_disposition("attachment; filename=\"report.pdf\""),
            Some("report.pdf".to_string())
        );
        assert_eq!(
            from_content_disposition("attachment; filename=report.pdf"),
            Some("report.pdf".to_string())
        );
        assert_eq!(
            from_content_disposition("attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf"),
            Some("résumé.pdf".to_string())
        );
    }

    #[test]
    fn test_from_url() {
        let url = url::Url::parse("https://example.com/files/report.pdf").unwrap();
        assert_eq!(from_url(&url), Some("report.pdf".to_string()));

        let url = url::Url::parse("https://example.com/").unwrap();
        assert_eq!(from_url(&url), None);
    }
}
