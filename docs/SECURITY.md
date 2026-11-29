# Security and Privacy Requirements

## Network safety

- Accept only HTTP and HTTPS URLs in the MVP.
- Reject dangerous or unsupported schemes such as `file:`, `javascript:`, `data:`, and custom protocols.
- Protect against accidental local-network access if the product later adds URL previewing or remote metadata fetches; define and test an explicit policy.
- Apply redirect limits and prevent sensitive authorization headers from being forwarded to an unrelated origin.
- Do not bypass authentication, paywalls, DRM, CAPTCHA, or access controls.
- Respect server responses and rate limits.

## Filesystem safety

- Sanitize suggested filenames.
- Prevent path traversal and invalid platform-specific path characters.
- Never execute downloaded content.
- Never silently overwrite existing files.
- Use a user-selected download directory and explicit permissions.
- Keep temporary files in a predictable app-managed location or alongside the destination with clear cleanup behavior.
- Do not delete partial files without user consent or a clearly disclosed retention setting.

## Secrets and logs

- Never log full URLs when query parameters may contain signed tokens.
- Redact cookies, authorization headers, proxy credentials, and sensitive query parameters.
- Do not include secrets in crash reports or exported diagnostics.
- Store credentials only if a later feature genuinely requires it; use OS credential storage rather than plaintext SQLite.

## Browser bridge

When implemented:
- Use browser native messaging with strict origin/extension allowlists.
- Validate message schema, size, URL scheme, and fields.
- Do not expose arbitrary shell execution or filesystem paths through the bridge.
- Require user confirmation or configurable trusted-site behavior for captured downloads.
- Document extension permissions plainly.

## Privacy

- No mandatory account.
- No telemetry by default.
- If optional diagnostics/telemetry are added, disclose exactly what is collected and obtain opt-in consent.
