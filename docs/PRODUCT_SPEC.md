# Product Specification

## 1. Product summary

RDX is a desktop download manager designed around reliability, transparency, speed, and a calm, premium interface. It should feel like a carefully engineered utility—not a web dashboard wrapped in a desktop window.

## 2. Target user

A desktop user who regularly downloads large files and wants:
- reliable pause/resume;
- recovery after network interruption or app restart;
- clear queue management;
- sensible concurrency controls;
- predictable bandwidth usage;
- a fast way to send browser downloads to RDX.

## 3. MVP scope

### P0 — required for first usable release

- Add a download from an HTTP/HTTPS URL.
- Choose destination folder and filename.
- Show real progress, transferred bytes, total bytes when known, speed, and ETA when calculable.
- Pause and resume.
- Cancel and remove from queue, with clear distinction between removing a record and deleting a partial file.
- Retry transient failures with bounded exponential backoff.
- Persist queue state and recover interrupted downloads after restart.
- Download queue with queued, probing, downloading, paused, completed, failed, and cancelled states.
- Single-connection fallback for servers that do not support byte ranges.
- Multi-connection ranged download when safely supported.
- Configurable per-download connection count, with conservative default.
- Global and per-download speed limits.
- Download history and basic categories.
- Collision-safe destination handling.
- Clear errors that explain what the user can do next.

### P1 — after the MVP is stable

- Queue ordering and start/stop controls.
- Scheduling window.
- Clipboard URL detection, opt-in and unobtrusive.
- Browser extension handoff via native messaging.
- Import/export queue.
- Download checksum verification when a checksum is supplied or known.
- Per-host concurrency limits.
- Proxy configuration.
- Real-time speed history graph.
- Dark/light/system theme.
- Notifications.

### P2 — only after validating demand

- Media capture for content the user is authorized to download, respecting site access controls and applicable terms.
- Torrent support through a separately designed, well-tested subsystem.
- Advanced rules and automation.
- Cross-platform installers and platform-specific integrations.

Do not let P1/P2 features delay a reliable P0 release.

## 4. Explicit non-goals for MVP

- Bypassing DRM, paywalls, authentication, CAPTCHA, or access controls.
- Circumventing server rate limits.
- Claiming guaranteed speed multipliers.
- A cloud account or mandatory telemetry.
- A built-in browser.
- A complex plugin marketplace.
- Fake analytics or decorative charts backed by fabricated data.

## 5. Download behavior

- Probe server capabilities carefully, using HEAD only when useful and falling back to a small GET/range probe when needed.
- Detect `Accept-Ranges`, `Content-Length`, redirects, and validators such as ETag / Last-Modified.
- A server's `Accept-Ranges` header is advisory; verify actual range response behavior.
- For a ranged request, require a valid `206 Partial Content` and validate `Content-Range`.
- If range behavior is unsupported or inconsistent, fall back to a single stream.
- Never concatenate chunks from different representations. Use validators (`If-Range` where appropriate) and restart safely if the remote representation changes.
- Handle unknown content length without displaying invented percentages or ETAs.
- Treat `429`, `5xx`, timeouts, and connection resets as potentially transient; respect `Retry-After` where present.
- Do not retry permanent errors indefinitely.
- Preserve partial data only when its validity can be established.

## 6. User experience requirements

- Adding a URL should be quick and understandable.
- The app must clearly show when a download is probing, queued, active, paused, verifying, complete, or failed.
- Progress must reflect bytes actually written/verified, not bytes merely received into an uncommitted buffer.
- ETA should be hidden when the sample is unstable or insufficient.
- Explain when acceleration is unavailable.
- Use accessible keyboard focus, readable contrast, and sensible empty/error/loading states.

## 7. Definition of MVP done

A user can download a large test file from a local test server, pause it, close the app, reopen the app, resume it, and verify the final file hash. The same test must pass for a server without range support using the single-stream fallback. The UI must accurately reflect all state transitions.
