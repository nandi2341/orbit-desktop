use std::collections::HashMap;
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sysinfo::{
    CpuRefreshKind, DiskKind, DiskRefreshKind, Disks, Gpus, MemoryRefreshKind,
    ProcessRefreshKind, ProcessStatus, ProcessesToUpdate, RefreshKind, System,
    MINIMUM_CPU_UPDATE_INTERVAL,
};

use crate::validation::now_utc_iso;

pub const MAX_RUNNING_APPLICATIONS: usize = 50;
const DISK_REFRESH_MIN_INTERVAL: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum HealthStatus {
    Normal,
    Elevated,
    High,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CpuSnapshot {
    pub usage_percent: f32,
    pub model: String,
    pub manufacturer: String,
    pub cores: Option<usize>,
    pub threads: usize,
    pub frequency_ghz: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemorySnapshot {
    pub used_bytes: u64,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub usage_percent: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GpuSnapshot {
    pub available: bool,
    pub usage_percent: Option<f32>,
    pub model: Option<String>,
    pub manufacturer: Option<String>,
    pub dedicated_bytes: Option<u64>,
    pub used_dedicated_bytes: Option<u64>,
    pub shared_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StorageVolume {
    pub name: String,
    pub mount_point: String,
    pub file_system: String,
    pub used_bytes: u64,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub usage_percent: f32,
    pub disk_kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StorageSnapshot {
    pub used_bytes: u64,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub usage_percent: f32,
    pub volumes: Vec<StorageVolume>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SystemHealth {
    pub cpu: HealthStatus,
    pub memory: HealthStatus,
    pub gpu: Option<HealthStatus>,
    pub storage: HealthStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub cpu: CpuSnapshot,
    pub memory: MemorySnapshot,
    pub gpu: GpuSnapshot,
    pub storage: StorageSnapshot,
    pub health: SystemHealth,
    pub uptime_secs: u64,
    pub sampled_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProcessorHardwareInfo {
    pub model: String,
    pub manufacturer: String,
    pub cores: Option<usize>,
    pub threads: usize,
    pub base_frequency_ghz: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryHardwareInfo {
    pub installed_ram_bytes: u64,
    pub memory_type: Option<String>,
    pub speed_mts: Option<u64>,
    pub slots_used: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GraphicsHardwareInfo {
    pub available: bool,
    pub model: Option<String>,
    pub manufacturer: Option<String>,
    pub dedicated_memory_bytes: Option<u64>,
    pub shared_memory_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OsHardwareInfo {
    pub edition: String,
    pub version: Option<String>,
    pub architecture: String,
    pub os_build: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HardwareInfo {
    pub processor: ProcessorHardwareInfo,
    pub memory: MemoryHardwareInfo,
    pub graphics: GraphicsHardwareInfo,
    pub operating_system: OsHardwareInfo,
    pub sampled_at: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum AppStatus {
    Running,
    Suspended,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunningApplication {
    pub app_name: String,
    pub process_name: String,
    pub process_count: usize,
    pub cpu_percent: f32,
    pub memory_bytes: u64,
    pub status: AppStatus,
}

#[derive(Debug, Clone)]
pub struct RawProcessSample {
    pub process_name: String,
    pub cpu_percent: f32,
    pub memory_bytes: u64,
    pub suspended: bool,
}

/// Computes a safe rounded percentage in `[0.0, 100.0]` with zero-division guard.
pub fn compute_usage_percent(used: u64, total: u64) -> f32 {
    if total == 0 {
        return 0.0;
    }
    let ratio = (used as f64 / total as f64) * 100.0;
    let clamped = ratio.clamp(0.0, 100.0);
    ((clamped * 10.0).round() / 10.0) as f32
}

/// Rounds a percentage to 1 decimal place clamped within `[0.0, 100.0]`.
pub fn clamp_percent(value: f32) -> f32 {
    if !value.is_finite() {
        return 0.0;
    }
    let clamped = value.clamp(0.0, 100.0);
    (clamped * 10.0).round() / 10.0
}

pub fn classify_health(usage_percent: f32) -> HealthStatus {
    if usage_percent >= 85.0 {
        HealthStatus::High
    } else if usage_percent >= 65.0 {
        HealthStatus::Elevated
    } else {
        HealthStatus::Normal
    }
}

pub fn classify_storage_health(usage_percent: f32) -> HealthStatus {
    if usage_percent >= 90.0 {
        HealthStatus::High
    } else if usage_percent >= 75.0 {
        HealthStatus::Elevated
    } else {
        HealthStatus::Normal
    }
}

pub fn build_system_health(
    cpu_percent: f32,
    memory_percent: f32,
    gpu_percent: Option<f32>,
    storage_percent: f32,
) -> SystemHealth {
    SystemHealth {
        cpu: classify_health(cpu_percent),
        memory: classify_health(memory_percent),
        gpu: gpu_percent.map(classify_health),
        storage: classify_storage_health(storage_percent),
    }
}

pub fn disk_kind_label(kind: DiskKind) -> String {
    match kind {
        DiskKind::SSD => "SSD".to_string(),
        DiskKind::HDD => "HDD".to_string(),
        DiskKind::Unknown(_) => "Unknown".to_string(),
    }
}

pub fn format_cpu_manufacturer(vendor_id: &str, brand: &str) -> String {
    let lower_vendor = vendor_id.to_ascii_lowercase();
    let lower_brand = brand.to_ascii_lowercase();
    if lower_vendor.contains("intel") || lower_brand.contains("intel") {
        "Intel".to_string()
    } else if lower_vendor.contains("amd") || lower_brand.contains("amd") || lower_brand.contains("ryzen") {
        "AMD".to_string()
    } else if lower_vendor.contains("qualcomm") || lower_brand.contains("snapdragon") {
        "Qualcomm".to_string()
    } else if !vendor_id.trim().is_empty() {
        vendor_id.trim().to_string()
    } else {
        "Unknown".to_string()
    }
}

pub fn format_architecture(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "x86_64" | "amd64" => "64-bit (x64)".to_string(),
        "aarch64" | "arm64" => "64-bit (ARM64)".to_string(),
        "x86" | "i686" => "32-bit (x86)".to_string(),
        other if !other.is_empty() => other.to_string(),
        _ => "Unknown".to_string(),
    }
}

pub fn clean_process_app_name(process_name: &str) -> String {
    let trimmed = process_name.trim();
    let lower = trimmed.to_ascii_lowercase();
    match lower.as_str() {
        "chrome.exe" | "chrome" => return "Google Chrome".to_string(),
        "msedge.exe" | "msedge" => return "Microsoft Edge".to_string(),
        "firefox.exe" | "firefox" => return "Mozilla Firefox".to_string(),
        "brave.exe" | "brave" => return "Brave Browser".to_string(),
        "code.exe" | "code" => return "Visual Studio Code".to_string(),
        "figma.exe" | "figma" => return "Figma".to_string(),
        "spotify.exe" | "spotify" => return "Spotify".to_string(),
        "discord.exe" | "discord" => return "Discord".to_string(),
        "orbit.exe" | "orbit" => return "ORBIT".to_string(),
        "explorer.exe" | "explorer" => return "Windows Explorer".to_string(),
        "systemsettings.exe" => return "Settings".to_string(),
        "taskmgr.exe" => return "Task Manager".to_string(),
        "windowsterminal.exe" => return "Windows Terminal".to_string(),
        "powershell.exe" => return "PowerShell".to_string(),
        "pwsh.exe" => return "PowerShell".to_string(),
        "cmd.exe" => return "Command Prompt".to_string(),
        "svchost.exe" => return "Service Host".to_string(),
        "dwm.exe" => return "Desktop Window Manager".to_string(),
        "mswebview2.exe" | "msedgewebview2.exe" => return "WebView2 Runtime".to_string(),
        _ => {}
    }

    let stripped = trimmed
        .strip_suffix(".exe")
        .or_else(|| trimmed.strip_suffix(".EXE"))
        .unwrap_or(trimmed);

    if stripped.is_empty() {
        return "Unknown process".to_string();
    }

    let mut chars = stripped.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => "Unknown process".to_string(),
    }
}

/// Groups raw OS processes by lowercase executable name, sums CPU/memory,
/// resolves status (Running wins if any instance is running), sorts descending
/// by CPU then memory, and truncates to `max_items`.
pub fn aggregate_processes(
    entries: Vec<RawProcessSample>,
    max_items: usize,
) -> Vec<RunningApplication> {
    struct Acc {
        process_name: String,
        process_count: usize,
        cpu_percent: f32,
        memory_bytes: u64,
        any_running: bool,
    }

    let mut grouped: HashMap<String, Acc> = HashMap::new();
    for entry in entries {
        let name = entry.process_name.trim();
        if name.is_empty() {
            continue;
        }
        let key = name.to_ascii_lowercase();
        let cpu = if entry.cpu_percent.is_finite() {
            entry.cpu_percent.max(0.0)
        } else {
            0.0
        };
        let acc = grouped.entry(key).or_insert_with(|| Acc {
            process_name: name.to_string(),
            process_count: 0,
            cpu_percent: 0.0,
            memory_bytes: 0,
            any_running: false,
        });
        acc.process_count += 1;
        acc.cpu_percent += cpu;
        acc.memory_bytes = acc.memory_bytes.saturating_add(entry.memory_bytes);
        if !entry.suspended {
            acc.any_running = true;
        }
    }

    let mut apps: Vec<RunningApplication> = grouped
        .into_values()
        .map(|acc| RunningApplication {
            app_name: clean_process_app_name(&acc.process_name),
            process_name: acc.process_name,
            process_count: acc.process_count,
            cpu_percent: clamp_percent(acc.cpu_percent),
            memory_bytes: acc.memory_bytes,
            status: if acc.any_running {
                AppStatus::Running
            } else {
                AppStatus::Suspended
            },
        })
        .collect();

    apps.sort_by(|a, b| {
        b.cpu_percent
            .partial_cmp(&a.cpu_percent)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.memory_bytes.cmp(&a.memory_bytes))
            .then_with(|| a.app_name.to_lowercase().cmp(&b.app_name.to_lowercase()))
    });

    apps.truncate(max_items);
    apps
}

fn format_gb_label(bytes: u64) -> String {
    let gb = bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    if gb >= 100.0 {
        format!("{gb:.0} GB")
    } else if gb >= 10.0 {
        format!("{gb:.1} GB")
    } else {
        format!("{gb:.2} GB")
    }
}

/// Formats hardware specifications into a clean plain-text summary for clipboard copy.
pub fn format_hardware_info_text(info: &HardwareInfo) -> String {
    let cores = info
        .processor
        .cores
        .map(|c| c.to_string())
        .unwrap_or_else(|| "Unavailable".to_string());
    let base_freq = info
        .processor
        .base_frequency_ghz
        .map(|g| format!("{g:.2} GHz"))
        .unwrap_or_else(|| "Unavailable".to_string());
    let mem_type = info
        .memory
        .memory_type
        .clone()
        .unwrap_or_else(|| "Unavailable".to_string());
    let mem_speed = info
        .memory
        .speed_mts
        .map(|s| format!("{s} MT/s"))
        .unwrap_or_else(|| "Unavailable".to_string());
    let mem_slots = info
        .memory
        .slots_used
        .clone()
        .unwrap_or_else(|| "Unavailable".to_string());

    let gpu_model = info
        .graphics
        .model
        .clone()
        .unwrap_or_else(|| "Unavailable".to_string());
    let gpu_vendor = info
        .graphics
        .manufacturer
        .clone()
        .unwrap_or_else(|| "Unavailable".to_string());
    let gpu_dedicated = info
        .graphics
        .dedicated_memory_bytes
        .filter(|b| *b > 0)
        .map(format_gb_label)
        .unwrap_or_else(|| "Unavailable".to_string());
    let gpu_shared = info
        .graphics
        .shared_memory_bytes
        .filter(|b| *b > 0)
        .map(format_gb_label)
        .unwrap_or_else(|| "Unavailable".to_string());

    let os_version = info
        .operating_system
        .version
        .clone()
        .unwrap_or_else(|| "Unavailable".to_string());
    let os_build = info
        .operating_system
        .os_build
        .clone()
        .unwrap_or_else(|| "Unavailable".to_string());

    [
        "ORBIT Hardware Information".to_string(),
        String::new(),
        "Processor".to_string(),
        format!("  Model: {}", info.processor.model),
        format!("  Manufacturer: {}", info.processor.manufacturer),
        format!("  Cores: {cores}"),
        format!("  Threads: {}", info.processor.threads),
        format!("  Base frequency: {base_freq}"),
        String::new(),
        "Memory".to_string(),
        format!(
            "  Installed RAM: {}",
            format_gb_label(info.memory.installed_ram_bytes)
        ),
        format!("  Type: {mem_type}"),
        format!("  Speed: {mem_speed}"),
        format!("  Slots used: {mem_slots}"),
        String::new(),
        "Graphics".to_string(),
        format!("  Model: {gpu_model}"),
        format!("  Manufacturer: {gpu_vendor}"),
        format!("  Dedicated memory: {gpu_dedicated}"),
        format!("  Shared memory: {gpu_shared}"),
        String::new(),
        "Operating system".to_string(),
        format!("  Edition: {}", info.operating_system.edition),
        format!("  Version: {os_version}"),
        format!("  Architecture: {}", info.operating_system.architecture),
        format!("  OS build: {os_build}"),
    ]
    .join("\n")
}

fn is_software_gpu_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("microsoft basic render") || lower.contains("swiftshader")
}

struct GpuWorker {
    tx: mpsc::Sender<mpsc::Sender<GpuSnapshot>>,
}

impl GpuWorker {
    /// Owns `sysinfo::Gpus` on a single dedicated parked thread because Windows
    /// `PDH_HQUERY` (`*mut c_void`) is not `Send`. Blocks with 0% idle CPU between requests
    /// and preserves PDH counter state across intervals for accurate GPU utilization.
    fn spawn() -> Self {
        let (tx, rx) = mpsc::channel::<mpsc::Sender<GpuSnapshot>>();
        std::thread::Builder::new()
            .name("orbit-gpu-monitor".to_string())
            .spawn(move || {
                let mut gpus = Gpus::new_with_refreshed_list().ok();
                while let Ok(reply) = rx.recv() {
                    let snapshot = SystemMonitorState::read_gpu_snapshot(gpus.as_mut());
                    let _ = reply.send(snapshot);
                }
            })
            .ok();
        Self { tx }
    }

    fn query(&self) -> GpuSnapshot {
        let (reply_tx, reply_rx) = mpsc::channel();
        if self.tx.send(reply_tx).is_err() {
            return GpuSnapshot {
                available: false,
                usage_percent: None,
                model: None,
                manufacturer: None,
                dedicated_bytes: None,
                used_dedicated_bytes: None,
                shared_bytes: None,
            };
        }
        reply_rx
            .recv_timeout(Duration::from_secs(2))
            .unwrap_or(GpuSnapshot {
                available: false,
                usage_percent: None,
                model: None,
                manufacturer: None,
                dedicated_bytes: None,
                used_dedicated_bytes: None,
                shared_bytes: None,
            })
    }
}

struct MonitorInner {
    sys: System,
    disks: Option<Disks>,
    gpu_worker: Option<GpuWorker>,
    cpu_primed: bool,
    last_cpu_refresh: Option<Instant>,
    last_disk_refresh: Option<Instant>,
    last_proc_refresh: Option<Instant>,
    cached_hardware: Option<HardwareInfo>,
}

/// Persistent `sysinfo` wrapper held in Tauri managed state via `Mutex`.
/// Keeping `System`, `Disks`, and `Gpus` alive ensures accurate CPU delta readings
/// across intervals without always returning 0%.
pub struct SystemMonitorState {
    inner: Mutex<MonitorInner>,
}

impl SystemMonitorState {
    pub fn new() -> Self {
        let refresh = RefreshKind::nothing()
            .with_cpu(CpuRefreshKind::everything())
            .with_memory(MemoryRefreshKind::everything());

        let mut sys = System::new_with_specifics(refresh).unwrap_or_else(|_| {
            let fallback = System::new().expect("sysinfo System fallback init");
            fallback
        });
        sys.refresh_cpu_usage();
        sys.refresh_memory();

        let disks = Disks::new_with_refreshed_list()
            .or_else(|_| Disks::new())
            .ok();

        let now = Instant::now();
        Self {
            inner: Mutex::new(MonitorInner {
                sys,
                disks,
                gpu_worker: None,
                cpu_primed: false,
                last_cpu_refresh: Some(now),
                last_disk_refresh: Some(now),
                last_proc_refresh: None,
                cached_hardware: None,
            }),
        }
    }

    fn read_gpu_snapshot(gpus: Option<&mut Gpus>) -> GpuSnapshot {
        let Some(gpus) = gpus else {
            return GpuSnapshot {
                available: false,
                usage_percent: None,
                model: None,
                manufacturer: None,
                dedicated_bytes: None,
                used_dedicated_bytes: None,
                shared_bytes: None,
            };
        };

        gpus.refresh(true);
        let mut hardware_candidates = Vec::new();
        for gpu in gpus.iter() {
            hardware_candidates.push((
                gpu.model().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
                gpu.vendor().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
                gpu.usage(),
                gpu.total_memory(),
                gpu.used_memory(),
            ));
        }

        let selected = hardware_candidates
            .iter()
            .find(|(model, _, _, _, _)| {
                model
                    .as_deref()
                    .map(|m| !is_software_gpu_name(m))
                    .unwrap_or(true)
            })
            .or_else(|| hardware_candidates.first());

        let Some((model, vendor, usage, total_mem, used_mem)) = selected else {
            return GpuSnapshot {
                available: false,
                usage_percent: None,
                model: None,
                manufacturer: None,
                dedicated_bytes: None,
                used_dedicated_bytes: None,
                shared_bytes: None,
            };
        };

        let usage_percent = usage
            .filter(|u| u.is_finite())
            .map(|u| clamp_percent(u));
        let dedicated_bytes = total_mem.filter(|b| *b > 0);
        let used_dedicated_bytes = used_mem.filter(|b| *b > 0);
        let available = usage_percent.is_some() || model.is_some();

        GpuSnapshot {
            available,
            usage_percent,
            model: model.clone(),
            manufacturer: vendor.clone(),
            dedicated_bytes,
            used_dedicated_bytes,
            shared_bytes: None,
        }
    }

    pub fn get_snapshot(&self) -> SystemSnapshot {
        // Ensure at least MINIMUM_CPU_UPDATE_INTERVAL passes on the very first read
        // without holding the mutex across sleep.
        let needs_prime_sleep = {
            let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            !guard.cpu_primed
                && guard
                    .last_cpu_refresh
                    .map(|t| t.elapsed() < MINIMUM_CPU_UPDATE_INTERVAL)
                    .unwrap_or(true)
        };
        if needs_prime_sleep {
            std::thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL);
        }

        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();

        guard
            .sys
            .refresh_cpu_specifics(CpuRefreshKind::nothing().with_usage().with_frequency());
        guard.sys.refresh_memory();
        guard.cpu_primed = true;
        guard.last_cpu_refresh = Some(now);

        let should_refresh_disks = guard
            .last_disk_refresh
            .map(|t| t.elapsed() >= DISK_REFRESH_MIN_INTERVAL)
            .unwrap_or(true);
        if should_refresh_disks {
            if let Some(disks) = guard.disks.as_mut() {
                disks.refresh_specifics(true, DiskRefreshKind::nothing().with_storage().with_kind());
            }
            guard.last_disk_refresh = Some(now);
        }

        let cpus = guard.sys.cpus();
        let threads = cpus.len();
        let cores = System::physical_core_count().ok();
        let model = cpus
            .first()
            .map(|c| c.brand().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown processor".to_string());
        let vendor_id = cpus.first().map(|c| c.vendor_id()).unwrap_or("");
        let manufacturer = format_cpu_manufacturer(vendor_id, &model);
        let avg_freq_mhz: Option<f64> = if cpus.is_empty() {
            None
        } else {
            let sum: u64 = cpus.iter().map(|c| c.frequency()).sum();
            let avg = sum as f64 / cpus.len() as f64;
            if avg > 0.0 {
                Some(((avg / 1000.0) * 100.0).round() / 100.0)
            } else {
                None
            }
        };

        let cpu_usage = clamp_percent(guard.sys.global_cpu_usage());
        let total_mem = guard.sys.total_memory();
        let used_mem = guard.sys.used_memory();
        let available_mem = guard.sys.available_memory();
        let mem_usage = compute_usage_percent(used_mem, total_mem);

        let mut total_disk = 0u64;
        let mut available_disk = 0u64;
        let mut volumes = Vec::new();
        if let Some(disks) = guard.disks.as_ref() {
            for disk in disks.iter() {
                let vol_total = disk.total_space();
                if vol_total == 0 {
                    continue;
                }
                let vol_avail = disk.available_space().min(vol_total);
                let vol_used = vol_total.saturating_sub(vol_avail);
                total_disk = total_disk.saturating_add(vol_total);
                available_disk = available_disk.saturating_add(vol_avail);

                let raw_name = disk.name().to_string_lossy().trim().to_string();
                let mount_point = disk.mount_point().to_string_lossy().trim().to_string();
                let label = if raw_name.is_empty() {
                    format!("Volume ({mount_point})")
                } else {
                    raw_name
                };
                let file_system = disk.file_system().to_string_lossy().trim().to_string();
                volumes.push(StorageVolume {
                    name: label,
                    mount_point,
                    file_system: if file_system.is_empty() {
                        "Unknown".to_string()
                    } else {
                        file_system
                    },
                    used_bytes: vol_used,
                    total_bytes: vol_total,
                    available_bytes: vol_avail,
                    usage_percent: compute_usage_percent(vol_used, vol_total),
                    disk_kind: disk_kind_label(disk.kind()),
                });
            }
        }
        let used_disk = total_disk.saturating_sub(available_disk);
        let disk_usage = compute_usage_percent(used_disk, total_disk);

        if guard.gpu_worker.is_none() {
            guard.gpu_worker = Some(GpuWorker::spawn());
        }
        let gpu = guard
            .gpu_worker
            .as_ref()
            .map(GpuWorker::query)
            .unwrap_or(GpuSnapshot {
                available: false,
                usage_percent: None,
                model: None,
                manufacturer: None,
                dedicated_bytes: None,
                used_dedicated_bytes: None,
                shared_bytes: None,
            });
        let health = build_system_health(cpu_usage, mem_usage, gpu.usage_percent, disk_usage);
        let uptime_secs = System::uptime().unwrap_or(0);

        SystemSnapshot {
            cpu: CpuSnapshot {
                usage_percent: cpu_usage,
                model,
                manufacturer,
                cores,
                threads,
                frequency_ghz: avg_freq_mhz,
            },
            memory: MemorySnapshot {
                used_bytes: used_mem,
                total_bytes: total_mem,
                available_bytes: available_mem,
                usage_percent: mem_usage,
            },
            gpu,
            storage: StorageSnapshot {
                used_bytes: used_disk,
                total_bytes: total_disk,
                available_bytes: available_disk,
                usage_percent: disk_usage,
                volumes,
            },
            health,
            uptime_secs,
            sampled_at: now_utc_iso(),
        }
    }

    pub fn get_hardware_info(&self) -> HardwareInfo {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(cached) = guard.cached_hardware.clone() {
            return HardwareInfo {
                sampled_at: now_utc_iso(),
                ..cached
            };
        }

        guard.sys.refresh_memory();
        let cpus = guard.sys.cpus();
        let threads = cpus.len();
        let cores = System::physical_core_count().ok();
        let model = cpus
            .first()
            .map(|c| c.brand().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown processor".to_string());
        let vendor_id = cpus.first().map(|c| c.vendor_id()).unwrap_or("");
        let manufacturer = format_cpu_manufacturer(vendor_id, &model);
        let base_freq_ghz = cpus
            .first()
            .map(|c| c.frequency())
            .filter(|&f| f > 0)
            .map(|f| ((f as f64 / 1000.0) * 100.0).round() / 100.0);

        if guard.gpu_worker.is_none() {
            guard.gpu_worker = Some(GpuWorker::spawn());
        }
        let gpu_snap = guard
            .gpu_worker
            .as_ref()
            .map(GpuWorker::query)
            .unwrap_or(GpuSnapshot {
                available: false,
                usage_percent: None,
                model: None,
                manufacturer: None,
                dedicated_bytes: None,
                used_dedicated_bytes: None,
                shared_bytes: None,
            });

        let edition = System::long_os_version()
            .ok()
            .or_else(|| System::name().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| std::env::consts::OS.to_string());

        let version = System::os_version()
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let os_build = System::kernel_version()
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let info = HardwareInfo {
            processor: ProcessorHardwareInfo {
                model,
                manufacturer,
                cores,
                threads,
                base_frequency_ghz: base_freq_ghz,
            },
            memory: MemoryHardwareInfo {
                installed_ram_bytes: guard.sys.total_memory(),
                memory_type: None,
                speed_mts: None,
                slots_used: None,
            },
            graphics: GraphicsHardwareInfo {
                available: gpu_snap.available,
                model: gpu_snap.model,
                manufacturer: gpu_snap.manufacturer,
                dedicated_memory_bytes: gpu_snap.dedicated_bytes,
                shared_memory_bytes: gpu_snap.shared_bytes,
            },
            operating_system: OsHardwareInfo {
                edition,
                version,
                architecture: format_architecture(std::env::consts::ARCH),
                os_build,
            },
            sampled_at: now_utc_iso(),
        };

        guard.cached_hardware = Some(info.clone());
        info
    }

    pub fn list_running_applications(&self) -> Vec<RunningApplication> {
        let needs_prime = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if guard.last_proc_refresh.is_none() {
                guard.sys.refresh_processes_specifics(
                    ProcessesToUpdate::All,
                    true,
                    ProcessRefreshKind::nothing().with_cpu().with_memory(),
                );
                guard.last_proc_refresh = Some(Instant::now());
                true
            } else {
                false
            }
        };

        if needs_prime {
            std::thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL);
        }

        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_cpu().with_memory(),
        );
        guard.last_proc_refresh = Some(Instant::now());

        let thread_count = guard.sys.cpus().len().max(1) as f32;
        let samples: Vec<RawProcessSample> = guard
            .sys
            .processes()
            .values()
            .filter_map(|proc| {
                let name = proc.name().to_string_lossy().trim().to_string();
                if name.is_empty() || name.eq_ignore_ascii_case("System Idle Process") {
                    return None;
                }
                let suspended = matches!(proc.status(), ProcessStatus::Stop | ProcessStatus::Idle);
                Some(RawProcessSample {
                    process_name: name,
                    cpu_percent: proc.cpu_usage() / thread_count,
                    memory_bytes: proc.memory(),
                    suspended,
                })
            })
            .collect();

        aggregate_processes(samples, MAX_RUNNING_APPLICATIONS)
    }
}

impl Default for SystemMonitorState {
    fn default() -> Self {
        Self::new()
    }
}
