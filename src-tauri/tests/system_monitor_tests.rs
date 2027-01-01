use orbit_lib::system_monitor::{
    aggregate_processes, build_system_health, clamp_percent, classify_health,
    classify_storage_health, clean_process_app_name, compute_usage_percent,
    format_architecture, format_cpu_manufacturer, format_hardware_info_text, AppStatus,
    GpuSnapshot, GraphicsHardwareInfo, HardwareInfo, HealthStatus, MemoryHardwareInfo,
    OsHardwareInfo, ProcessorHardwareInfo, RawProcessSample, SystemMonitorState,
    MAX_RUNNING_APPLICATIONS,
};

#[test]
fn compute_usage_percent_guards_zero_and_clamps() {
    assert_eq!(compute_usage_percent(0, 0), 0.0);
    assert_eq!(compute_usage_percent(50, 0), 0.0);
    assert_eq!(compute_usage_percent(256, 1024), 25.0);
    assert_eq!(compute_usage_percent(2048, 1024), 100.0);
    assert_eq!(compute_usage_percent(1, 3), 33.3);
}

#[test]
fn clamp_percent_handles_non_finite_and_bounds() {
    assert_eq!(clamp_percent(f32::NAN), 0.0);
    assert_eq!(clamp_percent(f32::INFINITY), 0.0);
    assert_eq!(clamp_percent(-12.4), 0.0);
    assert_eq!(clamp_percent(145.6), 100.0);
    assert_eq!(clamp_percent(42.36), 42.4);
}

#[test]
fn health_thresholds_classify_correctly() {
    assert_eq!(classify_health(0.0), HealthStatus::Normal);
    assert_eq!(classify_health(64.9), HealthStatus::Normal);
    assert_eq!(classify_health(65.0), HealthStatus::Elevated);
    assert_eq!(classify_health(84.9), HealthStatus::Elevated);
    assert_eq!(classify_health(85.0), HealthStatus::High);

    assert_eq!(classify_storage_health(74.9), HealthStatus::Normal);
    assert_eq!(classify_storage_health(75.0), HealthStatus::Elevated);
    assert_eq!(classify_storage_health(89.9), HealthStatus::Elevated);
    assert_eq!(classify_storage_health(90.0), HealthStatus::High);

    let health = build_system_health(25.0, 70.0, None, 92.0);
    assert_eq!(health.cpu, HealthStatus::Normal);
    assert_eq!(health.memory, HealthStatus::Elevated);
    assert_eq!(health.gpu, None);
    assert_eq!(health.storage, HealthStatus::High);
}

#[test]
fn aggregate_processes_groups_sorts_and_caps_at_50() {
    let mut raw = vec![
        RawProcessSample {
            process_name: "chrome.exe".to_string(),
            cpu_percent: 4.5,
            memory_bytes: 500_000_000,
            suspended: true,
        },
        RawProcessSample {
            process_name: "CHROME.EXE".to_string(),
            cpu_percent: 6.2,
            memory_bytes: 400_000_000,
            suspended: false,
        },
        RawProcessSample {
            process_name: "SystemSettings.exe".to_string(),
            cpu_percent: 0.0,
            memory_bytes: 48_000_000,
            suspended: true,
        },
        RawProcessSample {
            process_name: "   ".to_string(),
            cpu_percent: 99.0,
            memory_bytes: 999,
            suspended: false,
        },
    ];

    for idx in 0..60 {
        raw.push(RawProcessSample {
            process_name: format!("worker{idx}.exe"),
            cpu_percent: 0.1,
            memory_bytes: (idx as u64 + 1) * 1_000_000,
            suspended: false,
        });
    }

    let grouped = aggregate_processes(raw, MAX_RUNNING_APPLICATIONS);
    assert_eq!(grouped.len(), MAX_RUNNING_APPLICATIONS);

    let chrome = &grouped[0];
    assert_eq!(chrome.app_name, "Google Chrome");
    assert_eq!(chrome.process_count, 2);
    assert_eq!(chrome.cpu_percent, 10.7);
    assert_eq!(chrome.memory_bytes, 900_000_000);
    assert_eq!(chrome.status, AppStatus::Running);

    assert_eq!(clean_process_app_name("code.exe"), "Visual Studio Code");
    assert_eq!(clean_process_app_name("orbit.exe"), "ORBIT");
    assert_eq!(clean_process_app_name("SystemSettings.exe"), "Settings");
    assert_eq!(clean_process_app_name("customTool.exe"), "CustomTool");
}

#[test]
fn hardware_formatter_outputs_clean_summary_and_fallbacks() {
    let info = HardwareInfo {
        processor: ProcessorHardwareInfo {
            model: "Intel Core i5-6440HQ".to_string(),
            manufacturer: format_cpu_manufacturer("GenuineIntel", "Intel Core i5-6440HQ"),
            cores: Some(4),
            threads: 4,
            base_frequency_ghz: Some(2.6),
        },
        memory: MemoryHardwareInfo {
            installed_ram_bytes: 8 * 1024 * 1024 * 1024,
            memory_type: None,
            speed_mts: None,
            slots_used: None,
        },
        graphics: GraphicsHardwareInfo {
            available: false,
            model: None,
            manufacturer: None,
            dedicated_memory_bytes: None,
            shared_memory_bytes: None,
        },
        operating_system: OsHardwareInfo {
            edition: "Windows 10 Pro".to_string(),
            version: Some("22H2".to_string()),
            architecture: format_architecture("x86_64"),
            os_build: Some("19045.5487".to_string()),
        },
        sampled_at: "2027-01-01T10:00:00.000Z".to_string(),
    };

    let text = format_hardware_info_text(&info);
    assert!(text.contains("ORBIT Hardware Information"));
    assert!(text.contains("Model: Intel Core i5-6440HQ"));
    assert!(text.contains("Manufacturer: Intel"));
    assert!(text.contains("Base frequency: 2.60 GHz"));
    assert!(text.contains("Type: Unavailable"));
    assert!(text.contains("Speed: Unavailable"));
    assert!(text.contains("Slots used: Unavailable"));
    assert!(text.contains("Dedicated memory: Unavailable"));
    assert!(text.contains("Architecture: 64-bit (x64)"));
    assert!(text.contains("OS build: 19045.5487"));
    assert!(!text.contains('—'));
}

#[test]
fn unavailable_gpu_snapshot_serializes_honestly() {
    let gpu = GpuSnapshot {
        available: false,
        usage_percent: None,
        model: None,
        manufacturer: None,
        dedicated_bytes: None,
        used_dedicated_bytes: None,
        shared_bytes: None,
    };
    let json = serde_json::to_value(&gpu).expect("serialize gpu snapshot");
    assert_eq!(json["available"], serde_json::json!(false));
    assert!(json["usagePercent"].is_null());
}

#[test]
fn live_system_monitor_state_returns_valid_snapshot_and_hardware() {
    let state = SystemMonitorState::new();
    let snap = state.get_snapshot();

    assert!(snap.cpu.threads >= 1);
    assert!(snap.cpu.usage_percent >= 0.0 && snap.cpu.usage_percent <= 100.0);
    assert!(snap.memory.total_bytes > 0);
    assert!(snap.memory.usage_percent >= 0.0 && snap.memory.usage_percent <= 100.0);
    assert!(!snap.sampled_at.is_empty());

    let hw = state.get_hardware_info();
    assert!(!hw.processor.model.is_empty());
    assert!(hw.memory.installed_ram_bytes > 0);
    assert!(!hw.operating_system.edition.is_empty());

    let apps = state.list_running_applications();
    assert!(apps.len() <= MAX_RUNNING_APPLICATIONS);
}
