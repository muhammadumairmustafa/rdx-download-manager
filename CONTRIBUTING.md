# Contributing to RDX

Thank you for contributing to RDX!

## Engineering Principles

1. **Correctness over headline speed:** Never merge partial chunks from mismatched representations (`ETag` / `Last-Modified`), never trust `Accept-Ranges` without verifying `206 Partial Content` and `Content-Range`, and never silently overwrite existing files.
2. **Keep core crates UI-agnostic:** `rdx-core`, `rdx-engine`, `rdx-storage`, and `rdx-queue` must remain testable without Tauri or React. Tauri commands in `apps/desktop/src-tauri` must stay thin adapters.
3. **Security & privacy:** Only support `http://` and `https://`, sanitize filenames against path traversal, and redact query strings/credentials in logs and diagnostics.
4. **Honesty in UI and docs:** Never display fabricated progress, speeds, ETAs, or unverified benchmark numbers.

## Before Opening a Pull Request

Run all workspace and frontend checks locally:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

cd frontend
npx tsc --noEmit
npm test
npm run build
```

Update `TASKS.md` or relevant `docs/` files if your change alters architecture, schema, or behavior.
