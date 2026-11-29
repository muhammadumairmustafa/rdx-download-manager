# Testing and Benchmarking

## Quality gates

Before each milestone is marked complete:
- `cargo fmt --all -- --check`
- `cargo clippy --workspace --all-targets --all-features -- -D warnings` (adjust feature invocation if required)
- `cargo test --workspace`
- frontend typecheck and lint
- frontend unit tests
- desktop build
- local HTTP integration tests
- manual smoke test of the milestone

Document commands and actual outcomes. Never report tests as passing unless they were run.

## Test layers

### Unit tests
- range partitioning, including sizes smaller than chunk count;
- state-machine transition validity;
- retry/backoff policy;
- filename parsing and sanitization;
- speed and ETA calculations;
- queue ordering;
- speed limiter calculations.

### Integration tests
Use a local HTTP server with controllable behavior. See `DOWNLOAD_ENGINE.md`.

### End-to-end tests
- add URL and choose destination;
- start and pause;
- close/reopen and recover;
- resume and complete;
- verify SHA-256;
- cancel and choose whether to retain partial file;
- handle destination collision;
- recover from transient server error.

## Benchmark policy

Compare:
- one connection vs multiple connections;
- multiple connection counts (e.g. 2, 4, 8, 16);
- different file sizes;
- local loopback and a controlled remote test server;
- CPU and memory use;
- disk throughput and write contention.

Record:
- hardware and OS;
- server configuration;
- network conditions;
- file size and checksum;
- number of runs;
- median and variance;
- exact app version and settings.

Do not claim RDX is faster than IDM or another product without a fair, reproducible, like-for-like benchmark. A faster result on one server is not proof of general superiority.
