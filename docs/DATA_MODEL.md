# Data Model

Use SQLite migrations and typed Rust models. The exact schema may evolve, but preserve the invariants below.

## `downloads`

Suggested fields:
- `id` — UUID or stable opaque ID, primary key.
- `url` — source URL; protect sensitive values in logs and exported diagnostics.
- `display_name` — user-facing filename.
- `destination_path` — final destination.
- `temporary_path` — partial file location.
- `status` — constrained enum/string.
- `total_bytes` — nullable integer.
- `downloaded_bytes` — integer, non-negative.
- `content_type` — nullable string.
- `etag` — nullable string.
- `last_modified` — nullable string.
- `supports_ranges` — nullable boolean until probed.
- `connection_count` — positive bounded integer.
- `speed_limit_bytes_per_sec` — nullable integer.
- `error_code` — nullable stable code.
- `error_message` — nullable safe user-facing message.
- `created_at`, `updated_at`, `started_at`, `completed_at`.

## `download_chunks`

- `id`
- `download_id` foreign key
- `chunk_index`
- `range_start`
- `range_end`
- `committed_bytes`
- `status`
- `retry_count`
- `updated_at`

Add uniqueness on `(download_id, chunk_index)` and validate range invariants in application code.

## `settings`

Store typed application preferences:
- default download directory;
- default connection count;
- max simultaneous downloads;
- global speed limit;
- clipboard monitoring enabled/disabled;
- theme preference;
- notification preference;
- collision policy.

## `download_categories`

Optional category table or enum mapping for documents, archives, video, audio, software, and other.

## Persistence rules

- Use migrations from the first commit.
- Use transactions for logically related updates.
- Do not write progress to SQLite for every tiny chunk of data; checkpoint at a controlled interval and on state transitions.
- Handle database corruption or migration failure with a clear recovery path; do not silently delete user data.
- Keep history deletion separate from deleting downloaded files.
