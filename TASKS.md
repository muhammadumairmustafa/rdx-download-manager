# RDX Implementation Tracker

> Update this file as work is completed. A task is not complete until its acceptance criteria are verified.

## Phase 0 — Validation
- [x] Inspect repository and preserve existing work
- [x] Inspect available design skills and record which were actually read (`impeccable`, `ui-ux-pro-max`, `ui-styling`, `design-system`; `Taste`, `Emil`, `Frontend Design` absent)
- [x] Verify current toolchain and dependency compatibility (`rustc 1.100.1`, `cargo 1.100.1`, MSVC `14.44.35207`, Windows 11 SDK, Node `v26.13.1`, npm `11.20.0`)
- [x] Record architecture decisions (`docs/IMPLEMENTATION_NOTES.md`, `docs/DESIGN_DECISIONS.md`)
- [x] Establish build/test CI (`.github/workflows/ci.yml`)

## Phase 1 — Single-stream engine
- [x] URL validation (HTTP/HTTPS only) (`ProbeService::validate_url`)
- [x] HTTP probing and redirect policy (`HttpClient`, `ProbeService::probe` with `HEAD` + `Range: bytes=0-0` fallback)
- [x] Safe filename and destination handling (`filename::sanitize`, `from_content_disposition`, `resolve_destination`)
- [x] Single-stream download (`SingleStreamDownloader`)
- [x] Accurate progress events (`SpeedCalculator`, throttled `ProgressSnapshot`)
- [x] Cancellation (`DownloadHandle` with instant `Notify` wakeup)
- [x] Local HTTP integration tests (`crates/rdx-engine/tests/engine_integration.rs` — 6/6 passed)
- [x] Verify final output hash (`finalize_file` + `hash_file_streaming` verified in integration tests)

## Phase 2 — Range engine
- [x] Range capability probe (`ProbeService::verify_range_support`, `parse_content_range`)
- [x] Correct chunk partitioning (`partition_chunks`, `validate_chunks`)
- [x] Bounded concurrent range requests (`RangeDownloader` with `Semaphore` bounded by `connection_count <= 16`)
- [x] Validate 206 and Content-Range (`RangeDownloader::download_chunk_once`)
- [x] Safe disjoint writes (`PositionalWriter` + `DedicatedWriterHandle` actor)
- [x] Single-stream fallback (`RangeOutcome::FallbackToSingleStream`)
- [x] Malformed response tests (`test_adversarial_range_responses_trigger_safe_fallback`)
- [x] Changing remote representation tests (`test_changing_etag_detected_and_not_merged`)

## Phase 3 — Persistence and queue
- [x] SQLite migrations (`001_initial.sql`, `002_queue_and_hashes.sql`)
- [x] Explicit state machine (`DownloadState::validate_transition`)
- [x] Persistent queue (`DownloadRepository`, `SettingsRepository`, `QueueManager`)
- [x] Pause/resume (`QueueManager::pause_download`, `resume_download`, `test_ranged_pause_resume_no_double_counting`)
- [x] Restart recovery (`DownloadRepository::recover_on_startup`, `test_download_crud_and_restart_recovery`)
- [x] Bounded retry policy (`RetryPolicy` with exponential backoff, jitter, `Retry-After`)
- [x] Global/per-download speed limits (`BandwidthLimiter`)

## Phase 4 — Desktop UI
- [x] Design tokens and rationale (`docs/DESIGN_DECISIONS.md`, `frontend/src/styles.css`)
- [x] Downloads screen (`DownloadsView.tsx`, `DownloadRow.tsx`)
- [x] Add-download dialog (`AddDownloadDialog.tsx`)
- [x] Queue and completed views (`DownloadsView.tsx` filters + queue reorder controls)
- [x] Details and settings (`DownloadDetailsPanel.tsx`, `SettingsView.tsx`, `ConfirmDialog.tsx`)
- [x] Real backend event integration (`frontend/src/api.ts`, `App.tsx`, `apps/desktop/src-tauri/src/lib.rs`)
- [x] Keyboard and accessibility pass (`Ctrl+N`, `Escape`, row keyboard focus, reduced-motion, contrast tokens)
- [x] Empty/error/loading states (`EmptyState.tsx`, loading skeletons, error banner, non-Tauri preview banner)

## Phase 5 — Integrations and release
- [x] Browser native messaging design review (`crates/rdx-browser-bridge` — 64 KB frame bound, HTTP/HTTPS only, filename sanitization, per-session localhost token IPC, no shell/arbitrary paths)
- [x] Browser extension (`browser-extension/` Chromium MV3 + pinned manifest key `hnmhnfbllklmjfoejaheocgbfjmfpfha` + automatic desktop Native Messaging registration + `scripts/install-native-host.ps1`)
- [ ] Clipboard monitoring opt-in
- [x] Windows packaging (`target/release/rdx-desktop.exe`, `RDX_0.1.0_x64-setup.exe` NSIS installer with `rdx-browser-bridge.exe` sidecar, startup minimized to tray, and minimize-to-tray on close)
- [ ] Clean install/uninstall test
- [ ] Dependency/license review
- [ ] Benchmark report
- [ ] Screenshots, demo, release notes

## Session log

| Date | Work | Commands/tests | Result |
|---|---|---|---|
| 2026-11-28 | Frontend scaffold, UI, unit tests, production bundle | `npx tsc --noEmit && npm test && npm run build` | Passed (6/6 tests, `frontend/dist` built) |
| 2026-11-29 | Rust toolchain + MSVC 14.44 + Windows 11 SDK verified | `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings` | Passed (0 errors, 0 warnings) |
| 2026-11-29 | Rust unit, storage, queue, and adversarial HTTP integration tests | `cargo test --workspace` | Passed (44/44 passed) |
| 2026-11-29 | Browser native messaging host + Chromium MV3 extension + UI handoff | `cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace` & frontend checks | Passed (48/48 Rust tests + 6/6 frontend tests) |
| 2026-11-29 | System tray, minimize-to-tray on close, `--minimized` startup, pinned extension ID auto-registration, NSIS sidecar installer | `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `npx tsc --noEmit && npm test && npm run build`, `npx -y @tauri-apps/cli@2 build --bundles nsis` | Passed (48/48 Rust, 6/6 frontend, `RDX_0.1.0_x64-setup.exe` 4.96 MiB) |
