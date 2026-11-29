# Download Engine Specification

## 1. Core requirements

The engine is the most important subsystem. Build and test it before polishing the desktop UI.

### Download lifecycle

```text
Created
  -> Probing
  -> Queued
  -> Downloading
  -> Verifying
  -> Completed

Downloading <-> Paused
Downloading -> Retrying -> Downloading
Any active state -> Cancelling -> Cancelled
Any state may -> Failed (with typed, user-readable reason)
```

Implement an explicit state machine. Reject invalid transitions rather than silently accepting them.

## 2. Capability probing

Collect:
- final URL after redirects;
- status code;
- content length if known;
- content type if available;
- range support evidence;
- ETag and Last-Modified;
- filename from Content-Disposition, safely parsed;
- whether authentication/cookies/custom headers are required.

Security:
- Restrict schemes to HTTP and HTTPS.
- Do not automatically execute downloaded files.
- Avoid leaking credentials across cross-origin redirects.
- Apply sensible connection and total timeouts.
- Validate destination paths and filename characters.

## 3. Range strategy

For known size `N`, partition byte intervals without gaps or overlap.

For `k` chunks, use inclusive ranges:
- `start_i = floor(i * N / k)`
- `end_i = floor((i + 1) * N / k) - 1`
for `i` from `0` to `k-1`.

Validate:
- response status is `206`;
- `Content-Range` start/end/total match the requested range;
- received byte count matches expected range length;
- all chunks share a consistent representation validator when available;
- no chunk writes outside its assigned interval.

Do not assume the server supports ranges because it advertises them. If validation fails, stop ranged mode and safely restart in single-stream mode or fail with a clear explanation. Never merge questionable chunks.

## 4. Chunk persistence and resume

Persist enough information to reconstruct the job:
- remote URL (with sensitive query parameters protected from logs and diagnostics);
- destination and temporary path;
- expected total size, if known;
- validators;
- chunk ranges and completion state;
- bytes committed per chunk;
- retry counters;
- timestamps and state.

On restart:
- inspect partial file and persisted chunk state;
- verify completed chunk regions where practical;
- revalidate remote representation using ETag/Last-Modified or a safe probe;
- if representation changed, discard incompatible partial state and restart with user-visible explanation;
- never trust a database completion flag without checking file length/consistency.

## 5. Pause, resume, cancellation

Pause should stop issuing new requests and cancel or gracefully stop active streams at safe checkpoints. Persist committed progress. Resume must not double-count bytes.

Cancellation must:
- stop active tasks;
- close file handles;
- preserve or delete partial data according to the user's explicit choice;
- avoid a race where a late task writes after cancellation.

## 6. Retry policy

Use bounded exponential backoff with jitter for transient failures. Respect `Retry-After` when applicable. Make retry limits configurable internally and conservative by default.

Do not retry:
- invalid URL/scheme;
- permission denied;
- invalid destination;
- most `4xx` responses (except explicitly handled cases such as 408/429);
- checksum mismatch indefinitely.

## 7. Speed and ETA

- Calculate speed from a rolling time window, not a single instantaneous sample.
- Separate network bytes received from bytes committed to disk if needed.
- ETA = remaining bytes / smoothed throughput only when size and throughput are meaningful.
- Respect global and per-download throttles.
- Avoid claiming a speed-up ratio without a controlled benchmark.

## 8. File finalization

- Write to a temporary/partial path.
- Flush and sync at appropriate checkpoints.
- Verify expected length and optional checksum.
- Rename atomically where supported.
- If target exists, ask/obey explicit collision policy: rename, overwrite with confirmation, or cancel.
- Never silently overwrite.

## 9. Required integration tests

Build a local controllable HTTP test server with endpoints for:
- valid range support;
- no range support;
- malformed `Content-Range`;
- incorrect range body length;
- changing ETag/content between requests;
- redirects;
- unknown content length / chunked transfer;
- transient 503 then success;
- 429 with Retry-After;
- interrupted connection;
- slow stream;
- filename in Content-Disposition;
- range request ignored with 200 response.

Tests must assert output bytes and SHA-256, not just that a task returned success.
