<p align="center">
  <img src="apps/desktop/src-tauri/icons/128x128@2x.png" alt="Project Logo" width="150" />
</p>

# RDX — Rust Download Manager

**An Internet Download Manager built in Rust — designed around correctness, crash-safe resume, and a calm desktop UI.**

RDX is a Windows-first desktop download manager powered by an asynchronous Rust download engine (`Tokio` + `Reqwest`), `SQLite` persistence (`SQLx`), and a `Tauri 2` + `React` + `TypeScript` interface.

> **Core philosophy:** Correctness comes before headline speed. RDX verifies actual HTTP `206 Partial Content` behavior before splitting transfers across connections, keeps chunk byte ranges strictly disjoint, never merges chunks from changing remote files, never silently overwrites existing files, and only reports progress backed by bytes committed to disk.

---

## Download & Quick Start (Windows)

Get prebuilt releases from the **[GitHub Releases Page](https://github.com/muhammadumairmustafa/rdx-download-manager/releases/)**:

| Component | Download Link | Notes |
|---|---|---|
| **GitHub Releases** | **[All Releases](https://github.com/muhammadumairmustafa/rdx-download-manager/releases/)** | Browse release notes and all version assets |
| **Windows Installer (`.exe`)** | **[Latest Releases Page](https://github.com/muhammadumairmustafa/rdx-download-manager/releases/latest)** | Includes `rdx-desktop.exe` + bundled `rdx-browser-bridge.exe` sidecar (`RDX_0.1.0_x64-setup.exe`) |
| **Browser Extension (`.zip`)** | **[Download `rdx-extension.zip`](https://github.com/muhammadumairmustafa/rdx-download-manager/blob/main/rdx-extension.zip)** | Chromium MV3 extension for Chrome, Edge, and Brave |

### 1-Minute Setup

1. **Install RDX Desktop:** Download and run the Windows setup `.exe` from [Releases](https://github.com/muhammadumairmustafa/rdx-download-manager/releases/).
   - RDX installs the desktop app plus the bundled `rdx-browser-bridge.exe` Native Messaging sidecar, registers startup minimized to the system tray, and automatically registers Chrome, Edge, Chromium, and Brave Native Messaging on launch.
2. **Download & Extract Extension:** Click **[Download `rdx-extension.zip`](https://github.com/muhammadumairmustafa/rdx-download-manager/releases/latest/download/rdx-extension.zip)** and extract it (you will get the `browser-extension/` folder).
3. **Load in Chrome / Edge / Brave:**
   - Open `chrome://extensions` (or `edge://extensions`)
   - Enable **Developer mode**
   - Click **Load unpacked** and select the extracted `browser-extension/` folder
   - Thanks to the pinned manifest key (`hnmhnfbllklmjfoejaheocgbfjmfpfha`), **no Extension ID copying or manual PowerShell scripts are required**. Open the extension popup to confirm it shows **Connected to RDX**.

---

## What RDX Is & What It Does

Many downloaders promise instant acceleration or display optimistic progress before data is safely written. RDX focuses on doing the fundamentals right:

### Core Download Engine
- **HTTP & HTTPS downloads** with strict scheme validation (rejects `file:`, `javascript:`, `data:`, and non-HTTP(S) redirects) and cross-origin authorization header protection.
- **Capability probing (`HEAD` + `Range: bytes=0-0`)** to inspect `Content-Length`, `Content-Type`, `Content-Disposition`, `ETag`, `Last-Modified`, and real byte-range behavior—never trusting `Accept-Ranges: bytes` on faith alone.
- **Safe multi-connection ranged downloads** when verified (`1–16` bounded connections), partitioning files into non-overlapping, gap-free intervals written through a dedicated sequential/positional writer actor.
- **Automatic single-stream fallback** whenever a server does not support ranges, returns malformed `Content-Range` headers, ignores `Range` with `200 OK`, sends unexpected byte counts, or uses chunked transfer encoding with unknown length.
- **Pause, resume, cancel & restart recovery** backed by SQLite migrations and chunk-level checkpoints. Interrupted transfers recover cleanly on relaunch without double-counting bytes, and `If-Range` / validator checks catch remote file changes before merging stale chunks.
- **Bounded transient retries** with exponential backoff + jitter for timeouts, dropped streams, and `408`/`429`/`5xx` responses, respecting `Retry-After` headers.
- **Queue & bandwidth controls** including configurable max simultaneous downloads, queue reordering, per-download and global token-bucket speed limits, and file categories.
- **Integrity & filesystem safety** with constant-memory streaming SHA-256 verification, path-traversal sanitization, explicit collision policies (`Ask`, `Rename`, `Overwrite`, `Cancel`), and atomic temporary-to-destination finalization.

### Desktop App, System Tray & Browser Integration
- **Desktop interface** built with Tauri 2, React 19, and TypeScript featuring a download-centric list view, live speed & ETA (hidden when unknown or unstable), Queue/Completed/Settings views, a Details inspector with per-chunk progress bars, Light/Dark/System themes, and keyboard shortcuts (`Ctrl+N`, `Esc`).
- **System tray & Windows startup behavior** — RDX can start automatically with Windows minimized to the system tray (`--minimized`), minimize to the tray when clicking the close button (**X**), and restore or open **Add Download** directly from the tray menu (all toggles configurable under **Settings → Startup & System Tray**).
- **Windows NSIS installer** bundling `rdx-browser-bridge.exe` as a sidecar, handling clean upgrades (`taskkill` before replacing binaries) and uninstall registry cleanup.
- **Chromium MV3 browser extension (`rdx-extension.zip`)**:
  - Automatically captures browser file downloads (`chrome.downloads.onCreated`) and cancels Chrome's duplicate transfer only after RDX confirms receipt.
  - Adds a **"Download with RDX"** right-click context menu on links, `<video>`, and `<audio>` elements.
  - Provides opt-in detection of direct non-DRM HTTP/HTTPS media files (`.mp4`, `.webm`, `.mkv`, `.mp3`, `.flac`, `.ogg`, `.wav`) in the active tab popup. *(Encrypted/adaptive DRM streams such as YouTube are intentionally not bypassed.)*
- **Zero-copy-paste Native Messaging & Trusted Origins** — RDX Desktop automatically registers `%APPDATA%\com.rdx.download-manager\com.rdx.bridge.json` for Chrome, Edge, Chromium, and Brave using the extension's fixed ID (`hnmhnfbllklmjfoejaheocgbfjmfpfha`). Incoming handoffs either open the confirmation dialog or auto-start for trusted origins configured in **Settings**.

---

## Architecture

The Rust core is strictly decoupled from Tauri commands and the React frontend so the download engine, storage layer, and queue scheduler can be tested independently without launching a GUI window.

```text
rdx-download-manager/
├── apps/
│   └── desktop/                 # Tauri 2 desktop shell (thin IPC commands + event forwarder)
├── crates/
│   ├── rdx-core/                # Domain models, explicit state machine, errors, rolling speed calc
│   ├── rdx-engine/              # HTTP probing, single-stream & ranged engines, retry, throttling
│   ├── rdx-storage/             # SQLite + SQLx migrations, repositories, startup recovery
│   ├── rdx-queue/               # Queue orchestration, concurrency limits, bandwidth coordination
│   └── rdx-browser-bridge/      # Chrome/Edge Native Messaging host + local IPC client
├── browser-extension/           # Chromium MV3 extension (pinned ID, zero-copy-paste auto connect)
├── scripts/                     # Sidecar packaging & optional Native Messaging setup scripts
├── frontend/
│   ├── src/                     # React + TypeScript + Tailwind CSS 4 desktop UI
│   └── tests/                   # Frontend formatting unit tests
├── .github/                     # GitHub Actions CI & issue templates
├── Cargo.toml                   # Workspace manifest
├── CONTRIBUTING.md              # Engineering rules & PR checks
├── LICENSE                      # MIT License
└── TASKS.md                     # Implementation tracker & test log
```

### Download Lifecycle

```text
Created ──▶ Probing ──▶ Queued ──▶ Downloading ──▶ Verifying (SHA-256) ──▶ Completed
                          │            │ ▲
                          │            ▼ │
                          │          Paused / Retrying
                          ▼
               Cancelling ──▶ Cancelled   (or Failed with typed reason)
```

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
| **Packaging & Tray** | Windows NSIS setup, tray icon, startup minimized & minimize-to-tray | Verified Locally | `RDX_0.1.0_x64-setup.exe` bundles `rdx-browser-bridge.exe` sidecar |
| **Browser Extension** | Chromium MV3 extension + auto-registered Native Messaging host | Implemented & Tested | Auto-connects via pinned ID (`hnmhnfbllklmjfoejaheocgbfjmfpfha`); YouTube/DRM not bypassed |
| **Planned** | Clipboard URL detection (opt-in) | Planned | Modeled in settings; listener not yet wired |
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
git clone https://github.com/muhammadumairmustafa/rdx-download-manager.git
cd rdx-download-manager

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

### Browser Extension (Chrome / Edge / Brave)

1. Install **RDX** using `RDX_0.1.0_x64-setup.exe` (which bundles `rdx-browser-bridge.exe`, registers Windows startup minimized to tray, and automatically registers Chrome/Edge Native Messaging on first launch).
2. Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode**, and click **Load unpacked** on [`browser-extension/`](browser-extension).
   - Thanks to the pinned manifest key (`hnmhnfbllklmjfoejaheocgbfjmfpfha`), no Extension ID copying or manual registry commands are needed.
3. See [`browser-extension/README.md`](browser-extension/README.md) for permissions, usage, and developer setup.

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

- Only `http://` and `https://` URLs are accepted across both the engine and browser bridge; redirects to other schemes are blocked.
- Browser Native Messaging enforces a strict `64 KB` frame limit, filename sanitization, constant-time per-session localhost IPC token verification, and never exposes shell commands or arbitrary filesystem paths.
- Query strings and embedded URL credentials are redacted from logs (`redact_url`).
- Downloaded files are never executed automatically.
- Existing destination files are never silently overwritten.
- Encrypted/adaptive DRM streams (such as YouTube) and access controls are never bypassed.
- No accounts and no telemetry by default.

---

## Known Limitations

- Interactive GUI end-to-end walkthrough and live application screenshots have not yet been captured.
- Opt-in clipboard URL monitoring listener is modeled in settings (`clipboard_monitoring`) and planned for a future update.
- No benchmark numbers are published yet.
- The Chromium MV3 extension intentionally supports direct non-DRM HTTP/HTTPS files and browser download handoffs; encrypted/adaptive DRM streams (such as YouTube) are not bypassed.

---

## Contributing & License

- Contributions are welcome! See [`CONTRIBUTING.md`](CONTRIBUTING.md) for engineering rules and PR checks.
- Automated CI runs on pushes and pull requests via [`.github/workflows/ci.yml`](.github/workflows/ci.yml).
- Licensed under the [MIT License](LICENSE).
