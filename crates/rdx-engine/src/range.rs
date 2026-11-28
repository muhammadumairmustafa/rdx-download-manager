use chrono::Utc;
use rdx_core::types::ChunkInfo;
use rdx_core::types::ChunkStatus;

/// Partition `total_bytes` into `count` disjoint, complete chunks.
///
/// Uses the formula from DOWNLOAD_ENGINE.md:
///   start_i = floor(i * N / k)
///   end_i   = floor((i + 1) * N / k) - 1
///
/// Guarantees:
/// - No gaps between chunks
/// - No overlapping byte ranges
/// - Total coverage equals exactly `total_bytes`
/// - Each chunk has at least 1 byte
pub fn partition_chunks(total_bytes: u64, count: u32) -> Vec<ChunkInfo> {
    let count = count.max(1);
    // Don't create more chunks than bytes
    let actual_count = (count as u64).min(total_bytes) as u32;

    let mut chunks = Vec::with_capacity(actual_count as usize);

    for i in 0..actual_count {
        let start = (i as u64 * total_bytes) / actual_count as u64;
        let end = ((i as u64 + 1) * total_bytes) / actual_count as u64 - 1;

        chunks.push(ChunkInfo {
            chunk_index: i,
            range_start: start,
            range_end: end,
            committed_bytes: 0,
            status: ChunkStatus::Pending,
            retry_count: 0,
            updated_at: Utc::now(),
        });
    }

    chunks
}

/// Validate that chunks are disjoint, contiguous, and cover exactly the total range.
pub fn validate_chunks(chunks: &[ChunkInfo], total_bytes: u64) -> Result<(), String> {
    if chunks.is_empty() {
        return Err("No chunks".to_string());
    }

    // First chunk should start at 0
    if chunks[0].range_start != 0 {
        return Err(format!(
            "First chunk starts at {} instead of 0",
            chunks[0].range_start
        ));
    }

    // Last chunk should end at total_bytes - 1
    let last = chunks.last().unwrap();
    if last.range_end != total_bytes - 1 {
        return Err(format!(
            "Last chunk ends at {} instead of {}",
            last.range_end,
            total_bytes - 1
        ));
    }

    // Check contiguity and no overlap
    for window in chunks.windows(2) {
        let prev = &window[0];
        let curr = &window[1];
        if curr.range_start != prev.range_end + 1 {
            return Err(format!(
                "Gap or overlap between chunk {} (end={}) and chunk {} (start={})",
                prev.chunk_index, prev.range_end, curr.chunk_index, curr.range_start
            ));
        }
    }

    // Verify total coverage
    let total: u64 = chunks.iter().map(|c| c.expected_bytes()).sum();
    if total != total_bytes {
        return Err(format!(
            "Chunks cover {} bytes but expected {}",
            total, total_bytes
        ));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_partition_basic() {
        let chunks = partition_chunks(1000, 4);
        assert_eq!(chunks.len(), 4);
        assert!(validate_chunks(&chunks, 1000).is_ok());

        // Verify exact ranges
        assert_eq!(chunks[0].range_start, 0);
        assert_eq!(chunks[0].range_end, 249);
        assert_eq!(chunks[1].range_start, 250);
        assert_eq!(chunks[1].range_end, 499);
        assert_eq!(chunks[2].range_start, 500);
        assert_eq!(chunks[2].range_end, 749);
        assert_eq!(chunks[3].range_start, 750);
        assert_eq!(chunks[3].range_end, 999);
    }

    #[test]
    fn test_partition_uneven() {
        let chunks = partition_chunks(1001, 4);
        assert_eq!(chunks.len(), 4);
        assert!(validate_chunks(&chunks, 1001).is_ok());
        let total: u64 = chunks.iter().map(|c| c.expected_bytes()).sum();
        assert_eq!(total, 1001);
    }

    #[test]
    fn test_partition_single() {
        let chunks = partition_chunks(500, 1);
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].range_start, 0);
        assert_eq!(chunks[0].range_end, 499);
        assert!(validate_chunks(&chunks, 500).is_ok());
    }

    #[test]
    fn test_partition_more_chunks_than_bytes() {
        let chunks = partition_chunks(3, 10);
        assert_eq!(chunks.len(), 3); // Clamped to byte count
        assert!(validate_chunks(&chunks, 3).is_ok());
    }

    #[test]
    fn test_partition_one_byte() {
        let chunks = partition_chunks(1, 4);
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].range_start, 0);
        assert_eq!(chunks[0].range_end, 0);
        assert!(validate_chunks(&chunks, 1).is_ok());
    }

    #[test]
    fn test_partition_large() {
        let size = 10_000_000_000u64; // 10 GB
        let chunks = partition_chunks(size, 16);
        assert_eq!(chunks.len(), 16);
        assert!(validate_chunks(&chunks, size).is_ok());
    }

    #[test]
    fn test_validate_bad_chunks() {
        let mut chunks = partition_chunks(1000, 4);
        chunks[1].range_start = 300; // Create gap
        assert!(validate_chunks(&chunks, 1000).is_err());
    }
}
