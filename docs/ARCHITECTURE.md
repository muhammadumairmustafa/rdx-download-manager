# Architecture

## 1. High-level structure

Keep the Rust core independent from Tauri commands and the React UI.

```text
rdx/
├── apps/
│   └── desktop/                 # Tauri application shell
├── crates/
│   ├── rdx-core/                # domain types, state machine, errors
│   ├── rdx-engine/              # HTTP probing, streaming, range scheduler
│   ├── rdx-storage/             # SQLite repositories and migrations
│   ├── rdx-queue/               # queue orchestration and scheduling
│   └── rdx-browser-bridge/      # native messaging protocol (later phase)
├── frontend/
│   ├── src/
│   └── tests/
├── browser-extension/           # later phase
├── fixtures/
├── scripts/
├── docs/
└── Cargo.toml
```

The agent may adjust this structure if there is a clear technical reason. Record the decision in an Architecture Decision Record (ADR).

## 2. Responsibility boundaries

### `rdx-core`
- Domain types and IDs.
- Download state machine.
- Progress snapshots.
- Configuration types.
- Typed errors.
- No Tauri dependency.
- No direct UI dependency.

### `rdx-engine`
- HTTP client construction and policy.
- Capability probing.
- Single-stream downloader.
- Ranged downloader.
- Retry and timeout policy.
- Safe file writing and chunk coordination.
- Hashing and finalization.
- Emits domain events or progress snapshots; does not know about React.

### `rdx-storage`
- SQLite connection and migrations.
- Download records and settings.
- Atomic state/progress checkpoints.
- Repository interfaces.
- Never store raw credentials in plaintext logs or UI diagnostics.

### `rdx-queue`
- Concurrency limits.
- Queue order and scheduling.
- Per-host limits.
- Cancellation and pause coordination.
- Restart recovery orchestration.

### Desktop shell
- Tauri commands and events.
- File/folder picker integration.
- OS notifications.
- Window lifecycle.
- No download algorithm implementation in command handlers.

### Frontend
- Presentation and user interaction.
- Typed API client for Tauri commands/events.
- No direct filesystem access beyond explicitly exposed safe capabilities.
- No simulated data in production views.

## 3. Communication

Use typed commands for requests and typed events for ongoing updates.

Potential command surface:
- `create_download`
- `pause_download`
- `resume_download`
- `cancel_download`
- `remove_download`
- `retry_download`
- `get_downloads`
- `get_download_details`
- `reorder_queue`
- `set_global_speed_limit`
- `set_download_speed_limit`
- `update_settings`
- `choose_destination`

Potential event surface:
- `download_created`
- `download_state_changed`
- `download_progress`
- `download_speed_changed`
- `download_completed`
- `download_failed`
- `queue_changed`

Do not emit an event for every tiny byte write. Throttle/coalesce progress updates to a UI-appropriate cadence while retaining accurate internal counters.

## 4. Concurrency and file safety

- Use Tokio for asynchronous I/O.
- Use bounded concurrency; do not spawn unbounded tasks per chunk.
- Use explicit cancellation tokens or equivalent structured cancellation.
- Use positional writes (`FileExt` or an appropriate cross-platform abstraction) for disjoint ranges, or a dedicated writer task.
- Ensure chunk ranges never overlap and cover the intended byte interval exactly.
- Avoid holding a global mutex during network or disk I/O.
- Use atomic temporary/partial files and a safe finalization/rename strategy.
- Make pause/cancel semantics deterministic and test them under race conditions.

## 5. Technology choices

Preferred starting point:
- Tokio, Reqwest, Serde, SQLx + SQLite, tracing, Tauri 2, React, TypeScript.

The agent must:
- check current stable versions and compatibility;
- explain why each dependency is needed;
- avoid unnecessary dependencies;
- keep dependency features minimal;
- commit `Cargo.lock` for the desktop application;
- use `cargo deny` or equivalent dependency/license review if feasible.

## 6. Observability

Use structured logs with download IDs and state transitions. Redact query strings and sensitive headers where they may contain tokens. Add debug diagnostics that users can export only after reviewing what is included.
