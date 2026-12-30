pub mod models;
pub mod probe;
pub mod service;
pub mod watcher;

pub use models::{
    AvailabilityRefreshSummary, DuplicateGroup, DuplicateGroupAsset, DuplicateMatchKind,
    FileAvailabilityInfo, ScanErrorEntry, ScanJobSnapshot, ScanJobStatus, ScanMode, WatcherStatus,
};
pub use probe::{
    compute_file_sha256, is_candidate_audio_file, probe_audio_file, wait_for_stable_file,
    ProbedAudioFile,
};
pub use service::{LibraryScannerService, StabilityConfig, MAX_CONCURRENT_SCANS};
pub use watcher::LibraryWatcherService;
