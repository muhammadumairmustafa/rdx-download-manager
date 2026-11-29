# Development Roadmap

## Phase 0 — Repository and technical validation

Deliver:
- inspect existing repository and installed agent skills;
- verify current Rust/Tauri/React toolchain;
- choose workspace layout;
- ADRs for major choices;
- buildable empty desktop shell;
- CI for formatting, lint, tests, and build.

Exit criteria: clean clone builds with documented commands.

## Phase 1 — Standalone Rust downloader

Deliver:
- URL validation;
- HTTP probing;
- single-stream download;
- safe temporary file handling;
- progress events;
- cancellation;
- integration test server.

Exit criteria: verified file download from local test server.

## Phase 2 — Ranged download engine

Deliver:
- validated range probing;
- chunk partitioning;
- bounded concurrent requests;
- positional writes or safe writer design;
- fallback to single stream;
- chunk-level persistence;
- pause/resume and restart recovery.

Exit criteria: pause, restart, resume, and verify hash; all range edge-case tests pass.

## Phase 3 — Queue and persistence

Deliver:
- SQLite migrations and repositories;
- persistent queue;
- retry policy;
- global/per-download speed limits;
- history and categories.

Exit criteria: restart recovery and queue operations pass integration tests.

## Phase 4 — Desktop product UI

Deliver:
- final visual direction and tokens;
- downloads list;
- add-download dialog;
- details, queue, completed, settings;
- real Tauri command/event integration;
- keyboard accessibility and error states.

Exit criteria: no production mock data; real end-to-end download flow works.

## Phase 5 — Browser handoff and polish

Deliver:
- native messaging host;
- Chromium extension first;
- Firefox support if feasible;
- clipboard monitoring opt-in;
- notifications;
- packaging and installer;
- signed builds only when signing credentials are available.

Exit criteria: browser-to-RDX handoff works securely and is documented.

## Phase 6 — Release quality

Deliver:
- Windows installer and portable build;
- clean installation/uninstallation;
- crash and recovery testing;
- dependency/license audit;
- benchmark report;
- screenshots and demo video;
- release notes and issue templates.

## Working rules

- Work in small vertical slices.
- Keep the application buildable after every phase.
- Do not create UI controls for unimplemented backend functions.
- Keep a `TASKS.md` with status and evidence.
- At the end of each phase, summarize files changed, commands run, test outcomes, known issues, and next steps.
