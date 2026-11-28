use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use rdx_core::types::CollisionPolicy;
use rdx_engine::HttpClient;
use rdx_engine::probe::{ProbeService, resolve_destination};
use rdx_engine::range_downloader::{RangeDownloadParams, RangeDownloader, RangeOutcome};
use rdx_engine::retry::RetryPolicy;
use rdx_engine::single_stream::{DownloadOutcome, SingleStreamDownloader, SingleStreamParams};
use rdx_engine::throttle::BandwidthLimiter;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use url::Url;
use uuid::Uuid;

fn sha256_hex(data: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(data);
    hex::encode(h.finalize())
}

fn make_payload(len: usize, seed: u8) -> Vec<u8> {
    (0..len)
        .map(|i| seed.wrapping_add((i.wrapping_mul(31) ^ (i >> 3)) as u8))
        .collect()
}

/// Controllable adversarial HTTP/1.1 test server built directly on TcpListener.
struct TestServer {
    addr: std::net::SocketAddr,
    _shutdown: tokio::sync::oneshot::Sender<()>,
}

#[derive(Clone)]
enum RouteBehavior {
    /// Normal server supporting byte ranges cleanly.
    ValidRange {
        data: Arc<Vec<u8>>,
        etag: String,
        content_disposition: Option<String>,
    },
    /// Server that does not support ranges (Accept-Ranges: none, always 200).
    NoRange { data: Arc<Vec<u8>> },
    /// Server advertises Accept-Ranges: bytes, returns 206 with malformed Content-Range,
    /// while returning full 200 for plain GET.
    MalformedContentRange { data: Arc<Vec<u8>> },
    /// Server advertises Accept-Ranges: bytes, returns 206 with more bytes than Content-Range claims.
    IncorrectRangeLength { data: Arc<Vec<u8>> },
    /// Server advertises Accept-Ranges: bytes, then ignores Range header on chunk GETs and returns 200.
    RangeIgnoredWith200 { data: Arc<Vec<u8>> },
    /// Server changes ETag and payload after `switch_after_gets` GET requests.
    ChangingEtag {
        v1: Arc<Vec<u8>>,
        v2: Arc<Vec<u8>>,
        switch_after_gets: usize,
        get_count: Arc<AtomicUsize>,
    },
    /// Redirects to `target` URL. Optionally records if `Authorization` header was received.
    Redirect {
        target: String,
        saw_auth: Arc<AtomicUsize>,
    },
    /// Target endpoint recording whether `Authorization` header was sent.
    CheckAuth {
        data: Arc<Vec<u8>>,
        saw_auth: Arc<AtomicUsize>,
    },
    /// Chunked transfer encoding with unknown Content-Length.
    ChunkedUnknownLength { data: Arc<Vec<u8>> },
    /// Returns `status` for the first `fail_count` GETs, then 200/206.
    TransientStatusThenOk {
        status: u16,
        retry_after: Option<u64>,
        fail_count: usize,
        attempts: Arc<AtomicUsize>,
        data: Arc<Vec<u8>>,
    },
    /// Drops the TCP connection halfway through the first GET, then succeeds on subsequent GETs.
    DropConnectionOnce {
        attempts: Arc<AtomicUsize>,
        data: Arc<Vec<u8>>,
    },
    /// Slow stream sending small chunks with delay (for pause/cancel testing).
    SlowStream {
        data: Arc<Vec<u8>>,
        delay_per_chunk: Duration,
        chunk_size: usize,
    },
}

impl TestServer {
    async fn start(routes: HashMap<String, RouteBehavior>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (tx, mut rx) = tokio::sync::oneshot::channel();
        let routes = Arc::new(routes);

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut rx => break,
                    accept_res = listener.accept() => {
                        let Ok((mut socket, _)) = accept_res else { break; };
                        let routes_c = routes.clone();
                        tokio::spawn(async move {
                            let _ = handle_connection(&mut socket, &routes_c).await;
                        });
                    }
                }
            }
        });

        Self {
            addr,
            _shutdown: tx,
        }
    }

    fn url(&self, path: &str) -> Url {
        Url::parse(&format!("http://{}{}", self.addr, path)).unwrap()
    }
}

async fn handle_connection(
    socket: &mut tokio::net::TcpStream,
    routes: &HashMap<String, RouteBehavior>,
) -> std::io::Result<()> {
    let mut buf = vec![0u8; 8192];
    let n = socket.read(&mut buf).await?;
    if n == 0 {
        return Ok(());
    }
    let req_str = String::from_utf8_lossy(&buf[..n]);
    let mut lines = req_str.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let path = parts.next().unwrap_or("/");

    let mut range_header: Option<(u64, Option<u64>)> = None;
    let mut has_auth = false;
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("range") {
                if let Some(spec) = v.trim().strip_prefix("bytes=")
                    && let Some((s, e)) = spec.split_once('-')
                    && let Ok(start) = s.trim().parse::<u64>()
                {
                    let end = e.trim().parse::<u64>().ok();
                    range_header = Some((start, end));
                }
            } else if k.eq_ignore_ascii_case("authorization") {
                has_auth = true;
            }
        }
    }

    let Some(behavior) = routes.get(path) else {
        let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        socket.write_all(resp.as_bytes()).await?;
        return Ok(());
    };

    match behavior {
        RouteBehavior::ValidRange {
            data,
            etag,
            content_disposition,
        } => {
            let total = data.len() as u64;
            let cd = content_disposition
                .as_ref()
                .map(|c| format!("Content-Disposition: {c}\r\n"))
                .unwrap_or_default();
            if method == "HEAD" {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nETag: {etag}\r\n{cd}Connection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
            } else if let Some((start, end_opt)) = range_header {
                let end = end_opt.unwrap_or(total - 1).min(total - 1);
                let slice = &data[start as usize..=end as usize];
                let hdr = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {start}-{end}/{total}\r\nETag: {etag}\r\n{cd}Connection: close\r\n\r\n",
                    slice.len()
                );
                socket.write_all(hdr.as_bytes()).await?;
                socket.write_all(slice).await?;
            } else {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nETag: {etag}\r\n{cd}Connection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
                socket.write_all(data).await?;
            }
        }
        RouteBehavior::NoRange { data } => {
            let total = data.len();
            let hdr = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: none\r\nConnection: close\r\n\r\n"
            );
            socket.write_all(hdr.as_bytes()).await?;
            if method != "HEAD" {
                socket.write_all(data).await?;
            }
        }
        RouteBehavior::MalformedContentRange { data } => {
            let total = data.len() as u64;
            if method == "HEAD" {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
            } else if range_header.is_some() {
                // Send bogus Content-Range
                let hdr = "HTTP/1.1 206 Partial Content\r\nContent-Length: 1\r\nContent-Range: bytes invalid-range\r\nConnection: close\r\n\r\nX";
                socket.write_all(hdr.as_bytes()).await?;
            } else {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
                socket.write_all(data).await?;
            }
        }
        RouteBehavior::IncorrectRangeLength { data } => {
            let total = data.len() as u64;
            if method == "HEAD" {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
            } else if let Some((start, end_opt)) = range_header {
                let end = end_opt.unwrap_or(total - 1).min(total - 1);
                if start == 0 && end == 0 {
                    // Let 0-0 probe succeed so RangeDownloader attempts chunks, then corrupt chunk response
                    let hdr = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: 1\r\nContent-Range: bytes 0-0/{total}\r\nConnection: close\r\n\r\n"
                    );
                    socket.write_all(hdr.as_bytes()).await?;
                    socket.write_all(&data[0..1]).await?;
                } else {
                    // Claim range start-end in Content-Range, but send 20 extra bytes
                    let slice = &data[start as usize..=end as usize];
                    let extra_len = slice.len() + 20;
                    let hdr = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: {extra_len}\r\nContent-Range: bytes {start}-{end}/{total}\r\nConnection: close\r\n\r\n"
                    );
                    socket.write_all(hdr.as_bytes()).await?;
                    socket.write_all(slice).await?;
                    socket.write_all(&[0u8; 20]).await?;
                }
            } else {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
                socket.write_all(data).await?;
            }
        }
        RouteBehavior::RangeIgnoredWith200 { data } => {
            let total = data.len() as u64;
            if method == "HEAD" {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
            } else if let Some((0, Some(0))) = range_header {
                // Probe passes 0-0, then subsequent chunk ranges get ignored with 200 OK
                let hdr = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Length: 1\r\nContent-Range: bytes 0-0/{total}\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
                socket.write_all(&data[0..1]).await?;
            } else {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
                socket.write_all(data).await?;
            }
        }
        RouteBehavior::ChangingEtag {
            v1,
            v2,
            switch_after_gets,
            get_count,
        } => {
            if method == "HEAD" {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n",
                    v1.len()
                );
                socket.write_all(hdr.as_bytes()).await?;
            } else {
                let n = get_count.fetch_add(1, Ordering::SeqCst);
                let (data, etag) = if n < *switch_after_gets {
                    (v1, "\"v1\"")
                } else {
                    (v2, "\"v2\"")
                };
                let total = data.len() as u64;
                if let Some((start, end_opt)) = range_header {
                    let end = end_opt.unwrap_or(total - 1).min(total - 1);
                    let slice = &data[start as usize..=end as usize];
                    let hdr = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {start}-{end}/{total}\r\nETag: {etag}\r\nConnection: close\r\n\r\n",
                        slice.len()
                    );
                    socket.write_all(hdr.as_bytes()).await?;
                    socket.write_all(slice).await?;
                } else {
                    let hdr = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nETag: {etag}\r\nConnection: close\r\n\r\n"
                    );
                    socket.write_all(hdr.as_bytes()).await?;
                    socket.write_all(data).await?;
                }
            }
        }
        RouteBehavior::Redirect { target, saw_auth } => {
            if has_auth {
                saw_auth.fetch_add(1, Ordering::SeqCst);
            }
            let hdr = format!(
                "HTTP/1.1 302 Found\r\nLocation: {target}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            socket.write_all(hdr.as_bytes()).await?;
        }
        RouteBehavior::CheckAuth { data, saw_auth } => {
            if has_auth {
                saw_auth.fetch_add(1, Ordering::SeqCst);
            }
            let hdr = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nAccept-Ranges: none\r\nConnection: close\r\n\r\n",
                data.len()
            );
            socket.write_all(hdr.as_bytes()).await?;
            if method != "HEAD" {
                socket.write_all(data).await?;
            }
        }
        RouteBehavior::ChunkedUnknownLength { data } => {
            if method == "HEAD" {
                let hdr = "HTTP/1.1 200 OK\r\nAccept-Ranges: none\r\nConnection: close\r\n\r\n";
                socket.write_all(hdr.as_bytes()).await?;
            } else {
                let hdr =
                    "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n";
                socket.write_all(hdr.as_bytes()).await?;
                for piece in data.chunks(1024) {
                    let chunk_hdr = format!("{:x}\r\n", piece.len());
                    socket.write_all(chunk_hdr.as_bytes()).await?;
                    socket.write_all(piece).await?;
                    socket.write_all(b"\r\n").await?;
                }
                socket.write_all(b"0\r\n\r\n").await?;
            }
        }
        RouteBehavior::TransientStatusThenOk {
            status,
            retry_after,
            fail_count,
            attempts,
            data,
        } => {
            if method == "HEAD" {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nAccept-Ranges: none\r\nConnection: close\r\n\r\n",
                    data.len()
                );
                socket.write_all(hdr.as_bytes()).await?;
            } else {
                let n = attempts.fetch_add(1, Ordering::SeqCst);
                if n < *fail_count {
                    let ra = retry_after
                        .map(|s| format!("Retry-After: {s}\r\n"))
                        .unwrap_or_default();
                    let hdr = format!(
                        "HTTP/1.1 {status} Transient\r\n{ra}Content-Length: 0\r\nConnection: close\r\n\r\n"
                    );
                    socket.write_all(hdr.as_bytes()).await?;
                } else {
                    let hdr = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        data.len()
                    );
                    socket.write_all(hdr.as_bytes()).await?;
                    socket.write_all(data).await?;
                }
            }
        }
        RouteBehavior::DropConnectionOnce { attempts, data } => {
            if method == "HEAD" {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nAccept-Ranges: none\r\nConnection: close\r\n\r\n",
                    data.len()
                );
                socket.write_all(hdr.as_bytes()).await?;
            } else {
                let n = attempts.fetch_add(1, Ordering::SeqCst);
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    data.len()
                );
                socket.write_all(hdr.as_bytes()).await?;
                if n == 0 {
                    // Send only half and abruptly close socket
                    socket.write_all(&data[..data.len() / 2]).await?;
                    let _ = socket.shutdown().await;
                } else {
                    socket.write_all(data).await?;
                }
            }
        }
        RouteBehavior::SlowStream {
            data,
            delay_per_chunk,
            chunk_size,
        } => {
            let total = data.len() as u64;
            if method == "HEAD" {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nETag: \"slow\"\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
            } else if let Some((start, end_opt)) = range_header {
                let end = end_opt.unwrap_or(total - 1).min(total - 1);
                let slice = &data[start as usize..=end as usize];
                let hdr = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {start}-{end}/{total}\r\nETag: \"slow\"\r\nConnection: close\r\n\r\n",
                    slice.len()
                );
                socket.write_all(hdr.as_bytes()).await?;
                for part in slice.chunks(*chunk_size) {
                    if socket.write_all(part).await.is_err() {
                        break;
                    }
                    tokio::time::sleep(*delay_per_chunk).await;
                }
            } else {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n"
                );
                socket.write_all(hdr.as_bytes()).await?;
                for part in data.chunks(*chunk_size) {
                    if socket.write_all(part).await.is_err() {
                        break;
                    }
                    tokio::time::sleep(*delay_per_chunk).await;
                }
            }
        }
    }

    Ok(())
}

#[tokio::test]
async fn test_valid_ranged_download_and_sha256() {
    let payload = Arc::new(make_payload(64 * 1024 + 137, 7));
    let expected_hash = sha256_hex(&payload);

    let mut routes = HashMap::new();
    routes.insert(
        "/file.bin".to_string(),
        RouteBehavior::ValidRange {
            data: payload.clone(),
            etag: "\"abc123\"".to_string(),
            content_disposition: Some("attachment; filename=\"custom_name.bin\"".to_string()),
        },
    );
    let srv = TestServer::start(routes).await;

    let client = HttpClient::for_download().unwrap();
    let probe = ProbeService::new(client.clone())
        .probe(&srv.url("/file.bin"))
        .await
        .unwrap();

    assert!(probe.supports_ranges);
    assert_eq!(probe.content_length, Some(payload.len() as u64));
    assert_eq!(probe.suggested_filename.as_deref(), Some("custom_name.bin"));

    let dir = tempfile::tempdir().unwrap();
    let dest = resolve_destination(
        dir.path(),
        probe.suggested_filename.as_deref().unwrap(),
        CollisionPolicy::Rename,
    )
    .unwrap();
    let temp = dir.path().join("file.rdxpart");

    let (tx, _rx) = mpsc::channel(32);
    let (_handle, task) = RangeDownloader::new(client).start(
        RangeDownloadParams {
            download_id: Uuid::new_v4(),
            url: probe.final_url,
            destination: dest.clone(),
            temp_path: temp,
            total_bytes: probe.content_length.unwrap(),
            connection_count: 4,
            expected_etag: probe.etag,
            expected_last_modified: probe.last_modified,
            expected_sha256: Some(expected_hash.clone()),
            allow_overwrite: false,
            existing_chunks: vec![],
            retry_policy: RetryPolicy::default(),
            global_limiter: None,
            per_download_limiter: None,
        },
        tx,
        None,
    );

    let outcome = task.await.unwrap().unwrap();
    match outcome {
        RangeOutcome::Completed(res) => {
            assert_eq!(res.total_bytes, payload.len() as u64);
            assert_eq!(res.sha256, expected_hash);
            assert_eq!(tokio::fs::read(&dest).await.unwrap(), *payload);
        }
        other => panic!("Expected Completed, got {other:?}"),
    }
}

#[tokio::test]
async fn test_no_range_single_stream_and_chunked_unknown_length() {
    let payload1 = Arc::new(make_payload(20_000, 11));
    let payload2 = Arc::new(make_payload(15_321, 99));

    let mut routes = HashMap::new();
    routes.insert(
        "/no-range".to_string(),
        RouteBehavior::NoRange {
            data: payload1.clone(),
        },
    );
    routes.insert(
        "/chunked".to_string(),
        RouteBehavior::ChunkedUnknownLength {
            data: payload2.clone(),
        },
    );
    let srv = TestServer::start(routes).await;
    let client = HttpClient::for_download().unwrap();
    let dir = tempfile::tempdir().unwrap();

    // 1. No range support
    let probe1 = ProbeService::new(client.clone())
        .probe(&srv.url("/no-range"))
        .await
        .unwrap();
    assert!(!probe1.supports_ranges);
    let dest1 = dir.path().join("no-range.bin");
    let (tx, _rx) = mpsc::channel(32);
    let (_h, t1) = SingleStreamDownloader::new(client.clone()).start(
        SingleStreamParams {
            download_id: Uuid::new_v4(),
            url: probe1.final_url,
            destination: dest1.clone(),
            temp_path: dir.path().join("nr.part"),
            total_bytes: probe1.content_length,
            expected_etag: None,
            expected_last_modified: None,
            expected_sha256: Some(sha256_hex(&payload1)),
            allow_overwrite: false,
            resume_from: 0,
            retry_policy: RetryPolicy::default(),
            global_limiter: None,
            per_download_limiter: None,
        },
        tx,
        None,
    );
    match t1.await.unwrap().unwrap() {
        DownloadOutcome::Completed(r) => assert_eq!(r.sha256, sha256_hex(&payload1)),
        other => panic!("Expected Completed, got {other:?}"),
    }

    // 2. Chunked unknown Content-Length
    let probe2 = ProbeService::new(client.clone())
        .probe(&srv.url("/chunked"))
        .await
        .unwrap();
    assert!(!probe2.supports_ranges);
    assert_eq!(probe2.content_length, None);
    let dest2 = dir.path().join("chunked.bin");
    let (tx2, _rx2) = mpsc::channel(32);
    let (_h2, t2) = SingleStreamDownloader::new(client).start(
        SingleStreamParams {
            download_id: Uuid::new_v4(),
            url: probe2.final_url,
            destination: dest2.clone(),
            temp_path: dir.path().join("ck.part"),
            total_bytes: None,
            expected_etag: None,
            expected_last_modified: None,
            expected_sha256: Some(sha256_hex(&payload2)),
            allow_overwrite: false,
            resume_from: 0,
            retry_policy: RetryPolicy::default(),
            global_limiter: None,
            per_download_limiter: None,
        },
        tx2,
        None,
    );
    match t2.await.unwrap().unwrap() {
        DownloadOutcome::Completed(r) => {
            assert_eq!(r.total_bytes, payload2.len() as u64);
            assert_eq!(r.sha256, sha256_hex(&payload2));
        }
        other => panic!("Expected Completed, got {other:?}"),
    }
}

#[tokio::test]
async fn test_adversarial_range_responses_trigger_safe_fallback() {
    let payload = Arc::new(make_payload(16_384, 3));
    let mut routes = HashMap::new();
    routes.insert(
        "/malformed-cr".to_string(),
        RouteBehavior::MalformedContentRange {
            data: payload.clone(),
        },
    );
    routes.insert(
        "/wrong-len".to_string(),
        RouteBehavior::IncorrectRangeLength {
            data: payload.clone(),
        },
    );
    routes.insert(
        "/ignored-200".to_string(),
        RouteBehavior::RangeIgnoredWith200 {
            data: payload.clone(),
        },
    );
    let srv = TestServer::start(routes).await;
    let client = HttpClient::for_download().unwrap();

    // Malformed Content-Range during probe -> probe reports supports_ranges = false
    let p_mal = ProbeService::new(client.clone())
        .probe(&srv.url("/malformed-cr"))
        .await
        .unwrap();
    assert!(!p_mal.supports_ranges);

    // Wrong range length and 200-ignored -> RangeDownloader rejects and requests FallbackToSingleStream
    for path in ["/wrong-len", "/ignored-200"] {
        let dir = tempfile::tempdir().unwrap();
        let (tx, _rx) = mpsc::channel(16);
        let (_h, t) = RangeDownloader::new(client.clone()).start(
            RangeDownloadParams {
                download_id: Uuid::new_v4(),
                url: srv.url(path),
                destination: dir.path().join("out.bin"),
                temp_path: dir.path().join("out.part"),
                total_bytes: payload.len() as u64,
                connection_count: 4,
                expected_etag: None,
                expected_last_modified: None,
                expected_sha256: None,
                allow_overwrite: false,
                existing_chunks: vec![],
                retry_policy: RetryPolicy::new(
                    0,
                    Duration::from_millis(10),
                    Duration::from_millis(10),
                ),
                global_limiter: None,
                per_download_limiter: None,
            },
            tx,
            None,
        );
        match t.await.unwrap().unwrap() {
            RangeOutcome::FallbackToSingleStream { .. } => {}
            other => panic!("Expected FallbackToSingleStream for {path}, got {other:?}"),
        }
    }
}

#[tokio::test]
async fn test_changing_etag_detected_and_not_merged() {
    let v1 = Arc::new(make_payload(16_384, 1));
    let v2 = Arc::new(make_payload(16_384, 200));

    let mut routes = HashMap::new();
    routes.insert(
        "/changing".to_string(),
        RouteBehavior::ChangingEtag {
            v1: v1.clone(),
            v2: v2.clone(),
            switch_after_gets: 2, // probe + chunk 0 get v1, next chunks get v2
            get_count: Arc::new(AtomicUsize::new(0)),
        },
    );
    let srv = TestServer::start(routes).await;
    let client = HttpClient::for_download().unwrap();

    let probe = ProbeService::new(client.clone())
        .probe(&srv.url("/changing"))
        .await
        .unwrap();
    assert_eq!(probe.etag.as_deref(), Some("\"v1\""));

    let dir = tempfile::tempdir().unwrap();
    let (tx, _rx) = mpsc::channel(16);
    let (_h, t) = RangeDownloader::new(client).start(
        RangeDownloadParams {
            download_id: Uuid::new_v4(),
            url: probe.final_url,
            destination: dir.path().join("out.bin"),
            temp_path: dir.path().join("out.part"),
            total_bytes: v1.len() as u64,
            connection_count: 4,
            expected_etag: probe.etag,
            expected_last_modified: None,
            expected_sha256: None,
            allow_overwrite: false,
            existing_chunks: vec![],
            retry_policy: RetryPolicy::default(),
            global_limiter: None,
            per_download_limiter: None,
        },
        tx,
        None,
    );

    match t.await.unwrap().unwrap() {
        RangeOutcome::RepresentationChanged => {}
        other => panic!("Expected RepresentationChanged, got {other:?}"),
    }
}

#[tokio::test]
async fn test_retries_503_429_interrupted_and_cross_origin_auth_redaction() {
    let payload = Arc::new(make_payload(10_240, 42));
    let expected = sha256_hex(&payload);
    let target_auth_count = Arc::new(AtomicUsize::new(0));
    let origin_auth_count = Arc::new(AtomicUsize::new(0));

    let mut target_routes = HashMap::new();
    target_routes.insert(
        "/final".to_string(),
        RouteBehavior::CheckAuth {
            data: payload.clone(),
            saw_auth: target_auth_count.clone(),
        },
    );
    let target_srv = TestServer::start(target_routes).await;

    let mut routes = HashMap::new();
    routes.insert(
        "/503".to_string(),
        RouteBehavior::TransientStatusThenOk {
            status: 503,
            retry_after: None,
            fail_count: 2,
            attempts: Arc::new(AtomicUsize::new(0)),
            data: payload.clone(),
        },
    );
    routes.insert(
        "/429".to_string(),
        RouteBehavior::TransientStatusThenOk {
            status: 429,
            retry_after: Some(1),
            fail_count: 1,
            attempts: Arc::new(AtomicUsize::new(0)),
            data: payload.clone(),
        },
    );
    routes.insert(
        "/drop".to_string(),
        RouteBehavior::DropConnectionOnce {
            attempts: Arc::new(AtomicUsize::new(0)),
            data: payload.clone(),
        },
    );
    routes.insert(
        "/redir".to_string(),
        RouteBehavior::Redirect {
            target: target_srv.url("/final").to_string(),
            saw_auth: origin_auth_count.clone(),
        },
    );
    let srv = TestServer::start(routes).await;
    let client = HttpClient::for_download().unwrap();

    // Test 503, 429, and TCP drop recovery
    for path in ["/503", "/429", "/drop"] {
        let dir = tempfile::tempdir().unwrap();
        let (tx, _rx) = mpsc::channel(16);
        let (_h, t) = SingleStreamDownloader::new(client.clone()).start(
            SingleStreamParams {
                download_id: Uuid::new_v4(),
                url: srv.url(path),
                destination: dir.path().join("ok.bin"),
                temp_path: dir.path().join("ok.part"),
                total_bytes: Some(payload.len() as u64),
                expected_etag: None,
                expected_last_modified: None,
                expected_sha256: Some(expected.clone()),
                allow_overwrite: false,
                resume_from: 0,
                retry_policy: RetryPolicy::new(
                    3,
                    Duration::from_millis(50),
                    Duration::from_secs(2),
                ),
                global_limiter: None,
                per_download_limiter: None,
            },
            tx,
            None,
        );
        match t.await.unwrap().unwrap() {
            DownloadOutcome::Completed(res) => assert_eq!(res.sha256, expected),
            other => panic!("Expected Completed for {path}, got {other:?}"),
        }
    }

    // Test cross-origin redirect does NOT forward Authorization header to different port/origin
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        reqwest::header::AUTHORIZATION,
        "Bearer secret-token".parse().unwrap(),
    );
    let resp = client
        .get_with_safe_headers(&srv.url("/redir"), &headers)
        .await
        .unwrap();
    assert_eq!(resp.status().as_u16(), 200);
    assert_eq!(origin_auth_count.load(Ordering::SeqCst), 1);
    assert_eq!(
        target_auth_count.load(Ordering::SeqCst),
        0,
        "Authorization header must NOT be forwarded across origins!"
    );
}

#[tokio::test]
async fn test_ranged_pause_resume_no_double_counting() {
    let payload = Arc::new(make_payload(65_536, 77));
    let expected = sha256_hex(&payload);

    let mut routes = HashMap::new();
    routes.insert(
        "/slow".to_string(),
        RouteBehavior::SlowStream {
            data: payload.clone(),
            delay_per_chunk: Duration::from_millis(15),
            chunk_size: 1024,
        },
    );
    let srv = TestServer::start(routes).await;
    let client = HttpClient::for_download().unwrap();
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("slow.bin");
    let temp = dir.path().join("slow.rdxpart");
    let dl_id = Uuid::new_v4();

    let (tx, _rx) = mpsc::channel(64);
    let (handle, task) = RangeDownloader::new(client.clone()).start(
        RangeDownloadParams {
            download_id: dl_id,
            url: srv.url("/slow"),
            destination: dest.clone(),
            temp_path: temp.clone(),
            total_bytes: payload.len() as u64,
            connection_count: 4,
            expected_etag: Some("\"slow\"".to_string()),
            expected_last_modified: None,
            expected_sha256: Some(expected.clone()),
            allow_overwrite: false,
            existing_chunks: vec![],
            retry_policy: RetryPolicy::default(),
            global_limiter: None,
            per_download_limiter: None,
        },
        tx,
        None,
    );

    // Let some bytes arrive, then pause cleanly
    tokio::time::sleep(Duration::from_millis(80)).await;
    handle.pause();

    let (committed, saved_chunks) = match task.await.unwrap().unwrap() {
        RangeOutcome::Paused {
            committed_bytes,
            chunks,
        } => {
            assert!(committed_bytes > 0);
            assert!(committed_bytes < payload.len() as u64);
            (committed_bytes, chunks)
        }
        other => panic!("Expected Paused, got {other:?}"),
    };

    // Verify sum of chunk committed_bytes equals committed_bytes (no double counting)
    let sum: u64 = saved_chunks.iter().map(|c| c.committed_bytes).sum();
    assert_eq!(sum, committed);

    // Resume from persisted chunks and complete with exact SHA-256
    let (tx2, _rx2) = mpsc::channel(64);
    let (_handle2, task2) = RangeDownloader::new(client).start(
        RangeDownloadParams {
            download_id: dl_id,
            url: srv.url("/slow"),
            destination: dest.clone(),
            temp_path: temp,
            total_bytes: payload.len() as u64,
            connection_count: 4,
            expected_etag: Some("\"slow\"".to_string()),
            expected_last_modified: None,
            expected_sha256: Some(expected.clone()),
            allow_overwrite: false,
            existing_chunks: saved_chunks,
            retry_policy: RetryPolicy::default(),
            global_limiter: Some(BandwidthLimiter::new(None)),
            per_download_limiter: None,
        },
        tx2,
        None,
    );

    match task2.await.unwrap().unwrap() {
        RangeOutcome::Completed(res) => {
            assert_eq!(res.total_bytes, payload.len() as u64);
            assert_eq!(res.sha256, expected);
        }
        other => panic!("Expected Completed on resume, got {other:?}"),
    }
}
