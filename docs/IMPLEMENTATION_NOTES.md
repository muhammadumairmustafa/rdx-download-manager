# Implementation Notes

## Environment Assessment (2026-11-28)

### Toolchain
- **Node.js**: v26.13.1 ✅
- **npm**: 11.20.0 ✅ (via cmd.exe; PS execution policy blocks .ps1 wrapper)
- **Python**: 3.15.2 ✅
- **Rust**: Installing via rustup (stable toolchain)
- **OS**: Windows

### Design Skills Audit
| Skill | Status | Notes |
|-------|--------|-------|
| Impeccable | ✅ Read | v4.11.1 — Full design director skill with modes, commands, craft-floor |
| ui-ux-pro-max | ✅ Read | Design system generation, 79 styles, 192 palettes, 74 font pairings |
| ui-styling | ✅ Read | shadcn/ui + Tailwind + canvas design systems |
| design-system | ✅ Read | Three-layer token architecture (primitive→semantic→component) |
| Taste | ❌ Absent | Not installed in this environment |
| Emil | ❌ Absent | Not installed in this environment |
| Frontend Design | ❌ Absent | Not installed (closest: `design`, `ui-styling`) |

### Architecture Decisions

**ADR-001: Workspace Layout**
Follow `docs/ARCHITECTURE.md` crate structure: `rdx-core`, `rdx-engine`, `rdx-storage`, `rdx-queue` under `crates/`, desktop shell under `apps/desktop/`, frontend under `frontend/`.

**ADR-002: Technology Stack**
- Rust stable + Tokio + Reqwest + Serde + tracing
- SQLx + SQLite (compile-time checked queries where practical, runtime migrations)
- Tauri 2 (latest stable)
- React 19 + TypeScript 5 + Vite
- Tailwind CSS 4 for styling (utility-first, no component library overhead)
- Lucide icons (consistent, MIT-licensed icon family)

**ADR-003: Design Token System**
Three-layer token architecture per design-system skill:
- Primitive: raw color values, spacing scale, type scale
- Semantic: purpose-mapped aliases (surface, text, border, status colors)
- Component: component-specific tokens derived from semantic layer
All tokens as CSS custom properties, consumed via Tailwind theme.

**ADR-004: Impeccable Mode**
This is an **Operate** mode surface — the visitor completes a task (managing downloads). Brand lives in precise details. Scanability, consistency, and the real usage scene outrank expression.

**ADR-005: SQLite Migration Strategy**
Use sqlx migrations from first commit. Migrations are SQL files in `crates/rdx-storage/migrations/`. Runtime migration on app start with version tracking.

**ADR-006: Event Communication**
Tauri typed commands for requests, typed events for ongoing updates. Progress events throttled to ~4-10Hz to avoid UI jitter while maintaining responsive feel.

## Implementation Order

### Slice A — Project Skeleton
1. Cargo workspace with all crates (empty libs)
2. Tauri 2 desktop app shell
3. React + TypeScript + Vite frontend
4. Basic CI configuration
5. Build verification

### Slice B — Single-Stream Engine
1. URL validation (HTTP/HTTPS only, scheme check)
2. HTTP client with redirect policy
3. Capability probing (HEAD/GET)
4. Safe filename extraction from Content-Disposition
5. Temporary file management
6. Single-stream download with progress
7. Cancellation via CancellationToken
8. Local HTTP test server
9. Integration tests with SHA-256 verification

### Slice C — Range Engine
1. Range probe with actual 206 verification
2. Chunk partitioning (disjoint, complete)
3. Bounded concurrent range requests
4. Response validation (status, Content-Range, byte count)
5. Safe positional writes
6. Fallback to single-stream
7. Validator consistency checking (ETag/Last-Modified)
8. Integration tests for all edge cases

### Slice D — Pause/Resume and Persistence
1. SQLite schema + initial migration
2. Download state machine (explicit, reject invalid transitions)
3. Chunk metadata persistence
4. Restart recovery with file/DB consistency check
5. Representation revalidation on resume
6. Retry policy (exponential backoff + jitter, Retry-After)

### Slice E — Queue and Bandwidth
1. Max active downloads enforcement
2. Per-download and global speed limits (token bucket)
3. Queue ordering
4. History and categories
5. Per-host concurrency limits

### Slice F — Desktop UI
1. Design tokens and visual direction
2. Downloads list (center of gravity)
3. Add-download dialog
4. Download detail view
5. Queue management
6. Completed/history view
7. Settings screen
8. All states: empty, loading, error, active, paused, queued, completed, failed
9. Keyboard navigation and accessibility

### Slice G — Polish
1. Windows packaging (MSI/NSIS)
2. README with real screenshots
3. Benchmark methodology
4. Known limitations documentation
