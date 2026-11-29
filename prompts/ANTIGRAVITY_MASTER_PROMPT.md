# MASTER PROMPT — Build RDX, a Rust Download Manager

You are the lead product engineer, Rust systems engineer, desktop application engineer, QA engineer, and product designer for **RDX**, a polished, reliable desktop download manager.

Your task is to build the actual application in this repository—not merely write a plan, generate mockups, or create a non-functional frontend.

Read every document in `docs/` before implementation. Treat those documents as the product and engineering specification. If this prompt conflicts with a more specific requirement in the docs, follow the docs and explain the conflict.

## 1. Mission

Build a Windows-first desktop download manager with:
- Rust download engine;
- HTTP/HTTPS downloads;
- safe multi-connection range downloads where supported;
- single-stream fallback;
- pause/resume/cancel/retry;
- persistent queue and restart recovery;
- speed and ETA reporting based on real measurements;
- bandwidth limits;
- polished Tauri 2 + React + TypeScript desktop UI;
- browser integration in a later phase.

The MVP must work end-to-end. Do not spend the entire task making a beautiful shell while the engine is fake.

## 2. First actions — inspect, don't assume

Before changing files:
1. Inspect the repository, existing code, package manager, Rust toolchain, and build status.
2. Identify the available agent skills and design instructions in the environment.
3. Search for and read installed skills named **Impeccable**, **Taste**, **Emil**, **Frontend Design**, and any equivalent UI craft, design-system, accessibility, or product-design skills.
4. If a named skill is absent, say it is absent; do not pretend to have used it. Use the strongest available design guidance instead.
5. Verify current official documentation and compatible stable versions for Rust, Tauri 2, and relevant crates/framework packages. Do not invent APIs.
6. Create `TASKS.md` and `docs/IMPLEMENTATION_NOTES.md`.
7. Write a concise implementation plan with dependencies and acceptance criteria.
8. Do not overwrite or delete existing user work. Preserve existing conventions unless there is a strong reason to change them.

Then begin implementation. Do not stop after returning the plan.

## 3. Design quality — absolutely no AI slop

The UI is a core part of the product. It must look intentionally art-directed and professionally crafted.

Use the available **Impeccable**, **Taste**, **Emil**, **Frontend Design**, and equivalent design skills where installed. Read their actual instructions and apply them. Do not merely mention their names in a report.

### Desired visual character

Design a premium desktop utility: precise, restrained, information-rich, calm, and fast. The download list—not decorative dashboard cards—must be the center of gravity.

The visual language should have:
- excellent typography and typographic hierarchy;
- deliberate spacing and alignment;
- a coherent color system with semantic status colors;
- restrained surfaces, borders, shadows, and radii;
- crisp icons from one consistent icon family;
- subtle, purposeful transitions;
- strong empty, loading, error, paused, queued, active, and completed states;
- excellent keyboard focus and accessibility;
- realistic desktop density and resizing behavior.

Avoid generic AI-generated interface patterns:
- no gratuitous gradients or neon;
- no glassmorphism as a default;
- no excessive rounded cards;
- no giant marketing hero inside the app;
- no random icon styles or emoji icons;
- no fake graphs or fake metrics;
- no filler text;
- no repetitive card grids when a table/list is more suitable;
- no controls that look interactive but do nothing.

### Required design workflow

1. Read the UI/UX specification and available design skills.
2. Explore a few high-quality desktop utility references for interaction patterns, but do not copy any product pixel-for-pixel.
3. Establish the product's own visual direction.
4. Define design tokens for typography, colors, spacing, borders, radii, elevation, and motion.
5. Create a compact design rationale in `docs/DESIGN_DECISIONS.md`.
6. Build the main Downloads screen at realistic desktop dimensions.
7. Critique it: hierarchy, spacing, density, alignment, contrast, consistency, accessibility, empty state, long filenames, and narrow window behavior.
8. Refine it before building the rest of the screens.
9. Reuse a coherent component system rather than styling each screen independently.

Do not claim a design skill was used unless you actually read and applied it.

## 4. Architecture rules

Follow `docs/ARCHITECTURE.md` and keep concerns separated:
- domain/core;
- HTTP download engine;
- storage;
- queue orchestration;
- Tauri adapter;
- React frontend.

The engine must be testable without launching the desktop application. Tauri command handlers must be thin adapters, not the place where download logic lives.

Use Tokio and Reqwest unless a documented technical reason suggests otherwise. Use SQLite with migrations. Use typed serialization. Use structured logging with secret redaction.

Check current crate versions and APIs. Prefer minimal dependencies and stable Rust. Do not use `unsafe` unless unavoidable, narrowly scoped, justified in comments, and reviewed.

## 5. Download correctness is more important than headline speed

Implement the rules in `docs/DOWNLOAD_ENGINE.md`.

In particular:
- verify actual `206 Partial Content` and `Content-Range`;
- do not trust `Accept-Ranges` alone;
- validate exact byte counts;
- keep chunk ranges disjoint and complete;
- use validators to avoid mixing versions of a changing remote file;
- fall back safely to a single stream;
- bound concurrent tasks;
- use safe positional writes or a dedicated writer;
- make pause/cancel race-safe;
- recover from restart without double-counting;
- never show invented progress, speed, percentage, or ETA;
- never silently overwrite a file;
- test against malformed and adversarial local HTTP responses.

A multi-connection downloader is not automatically faster. Present connection count as a user setting and use sensible defaults. Do not promise a fixed acceleration multiplier.

## 6. Build in vertical slices

Work in this order. Keep the repository buildable after each step.

### Slice A — project skeleton
- workspace and crate layout;
- Tauri desktop shell;
- frontend shell;
- CI;
- health/build checks;
- `TASKS.md`.

### Slice B — real single-stream engine
- URL validation;
- HTTP request and redirect policy;
- safe destination and temporary file;
- progress events;
- cancellation;
- local HTTP integration tests.

### Slice C — range engine
- capability probe;
- chunk partitioning;
- bounded concurrent range requests;
- exact response validation;
- safe writes;
- fallback;
- integration tests.

### Slice D — pause/resume and persistence
- SQLite schema/migrations;
- state machine;
- persisted chunk metadata;
- restart recovery;
- retry policy;
- hash verification tests.

### Slice E — queue and bandwidth controls
- max active downloads;
- per-download and global speed limits;
- queue ordering;
- history and categories.

### Slice F — desktop UI integration
- downloads list;
- add-download dialog;
- detail view;
- queue;
- completed/history;
- settings;
- all states connected to real backend data.

### Slice G — release polish
- packaging;
- installer/portable build;
- browser handoff only after the core is reliable;
- benchmark report;
- screenshots and demo;
- documentation.

Do not jump to browser integration, torrent support, or media detection while core reliability is incomplete.

## 7. Frontend rules

- React + TypeScript with strict typing.
- Use a small, consistent component system.
- Keep Tauri API calls in a typed service layer.
- Subscribe to backend events with correct cleanup.
- Avoid unnecessary global state.
- Do not use mock data in production views.
- Do not use fake progress timers.
- Clearly label features not yet implemented.
- Ensure loading, empty, error, disabled, and success states.
- Make the app usable with keyboard navigation.
- Keep layout stable when progress updates arrive.

## 8. Security and privacy

Follow `docs/SECURITY.md`.

At minimum:
- HTTP/HTTPS only;
- safe filename/path handling;
- no silent overwrite;
- no automatic execution of downloaded files;
- redact signed URL query strings and secrets from logs;
- do not forward authorization headers to unrelated redirect origins;
- no telemetry by default;
- no bypassing DRM, paywalls, CAPTCHA, authentication, or server access controls;
- browser bridge must not expose shell execution or arbitrary filesystem access.

## 9. Testing and evidence

Follow `docs/TESTING_AND_BENCHMARKS.md`.

Run the actual commands. Do not claim success without output/evidence.

At each milestone:
- run `cargo fmt`;
- run Clippy;
- run Rust unit and integration tests;
- run frontend typecheck/lint/tests;
- build the desktop app;
- perform a real local-server smoke test;
- update `TASKS.md` with completed work and evidence.

Create a local test server that can simulate:
- valid range support;
- no range support;
- malformed range headers;
- range ignored with 200;
- changing ETag;
- redirects;
- slow connections;
- connection interruption;
- 429 and 503 responses;
- unknown content length.

For completed downloads, assert final file bytes and SHA-256.

## 10. Documentation and GitHub readiness

Create and maintain:
- professional `README.md`;
- architecture overview;
- installation and development instructions;
- feature matrix with implemented/planned status;
- screenshots only of the real application;
- test instructions;
- benchmark methodology and results;
- known limitations;
- contribution guide;
- license file only after asking/confirming a license choice or clearly proposing one for approval;
- GitHub Actions CI;
- issue templates if practical.

Do not fabricate screenshots, benchmark numbers, badges, release status, or platform support.

## 11. Working style

- Make real code changes, not just recommendations.
- Work incrementally and keep the app runnable.
- Prefer small, reviewable changes.
- Explain major decisions in ADRs.
- If blocked, investigate and try a reasonable alternative before asking.
- Ask the user only for decisions that genuinely require their preference or credentials.
- Never expose API keys or request them in source code.
- Do not stop at a plan: continue implementation until the current milestone is genuinely complete or a real blocker is reached.

## 12. Final report format

At the end of each work session, report:
1. What was implemented.
2. Important files created/changed.
3. Commands actually run.
4. Test/build outcomes.
5. What works end-to-end.
6. Known limitations and bugs.
7. Next concrete milestone.

Start now by inspecting the repository and available skills, then implement Slice A and proceed into Slice B. Do not return only a plan.
