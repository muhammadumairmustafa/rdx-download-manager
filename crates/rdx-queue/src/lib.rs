// RDX Queue — Concurrency, scheduling, and bandwidth management
//
// Orchestrates download lifecycle, enforces limits, and coordinates with storage.

pub mod manager;

pub use manager::QueueManager;
