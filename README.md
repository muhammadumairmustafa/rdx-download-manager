# RDX — Rust Download Manager

**An Internet Download Manager built in Rust — designed around correctness, crash-safe resume, and a calm desktop UI.**

RDX is a Windows-first desktop download manager powered by an asynchronous Rust download engine (`Tokio` + `Reqwest`), `SQLite` persistence (`SQLx`), and a `Tauri 2` + `React` + `TypeScript` interface.

> **Core philosophy:** Correctness comes before headline speed. RDX verifies actual HTTP `206 Partial Content` behavior before splitting transfers across connections, keeps chunk byte ranges strictly disjoint, never merges chunks from changing remote files, never silently overwrites existing files, and only reports progress backed by bytes committed to disk.

---

⬇️ Download RDX

Latest version: v0.1.0

Get the latest Windows build from our GitHub Releases page.

<p align="center">
  <a href="YOUR_GITHUB_REPOSITORY/releases/latest">
    <img src="https://img.shields.io/badge/Download-RDX%20for%20Windows-blue?style=for-the-badge&logo=windows" alt="Download RDX for Windows">
  </a>
</p>

Installation

Visit the Latest Release.

Download the Windows .exe installer from the Assets section.

Run the installer and follow the instructions.

Launch RDX.

Platform: Windows x64

RDX is currently in early development. Bugs and feedback are welcome

## What RDX Is & What It Does

Many downloaders promise instant acceleration or display optimistic progress before data is safely written. RDX focuses on doing the fundamentals right:

- **HTTP & HTTPS downloads** with strict scheme validation (rejects `file:`, `javascript:`, `data:`, and non-HTTP(S) redirects) and cross-origin authorization header protection.
- **Capability probing (`HEAD` + `Range: bytes=0-0`)** to inspect `Content-Length`, `Content-Type`, `Content-Disposition`, `ETag`, `Last-Modified`, and real byte-range behavior—never trusting `Accept-Ranges: bytes` on faith alone.
- **Safe multi-connection ranged downloads** when verified (`1–16` bounded connections), partitioning files into non-overlapping, gap-free intervals written through a dedicated sequential/positional writer actor.
- **Automatic single-stream fallback** whenever a server does not support ranges, returns malformed `Content-Range` headers, ignores `Range` with `200 OK`, sends unexpected byte counts, or uses chunked transfer encoding with unknown length.
- **Pause, resume, cancel & restart recovery** backed by SQLite migrations and chunk-level checkpoints. Interrupted transfers recover cleanly on relaunch without double-counting bytes, and `If-Range` / validator checks catch remote file changes before merging stale chunks.
- **Bounded transient retries** with exponential backoff + jitter for timeouts, dropped streams, and `408`/`429`/`5xx` responses, respecting `Retry-After` headers.
- **Queue & bandwidth controls** including configurable max simultaneous downloads, queue reordering, per-download and global token-bucket speed limits, and file categories.
- **Integrity & filesystem safety** with constant-memory streaming SHA-256 verification, path-traversal sanitization, explicit collision policies (`Ask`, `Rename`, `Overwrite`, `Cancel`), and atomic temporary-to-destination finalization.
- **Desktop interface** built with Tauri 2, React 19, and TypeScript featuring a download-centric list view, live speed & ETA (hidden when unknown or unstable), Queue/Completed/Settings views, a Details inspector with per-chunk progress bars, Light/Dark/System themes, and keyboard shortcuts (`Ctrl+N`, `Esc`).

---

## Architecture

The Rust core is strictly decoupled from Tauri commands and the React frontend so the download engine, storage layer, and queue scheduler can be tested independently without launching a GUI window.

```text
RDX_Antigravity_Starter/
├── apps/
│   └── desktop/                 # Tauri 2 desktop shell (thin IPC commands + event forwarder)
├── crates/
│   ├── rdx-core/                # Domain models, explicit state machine, errors, rolling speed calc
│   ├── rdx-engine/              # HTTP probing, single-stream & ranged engines, retry, throttling
│   ├── rdx-storage/             # SQLite + SQLx migrations, repositories, startup recovery
│   └── rdx-queue/               # Queue orchestration, concurrency limits, bandwidth coordination
├── frontend/
│   ├── src/                     # React + TypeScript + Tailwind CSS 4 desktop UI
│   └── tests/                   # Frontend formatting unit tests
├── docs/                        # Product, architecture, engine, security, UX & design docs
└── .github/                     # GitHub Actions CI & issue templates
```

### How a Download Flows

```text
Created ──▶ Probing ──▶ Queued ──▶ Downloading ──▶ Verifying (SHA-256) ──▶ Completed
                          │            │ ▲
                          │            ▼ │
                          │          Paused / Retrying
                          ▼
               Cancelling ──▶ Cancelled   (or Failed with typed reason)
```

For deeper technical details, see:
- [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) — product scope and requirements
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — crate boundaries and concurrency rules
- [`docs/DOWNLOAD_ENGINE.md`](docs/DOWNLOAD_ENGINE.md) — probing, range validation, and recovery rules
- [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) — SQLite schema and checkpoint invariants
- [`docs/SECURITY.md`](docs/SECURITY.md) — network, filesystem, and log-redaction rules
- [`docs/DESIGN_DECISIONS.md`](docs/DESIGN_DECISIONS.md) — visual direction and token system

---

## Feature Status

| Area | Feature | Status | Notes |
|---|---|---|---|
| **Download Engine** | HTTP/HTTPS validation & scheme-restricted redirects | Implemented & Tested | Tested in `rdx-engine` |
| | `HEAD` + `Range: bytes=0-0` capability probing | Implemented & Tested | Verifies actual `206` & `Content-Range` |
| | Bounded concurrent ranged transfers (`1–16`) | Implemented & Tested | Dedicated writer actor; disjoint byte ranges |
| | Automatic single-stream fallback | Implemented & Tested | Verified against malformed/ignored ranges |
| | Pause / resume / cancel with partial-file choice | Implemented & Tested | No double-counting; `If-Range` / `ETag` checks |
| | Transient retries (`408`/`429`/`5xx`, `Retry-After`) | Implemented & Tested | Bounded exponential backoff with jitter |
| | Streaming SHA-256 verification & collision handling | Implemented & Tested | Constant-memory hash; no silent overwrite |
| **Queue & Storage** | SQLite migrations & crash/restart recovery | Implemented & Tested | `001_initial.sql`, `002_queue_and_hashes.sql` |
| | Max active downloads & queue reordering | Implemented & Tested | Persisted queue positions |
| | Global & per-download speed limits | Implemented & Tested | Dynamic token-bucket `BandwidthLimiter` |
| **Desktop UI** | Downloads, Queue, Completed & Settings screens | Implemented & Built | Tauri 2 + React 19 + TypeScript |
| | Details panel with per-chunk bars & fallback notices | Implemented | Typed Tauri commands & `rdx://*` events |
| | Light / Dark / System theme & keyboard navigation | Implemented | `Ctrl+N`, `Esc`, `tabular-nums`, reduced motion |
| **Packaging** | Windows portable `.exe`, NSIS setup & `.msi` build | Verified Locally | Built via `@tauri-apps/cli@2` (`rdx-desktop.exe`, NSIS setup, MSI) |
| **Later Phases** | Browser native messaging host & extension | Planned | Deferred to Phase 5 |
| | Clipboard URL detection (opt-in) | Planned | Modeled in settings; listener not yet wired |
| | Benchmark report & interactive UI screenshots | Planned | Pending controlled benchmark & GUI walkthrough |

---

## Tech Stack

- **Core & Engine:** Rust (Edition 2024), `tokio`, `reqwest` (`rustls` + `ring`), `sha2`, `url`, `thiserror`, `tracing`
- **Persistence:** `SQLite` via `sqlx` (WAL mode, runtime migrations)
- **Desktop Shell:** `Tauri 2`
- **Frontend:** `React 19`, `TypeScript 5`, `Vite 6`, `Tailwind CSS 4`, `lucide-react`

---

## Getting Started (Build from Source)

### Prerequisites (Windows)
1. **Rust (stable)** via [rustup.rs](https://rustup.rs/) (`x86_64-pc-windows-msvc`)
2. **Microsoft Visual Studio Build Tools** (*MSVC x64/x86 build tools* + *Windows 11/10 SDK*)
3. **Node.js** (v20+) and **npm**
4. **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 10/11)

### Run in Development Mode

```cmd
git clone https://github.com/muhammadumairmustafa/rdx-download-manager
cd RDX_Antigravity_Starter

cd frontend
npm install
npm run dev
```

In a second terminal from the repository root:

```cmd
cargo run -p rdx-desktop
```

### Build Shareable Windows `.exe` & Installers

```cmd
cd apps\desktop\src-tauri
npx @tauri-apps/cli@2 build
```

This bundles the frontend and produces:
- **Portable executable:** `target\release\rdx-desktop.exe`
- **NSIS installer:** `target\release\bundle\nsis\RDX_0.1.0_x64-setup.exe`
- **MSI installer:** `target\release\bundle\msi\RDX_0.1.0_x64_en-US.msi`

*(Note: Unsigned local builds will trigger Windows SmartScreen on other PCs until signed with a code-signing certificate.)*

---

## Testing

RDX includes unit tests, SQLite recovery tests, frontend formatting tests, and an adversarial local HTTP test server (`tokio::net::TcpListener`) that simulates valid `206` ranges, missing range support, malformed `Content-Range`, incorrect range body lengths, `200`-ignored range requests, changing `ETag`s, cross-origin redirects (`Authorization` non-forwarding), chunked unknown-length streams, `503`/`429` with `Retry-After`, abrupt TCP drops, and pause/resume SHA-256 verification.

```cmd
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

cd frontend
npx tsc --noEmit
npm test
npm run build
```

---

## Security & Privacy

- Only `http://` and `https://` URLs are accepted; redirects to other schemes are blocked.
- Query strings and embedded URL credentials are redacted from logs (`redact_url`).
- Downloaded files are never executed automatically.
- Existing destination files are never silently overwritten.
- No accounts and no telemetry by default.

See [`docs/SECURITY.md`](docs/SECURITY.md) for the full policy.

---

## Known Limitations

- Interactive GUI end-to-end walkthrough and live application screenshots have not yet been captured.
- Browser native messaging (`rdx-browser-bridge`), browser extension, and clipboard monitoring listener are planned for Phase 5.
- No benchmark numbers are published yet; controlled benchmarks will follow [`docs/TESTING_AND_BENCHMARKS.md`](docs/TESTING_AND_BENCHMARKS.md).

---

## Contributing & License

- Contributions are welcome! See [`CONTRIBUTING.md`](CONTRIBUTING.md) for engineering rules and PR checks.
- Licensed under the [MIT License](LICENSE).
