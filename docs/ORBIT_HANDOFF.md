# ORBIT — Technical Handoff

> **Updated:** 2027-01-01 | **Branch:** `main...origin/main` | **HEAD:** `8fdfee3` *(sebelum commit docs ini)*
> **Tagline:** Everything you need, within your orbit. — Local-first Windows 10 productivity desktop app.

---

## 1. Tech Stack & Struktur Folder Utama

### Tech Stack (Pinned di repo)
- **Desktop shell:** Tauri `2.13` (`withGlobalTauri: false`, single main window, strict CSP, `capabilities` minimal)
- **Backend:** Rust (edition 2021), SQLite via `rusqlite 0.44` (`bundled`, `backup`, `cache`), `sysinfo 0.40.5` (`default-features = false`, `system`, `disk`, `gpu`), `serde`/`serde_json`, `time 0.3`, `uuid 1.29`, `sha2 0.11.3`
- **Audio & Media (Native):** `symphonia 0.6.1` (`mp3`, `aac`, `alac`, `flac`, `vorbis`, `pcm`, `wav`, `ogg`, `isomp4`, `mkv`), `symphonia-opus 0.1.3`, `cpal 0.18.2`, `lofty 0.26.0`, `roxmltree 0.21.3` (TTML, `default-features = false`), `notify 9.0.1` + `notify-debouncer-full 0.8.0`, `walkdir 2.5.1`
- **Frontend:** React `19.3.1`, TypeScript `~5.9.3`, Vite `8.4.5`, Tailwind CSS `v4.3.5`, Zustand `5.1.1`, Motion `15.0.3`, Lucide React `1.94.0`, `@fontsource/inter 5.3.2` (self-hosted, tanpa CDN)
- **Testing:** `cargo test` (Rust unit/integration) & Vitest `5.1.2` (Node environment, tanpa `jsdom`)
- **Target hardware:** Windows 10 Pro (i5-6440HQ, Intel HD Graphics 530, **7.89 GB RAM**, 256 GB SSD)

### Struktur Folder Utama
```text
ORBIT/
├─ src/                          # Frontend React + TypeScript
│  ├─ app/                       # App.tsx, hash-synced routing (routes.ts)
│  ├─ components/                # UI primitives & layout (AppShell, Sidebar, TopBar)
│  ├─ features/                  # Module views: dashboard, orbit-bar, notes, tasks, calendar, music, focus, habits, system, settings, theme-studio, desktop-customization, widget-center
│  ├─ hooks/                     # useLyricsSync.ts, usePlaybackShortcuts.ts, usePointerReorder.ts, useVolumeSlider.ts
│  ├─ services/                  # Typed IPC clients, ServiceRegistry, in-memory/ adapters
│  ├─ stores/                    # Zustand stores (app, theme, orbitBar, desktopCustomization, widgetCenter, notifications, notes, tasks, calendar, musicLibrary, playback, lyrics, youtube, focus, habits, system)
│  ├─ styles/                    # Global CSS Custom Properties (tokens.css, themes.css)
│  ├─ types/                     # Shared TypeScript domain contracts
│  └─ utils/                     # cn.ts, volumePrefs.ts, theme.ts
├─ src-tauri/src/                # Backend Rust + Native Services
│  ├─ audio/                     # Audio actor, CPAL output, lock-free PCM ring buffer, decoder/resampler
│  ├─ db/                        # Database manager, WAL/backup, migrations (v1..v15), domain repositories (incl. youtube.rs, listening_stats.rs, focus.rs, habits.rs, themes.rs, orbit_bar.rs, desktop_customization.rs, widget_center.rs)
│  ├─ lyrics/                    # Models, plain/LRC/ELRC/TTML parsers, embedded/sidecar, HTTP/LRCLIB coordinator
│  ├─ media/                     # Metadata & artwork extraction, LRU artwork cache (playlist-pinned), remote SSRF checks
│  ├─ scanner/                   # Library scanner, content sniffing, duplicate detection, file watcher
│  ├─ system_monitor.rs          # Persistent sysinfo wrapper (CPU delta, zero-unsafe GpuWorker, disks, grouped apps)
│  ├─ youtube/                   # InnerTube search/browse, yt-dlp resolver (WinGet auto-detect), Range/retry HTTP & stream cache
│  └─ *_commands.rs              # Typed Tauri IPC command handlers (didaftarkan di lib.rs; incl. youtube_commands.rs, listening_stats_commands.rs, focus_commands.rs, habits_commands.rs, themes_commands.rs, orbit_bar_commands.rs, desktop_customization_commands.rs, widget_center_commands.rs, system_commands.rs)
├─ src-tauri/tests/              # 20 suite integrasi Rust (111 tests)
├─ tests/                        # 37 file Vitest (200 tests)
├─ docs/                         # Arsitektur, database-schema, design-system, roadmap, ORBIT_HANDOFF.md
└─ design/reference/             # Referensi visual .jpg per modul (01-dashboard..12-orbit-bar-settings)
```

---

## 2. Status Modul & Fase

| Fase | Modul / Fokus | Status | Commit / Catatan |
| --- | --- | --- | --- |
| **Phase 0** | Persiapan, audit lingkungan, dokumentasi | **Selesai** | Toolchain Windows & referensi `01..06` siap |
| **Phase 1** | Foundation (Tauri 2, React, tokens, routing, CSP) | **Selesai (statis)** | Runtime baseline desktop penuh menunggu QA rilis |
| **Phase 2** | Dashboard & Orbit Bar (in-app pill `Ctrl+K`/`Esc`) | **Selesai (statis)** | Orbit Bar vertikal/horizontal centered; Music live sync |
| **Phase 3** | Notes & Tasks | **Selesai (statis)** | Adapter SQLite & in-memory lengkap |
| **Phase 4** | Calendar | **Selesai (statis)** | Menampilkan deadline Tasks tanpa duplikasi record |
| **Phase 5** | SQLite Persistence (`v1`, IPC, backup, themes/settings backend) | **Selesai (backend)** | UI wiring untuk `settings`/`themes`/backup belum dibuat |
| **Phase 6** | Music Workspace (audio engine, scanner, metadata, artwork, queue) | **Selesai** | `10e2a29` → `8c67a86` (verified Windows + pushed) |
| **Phase 7** | Lyrics & Music Editor (`M.7.1`–`M.7.6`) | **COMPLETE / CLOSED** | `3e2f904` → `431cf46`; `M.7.6` *Accepted with Documented Limitation* |
| **Post-P7 Polish** | Music Workspace UX, Playlist Management & Playback Controls | **Selesai (committed)** | `f95dee4` → `e674395` (lihat rincian di bawah) |
| **YouTube Music Integration** | InnerTube + `yt-dlp` Spike, SQLite `v8`, Backend IPC & UI penuh | **Selesai (committed)** | `86492f0` → `6d5ce1e` → `083d194` (uji manual lulus; menunggu `git push`) |
| **Listening Stats Gabungan** | SQLite `v9`, Event Tracking (`PlaybackCoordinator`), UI & Offline PNG Share Card | **Selesai (committed)** | `edccd58` → `f0a7c25` (uji manual lulus; menunggu `git push`) |
| **Branding & Polish Update** | Logo Orbital Core, ikon desktop full-bleed & 6 kursor Progressive Orbit | **Selesai (committed)** | `3c141e3` (menunggu `git push`) |
| **Phase 8 - Tahap 1 (Focus)** | Focus timer, SQLite `v10`, statistik & sinkronisasi Orbit Bar | **Selesai (committed)** | `12c7e49` (uji manual `npm run tauri dev` aman; menunggu `git push`) |
| **Phase 8 - Tahap 2 (Habits)** | Habit Tracker, SQLite `v11`, log harian & ringkasan streak | **Selesai (committed)** | `7d2bc1d` (Phase 8 Focus & Habits selesai penuh; menunggu `git push`) |
| **Phase 9 (Theme Studio & Appearance)** | Presets, live preview, WCAG contrast, advanced colors, custom themes & SQLite `v12` | **Selesai (committed)** | `53d6a3b` (uji manual `npm run tauri dev` aman; menunggu `git push`) |
| **Phase 10 (Orbit Bar Settings)** | 5 sub-tab pengaturan, 5 preset, sticky live preview, live sync Orbit Bar & SQLite `v13` | **Selesai (committed)** | `0d376eb` (uji manual `npm run tauri dev` aman; menunggu `git push`) |
| **Phase 11 (System Monitor)** | `10-system-workspace/`: Overview, Performance, Hardware, Storage, Applications via Rust `sysinfo` + live System Status untuk Orbit Bar | **Selesai (committed)** | `c01c60b` (SQLite tetap `v13`; uji manual `npm run tauri dev` aman; menunggu `git push`) |
| **Phase 12 (Desktop Customization & Settings Completion)** | `09-desktop-customization/`: Cursor Studio, ORBIT Singularity, live notifications, serta tab `General`, `Notifications`, dan `About ORBIT` | **Selesai (committed)** | `3274b02` (SQLite `v14`; uji manual `npm run tauri dev` aman; menunggu `git push`) |
| **Phase 13 (Widget Center)** | `11-widget-center/`: 9 live-data widgets, Active stack, Appearance, Behavior, Layout Profiles, `WidgetArrangeOverlay` & sinkronisasi `OrbitBarExpanded` | **Selesai (committed)** | `8fdfee3` (SQLite `v15`; seluruh modul fitur utama & 8 tab Settings kini aktif 100%; uji manual `npm run tauri dev` aman; menunggu `git push`) |
| **Phase 14 (Final Polish & Release)** | Fase penutup: perbaikan minor terkumpul, audit konsistensi UI/UX lintas halaman, dan verifikasi production build `npm run tauri build` | **Langkah berikutnya** | QA menyeluruh lintas modul sebelum rilis |

### Fitur UX & Playback Baru Selesai (`f95dee4` & `e674395`)
- **Orbit Bar:** Vertical & horizontal centering dengan scroll aman di jendela kecil.
- **MusicSubNav:** Collapsible (`PanelLeftClose`/`PanelLeftOpen`), icon-only + tooltip, tersimpan di `localStorage` (`orbit.music.subSidebarCollapsed`).
- **Persistent Player:** Toggle-back `Lyrics`/`Queue` dengan `returnRoute`, indikator aktif biru semantik bersih (native `<button>` menghindari bentrok cascade `cn()` tanpa `tailwind-merge`), tooltip shortcut; (`e674395`) **judul lagu** (→ detail Album) dan **nama artis** (→ detail Artist) dapat diklik lintas halaman (terpisah dari label status playback), serta tombol **`⋮` (`TrackMoreMenu`)** di kanan Favorite dengan popover & submenu `Add to playlist` yang otomatis membuka ke atas (`preferredPlacement="top"`).
- **Navigasi Detail & Sortir Artist (`e674395`):** `musicLibraryStore` menambah `pendingAlbumId`/`pendingArtistId` + `openAlbumById`/`openArtistById` yang dikonsumsi `MusicAlbumsView` & `MusicArtistsView`. Kartu album di detail Artist kini interaktif (`<button>` penuh + sibling `CollectionMoreMenu` `⋮` dengan `stopPropagation()`), label album di tengah `TrackRow` ikut dapat diklik menuju detail Album, dan tersedia kontrol **Sort By terpisah** dengan tie-breaker judul A–Z serta persistensi `localStorage` (`orbit.music.artistDetailSort`): `Albums` (`Year` nilai kosong di akhir, `Title`, `Track count`; default `year desc`) dan `Tracks` (`Title`, `Album`→nomor track→judul, `Duration`, `Date added`; default `title asc`).
- **Queue & Playlist DnD:** **Pointer Events** penuh (`usePointerReorder` & controller di `MusicQueueView`) untuk WebView2 tanpa mematikan `dragDropEnabled`; cross-lane `Priority ↔ Regular` via command transaksional `playback_move_queue_item` memakai `queue_entry_id` unik; tombol `↑`/`↓`/`×` dipertahankan.
- **Lyrics & Editor:** Click-to-seek (`Seek locked`/`Seek unlocked`), *Auto-overwrite* terpisah dengan ikon perisai (`ShieldCheck`/`Shield`), scroll penuh sejajar kolom kiri, blok lirik terpusat `max-w-2xl` rata kiri, zoom bulat **`75%–200%` step `5%`** (`A-`/`%`/popover slider+input+reset/`Ctrl+Scroll`, `localStorage` `orbit.music.lyricsFontSize`).
- **Reusable Menus:** `AddToPlaylistMenu` (indikator centang + tombol sticky `+ Create new playlist`) dan `MoreActionsMenu` berbasis `createPortal` (tanpa clipping) terpasang di `Your Library` (Grid & List dengan `Add to queue` tetap tampil langsung), `Search` (Tracks/Albums/Artists), `Albums`, `Artists`, dan pojok kanan bawah cover `Home`.
- **Custom Playlist Artwork:** Memakai kolom `music_playlists.custom_artwork_cache_key` yang sudah ada (**zero migrasi dari `v7`**), *pinned* di luar pemangkasan LRU 250 MB & `clear_all`, downscale `<canvas>` maks `512px`, fallback **Custom → Auto-collage 2×2 → placeholder**.
- **`ArtworkLightbox`:** Terpasang khusus di cover kiri `Lyrics & Editor` dan header detail `Album` (scrim solid tanpa blur, tutup `×`/scrim/`Esc` dengan `stopPropagation`, mengembalikan fokus, menahan shortcut musik).
- **In-App Playback Shortcuts:** `Space`, `Ctrl+ArrowLeft/Right`, `Shift+ArrowLeft/Right` (±5s), `Ctrl+ArrowUp/Down` (±5%), `M`, `S`, `R`, `L`, `Q`, `F` — nonaktif di input/textarea/select/contenteditable & modal/dialog; tanpa global OS hotkey Phase 11.
- **Persistensi Volume & Mute:** `PlaybackCoordinator::restore_session()` langsung menerapkan `music_source_preferences` ke `CPAL` saat startup tanpa auto-play; `playbackStore` + `volumePrefs.ts` menyimpan `orbit.music.volume`, `orbit.music.muted`, `orbit.music.lastNonZeroVolume` (default `0.5` / `50%` untuk state baru), debounce `250 ms` + flush pada `pointerup`/`keyup`/`blur`/`beforeunload`, serta sinkronisasi dua arah Persistent Player ↔ Orbit Bar.

### Integrasi YouTube Music (`86492f0`, `6d5ce1e`, `083d194`)
- **Spike & Native WebM/Opus (`86492f0`):** Fitur Symphonia `mkv` diaktifkan (`symphonia-format-mkv v0.6.1`) + deteksi container & reopen post-EOF untuk `webm`/`mkv` di `src-tauri/src/audio/decoder.rs`. Alur streaming memakai InnerTube `search` (tanpa login) + `yt-dlp` on-demand (`itag=251` `audio/webm` / Opus fallback `m4a`) + download `Range` via `curl.exe` ke `StreamFileCache` sementara di app data (auto-cleanup).
- **Backend, SQLite `v8` & IPC (`6d5ce1e`):**
  - Migrasi non-destruktif `v7 → v8` (`008_youtube_music_sources_and_external_tracks`) dengan backup pre-migrasi otomatis: rebuild `music_sources` (pertahankan `artwork_cache_key`, tambah `'youtube_music'`, tandai `'spotify'` deprecated `enabled=0, status='unavailable'`), tambah tabel `STRICT` `music_external_tracks` (`UNIQUE (provider, external_id)` + `CHECK` melarang `googlevideo.com` / `stream_cache` di `thumbnail_url`), serta `music_youtube_settings` (`ytdlp_custom_path`).
  - Hardening jaringan: maks 2 redirect tervalidasi (`*.googlevideo.com` + DNS pinning), 1× retry transien, invalidasi `StreamUrlCache` pada HTTP `403`, serta eksekusi langsung `Command::new` tanpa shell.
  - Integrasi `PlaybackCoordinator`: `Loading` → resolve (`StreamUrlCache` → `yt-dlp`) → `StreamFileCache` → `AudioEngine::load` (fallback `duration_ms` metadata), pembatalan generasi (*cancellation*) saat skip cepat, dan pre-resolve track berikutnya ~20 detik sebelum EOF.
  - Isolasi penuh: track YouTube tidak masuk `Your Library` lokal dan tidak memicu local file scanner/watcher. URL stream & path `stream_cache/` dilarang tersimpan di SQLite.
- **Frontend UI, Artwork Cache, Browse Views & Auto-Lyrics (`083d194`):**
  - **Sources & `yt-dlp`:** `MusicSourcesView` menampilkan kartu YouTube Music (kartu `Spotify` deprecated disembunyikan), status `yt-dlp` + petunjuk `winget install yt-dlp.yt-dlp`, input *custom path* `yt-dlp`, auto-detect lokasi WinGet di `ytdlp.rs` (`Links\yt-dlp.exe` dan `Packages\yt-dlp.yt-dlp_*\yt-dlp.exe`), volume/mute per sumber, serta kartu **Stream cache** (`150 MiB` + `Clear stream cache`).
  - **Search & IPC:** `youtubeClient.ts` + `in-memory/youtubeAdapter.ts` + `youtubeStore.ts` terdaftar di `ServiceRegistry`. Tab `Local` vs `YouTube Music` di `MusicSearchBar` dengan debounce `400 ms` dan `youtube_cancel_search`.
  - **Artwork Cache & CSP:** Unduh thumbnail tervalidasi (domain Google/YouTube resmi, upscale `=w544-h544`) ke `artwork_cache` lokal dan tautkan `artwork_cache_key` pada `music_tracks`; `ArtworkLightbox` aktif untuk cover YouTube. CSP `img-src` di `src-tauri/tauri.conf.json` mengizinkan minimal `https://yt3.googleusercontent.com https://lh3.googleusercontent.com https://i.ytimg.com`.
  - **Browse Detail, Hyperlinks & Menus:** InnerTube `browse` (`youtube_get_album_detail`, `youtube_get_artist_detail`) + `YouTubeBrowseDetailView`. Hyperlink judul/artis `PersistentPlayerBar` aktif untuk `youtube_music` (memperbaiki bug prefix ID `yttrk-` vs `yttrk_`, dengan fallback resolve `youtube_resolve_track_browse_ids` atau pencarian YouTube). `MoreActionsMenu` (`⋮`) & hasil pencarian menambah `Go to Album` / `Go to Artist` dengan `stopPropagation()` (sembunyikan `Edit metadata` untuk track YouTube).
  - **Tab `Local` vs `YouTube Music` di `Albums` / `Artists`:** Menampilkan maksimal 20 album/artis YouTube yang terakhir diputar (`youtube_list_recent_albums`, `youtube_list_recent_artists`, tanpa migrasi `v9`, tersimpan di `localStorage`), sementara `Your Library` tetap murni lokal.
  - **Responsive Layout & Routing Overlay:** `PersistentPlayerBar` memisahkan judul lagu di baris 1 (`min-w-0 flex-1 truncate`), memindahkan badge ringkas `YT Music` ke baris 2 bersama artis dan menyembunyikan status `· Playing`/`· Paused` pada lebar sempit. `MusicView` & `usePlaybackShortcuts` menutup overlay detail Album/Artist YouTube saat berpindah ke `Lyrics`, `Queue`, sub-navigasi sidebar, atau tombol `Sources`, serta menjaga *toggle-back* `Lyrics`/`Queue`.
  - **Auto-Fetch Lirik LRCLIB:** `MusicLyricsView` & `lyricsStore` otomatis mencari lirik di LRCLIB 1× per track per sesi saat belum ada lirik & bukan `confirmed_instrumental` (status *"Mencari lirik otomatis..."*, prioritas *synced* selisih durasi ≤ 5 detik, fallback *plain*), menyimpan ke `music_track_lyrics`, dan menampilkan panel manual jika tidak ditemukan/offline.
  - **Indikator Loading:** `PersistentPlayerBar`, `OrbitBarCompact`, dan `OrbitBarExpanded` menampilkan state loading saat stream di-resolve/diunduh; badge `YouTube Music` tampil di `Queue` & `Playlists`.

### Listening Stats Gabungan & Offline Share Card (`edccd58`, `f0a7c25`)
- **Backend, SQLite `v9` & Event Tracking (`edccd58`):**
  - Migrasi non-destruktif `v8 → v9` (`009_music_listening_events`) dengan backup otomatis pre-migrasi: menambah tabel `STRICT` `music_listening_events` (`track_id NULL REFERENCES music_tracks(id) ON DELETE SET NULL` + snapshot metadata & `artwork_cache_key`, `CHECK` melarang URL stream `googlevideo.com`/`http(s)://`/`stream_cache`), plus index `(started_at)` dan `(source_id, started_at)`.
  - `PlaybackCoordinator` melacak `active_listened_ms` hanya saat state `Playing` (mengabaikan `Paused`, `Loading`, `Stopped`, serta `Seek` maju/mundur), flush 1 baris (dengan guard anti double-flush) saat ganti track, EOF, `Stop`, `Error`, atau `Shutdown`. Skip `< 10_000 ms` diabaikan kecuali durasi `< 20_000 ms` dan `>= 50%` diputar; `completed = 1` jika `listened_ms >= 30_000` atau `>= 50%` durasi.
  - Repository agregasi `src-tauri/src/db/listening_stats.rs` & IPC `music_get_listening_stats_summary` / `music_get_listening_stats` (`range`: `week` | `month` | `all_time`, `source_filter`: `all` | `local` | `youtube_music`, `tz_offset_minutes` positif ke timur UTC) menghitung summary & delta, streak harian lintas hari waktu lokal, sessions (gap ≤ 30 menit), heatmap `7×6`, serta top songs/artists (dedup `LOWER(TRIM(artist))` lintas sumber)/albums/genres.
- **Frontend UI & Offline PNG Share Card (`f0a7c25`):**
  - Tipe, client bertipe (`listeningStatsClient.ts`, selalu mengirim `tzOffsetMinutes: -new Date().getTimezoneOffset()`), *in-memory adapter* deterministik (`listeningStatsAdapter.ts`), dan registrasi di `ServiceRegistry`.
  - Kartu ringkasan **Listening stats** (grid 2×2: `Plays`, `Listened`, `Explored`, `Top track`) pada `MusicHomeView` yang membuka `MusicListeningStatsView` (state `listeningStatsOpen` terisolasi di `MusicView`, tanpa mengubah `MusicViewKey` / constraint SQLite `music_view_preferences`).
  - `MusicListeningStatsView`: segmented filter `Week`/`Month`/`All time` & `All`/`Local`/`YouTube Music`, Total Listening + delta `% vs previous period` (disembunyikan pada `All time`), highlight `Streak` & `Top artist`, `Sessions`, heatmap `7×6` berbasis token semantik + tooltip hover/fokus, `Top songs` (1–10), `Top albums`, `Top genres` (disembunyikan bila kosong), serta empty/loading/error state lengkap.
  - `ListeningStatsShareModal`: render offline HTML5 `<canvas>` (`Story 9:16` `1080×1920` & `Square 1:1` `1080×1080`), membaca palet aktif via `getComputedStyle(document.documentElement)`, memuat artwork hanya dari protokol lokal `orbit-artwork` (tanpa CORS taint), dengan aksi **Copy Image** (fallback pesan jelas) dan **Save PNG** (`orbit-listening-stats-<range>-<source>.png`).

### Branding & Polish Update (`3c141e3`)
- **Logo Orbital Core (`OrbitLogoMark` & Canvas):** Komponen inline SVG `src/components/ui/OrbitLogoMark.tsx` (cerminan `public/branding/orbit-core-mark.svg`) memakai `currentColor` untuk tema Dark/Light, titik satelit berbasis token `var(--color-accent-secondary)`, dan ID `<mask>` unik via `useId()`. Terpasang di `Sidebar`, `OrbitBarCompact`, dan `OrbitBarExpanded`; header serta watermark footer `ListeningStatsShareModal` digambar secara vektor offline di `<canvas>` (`drawOrbitalCoreMark` dengan offscreen mask `destination-out`) agar tetap bebas *tainted canvas*.
- **Favicon & Ikon Desktop Full-Bleed:** `index.html` memakai `public/branding/orbit-core-icon.svg` sebagai favicon. Sumber ikon diperbarui ke squircle hampir full-bleed (`496×496`, rim `#475569` tegas, simbol Orbital Core diperbesar), di-render ke PNG transparan `1024×1024`, dan diregenerasi via `npx tauri icon`. Folder ikon mobile (`src-tauri/icons/android/`, `src-tauri/icons/ios/`) dihapus agar hanya menyisakan ikon desktop; `cargo clean -p orbit` dijalankan agar binary debug berikutnya langsung menanam `icon.ico` terbaru.
- **Set 6 Kursor Progressive Orbit:** Aset SVG di `public/cursors/` (`orbit-default`, `orbit-link`, `orbit-button`, `orbit-loading`, `orbit-resize`, `orbit-text`) dipetakan di `src/styles/global.css` dengan hotspot presisi, tanpa hex hardcoded dan tanpa `backdrop-filter: blur()` baru. Override `@layer utilities` memastikan `.cursor-pointer` Tailwind tidak menimpa kursor tombol/tautan, `:disabled` / `[aria-disabled='true']` tetap `not-allowed`, drag handle dan `[draggable='true']` tetap `grab`/`grabbing`, serta elemen anak tombol/tautan mewarisi kursor parent (`cursor: inherit`).

### Phase 13: Widget Center (`8fdfee3`)
- **Backend, SQLite `v15` & IPC (`src-tauri/src/db/widget_center.rs`, `widget_center_commands.rs`):**
  - Migrasi non-destruktif `v14 -> v15` (`015_widget_center`) dengan backup otomatis pre-migrasi: menambah tabel `STRICT` berbaris tunggal `widget_center_settings` (`id = 1`, `config_json TEXT NOT NULL`, `updated_at TEXT NOT NULL`).
  - IPC async (`spawn_blocking`) terdaftar di `lib.rs`: `get_widget_center_settings` (fallback default otomatis), `update_widget_center_settings` (validasi 9 ID widget unik, rentang angka `0..=100`, `borderRadius` `0..=32`, koordinat finite `0..=100`, hex `#RGB`/`#RRGGBB`, enum `visualStyle`/`widgetSize`, serta batas 24 layout dan panjang nama 48 karakter), dan `reset_widget_center_settings` (`appearance`, `positions`, atau `all`).
- **Kontrak, Config, Adapters & Global Store (`src/types/widgetCenter.ts`, `widgetCenterConfig.ts`, `widgetCenterClient.ts`, `in-memory/widgetCenterAdapter.ts`, `widgetCenterStore.ts`):**
  - Terdaftar di `ServiceRegistry` dan terhidrasi saat startup di `App.tsx`.
  - Helper `buildWidgetSurfaceStyle` memakai permukaan *translucent matte* berbasis `color-mix` + sheen ringan **tanpa `backdrop-filter: blur()`**; definisi swatch hex disimpan terpusat di file data TS (`widgetCenterConfig.ts`).
- **9 Live-Data Widget Renderers (`src/features/widget-center/WidgetRenderer.tsx`, `WidgetIcons.tsx`):**
  - `Clock & Date` (hemat CPU: berhenti saat `pauseAnimations`/`Eco Mode`/tersembunyi), `Calendar`, `Notes`, `Tasks` (toggle selesai langsung), `Music Player` (tanpa subscribe `positionMs`), `Focus Timer`, `Habits` (toggle selesai langsung), `System Monitor` (interval min `60s` saat `Eco Mode` / `Reduced refresh activity`), dan `ORBIT Singularity` (`SingularityCanvas` ringan dari Phase 12).
- **UI 5 Sub-tab, Arrange Overlay & Sinkronisasi Orbit Bar (`src/features/widget-center/`, `SettingsView.tsx`, `OrbitBarExpanded.tsx`):**
  - Seluruh modul fitur utama dan **8 tab Settings kini aktif 100%**.
  - 5 sub-tab: `Widget Library` (search, filter, grid/list, kartu live 3 kolom), `Active Widgets` (reorder `↑`/`↓`, toggle, `Hide all`/`Show all`, remove), `Appearance` (dropdown, 5 slider, swatch, `Sample preview` 9 widget, kartu tema aktif + pintasan `Theme Studio`), `Behavior` (8 toggle visibilitas & posisi dengan keterangan jujur mode *single-window*, 4 toggle performa, `Restore default positions`, `Preview desktop`), dan `Layouts` (4 preset bawaan `Minimal Workspace`, `Productivity Workspace`, `Monitoring Workspace`, `Entertainment Workspace` + profil kustom, *wireframe* mini, `+ Save as new`, `Save layout`, rename/duplikat/hapus).
  - `WidgetConfigureModal` & `WidgetArrangeOverlay` (Pointer Events drag, *nearest-target edge snapping*, `Lock widget position`, klik bawa ke depan, `Escape` + focus restore), serta sinkronisasi penuh tombol footer Widget Center di `OrbitBarExpanded`.
  - Kepatuhan visual: 0 warna hex hardcoded di `src/features/widget-center/*.tsx`, tanpa `backdrop-filter: blur()`, tanpa em dash.

### Phase 12: Desktop Customization & Settings Completion (`3274b02`)
- **Backend, SQLite `v14` & IPC (`src-tauri/src/db/desktop_customization.rs`, `desktop_customization_commands.rs`):**
  - Migrasi non-destruktif `v13 -> v14` (`014_desktop_customization_and_preferences`) dengan backup otomatis pre-migrasi: menambah tabel `STRICT` berbaris tunggal `desktop_customization_settings` (`id = 1`, `cursor_config_json`, `singularity_config_json`, `general_config_json`, `notifications_config_json`, `updated_at`).
  - IPC async (`spawn_blocking`) terdaftar di `lib.rs`: `get_desktop_customization_settings` (fallback default otomatis), `update_desktop_customization_settings` (validasi ukuran kursor `16..=48`, ukuran singularity `80..=280`, persentase `0..=100`, grid posisi `0..=8`, hex `#RGB`/`#RRGGBB`, enum pack/preset, dan panjang nama), serta `reset_desktop_customization_settings` (`cursor`, `singularity`, `general`, `notifications`, atau `all`).
- **Service Layer, Dynamic SVG Cursor Engine & Stores (`src/types/desktopCustomization.ts`, `src/services/desktopCustomizationClient.ts`, `in-memory/desktopCustomizationAdapter.ts`, `cursorEngine.ts`, `desktopCustomizationStore.ts`, `notificationsStore.ts`):**
  - Terdaftar di `ServiceRegistry`. Memisahkan state **applied** vs **draft** (`cursorDirty`/`singularityDirty`) untuk `Cursor Studio` dan `ORBIT Singularity`, serta penyimpanan langsung untuk `General` dan `Notifications`.
  - Dynamic SVG Cursor Engine menghasilkan SVG data URI di memori untuk 4 pack (`Orbital Glass`, `Singularity`, `Aurora`, `Minimal Orbit`) x 10 state (`Default`, `Link`, `Text`, `Busy`, `Working`, `Precision`, `Move`, `Horizontal`, `Vertical`, `Diagonal`), mendukung `size`, `accentColor`, `transparency`, `glowIntensity`, `reduceMotion`, `reduceTransparency`, dan `highVisibility`, lalu diterapkan ketat in-app via CSS variabel `--orbit-cursor-*`.
  - `notificationsStore` menghimpun notifikasi lokal nyata dari Calendar (`upcomingEvents`), Habits (`dailyHabits`), dan sesi Focus selesai dengan status read/unread (`localStorage` `orbit.notifications.readIds`), tersinkron ke dot/popover lonceng di `TopBar` serta modul `Notification Indicator` di `OrbitBarCompact` dan `OrbitBarExpanded`.
- **UI Settings Lengkap & Live Companion (`src/features/desktop-customization/`, `src/features/settings/`):**
  - Seluruh tab Settings (`General`, `Appearance`, `Theme Studio`, `Orbit Bar`, `Desktop Customization`, `Notifications`, `About ORBIT`) kini memiliki modul nyata; tinggal `Widget Center` (Phase 13).
  - `CursorStudioSubTab` (Live preview + dropdown state + latar gelap/terang/kontras + zoom + `Test cursor`, 4 pack, grid 2x5 state, slider & swatch + custom picker, accessibility + `Restore default cursor`), `OrbitSingularitySubTab` (`SingularityCanvas` 2D ringan dengan stop `requestAnimationFrame` saat pause/hidden, switcher `Studio`/`Desktop`, 5 preset, `ORBIT activity`, grid posisi 3x3, `Eco mode`, `Pause animation`), dan `SingularityCompanion` draggable via Pointer Events (`alwaysOnTopSupported: false` jujur di mode single-window).
  - `GeneralTab` (edit nama workspace, toggle `Show Orbit Bar`, pintasan `Orbit Bar settings`/`Widget Center`, `Focus widget`/`Music widget` via `GlobalMiniWidgets`), `NotificationsTab`, dan `AboutOrbitTab` (`OrbitLogoMark`, `v0.1.0`, SQLite `v14`, *local-first* tanpa telemetri, ringkasan shortcut).
  - Kepatuhan visual: 0 warna hex hardcoded di komponen/stylesheet UI baru, tanpa `backdrop-filter: blur()`, tanpa em dash.

### Phase 11: System Monitor (`c01c60b`)
- **Backend Rust (`sysinfo 0.40.5`) & IPC (`src-tauri/src/system_monitor.rs`, `system_commands.rs`):**
  - Menjaga skema SQLite tetap di **`v13`** (preferensi ringan monitoring disimpan di `localStorage` `orbit.system.prefs`).
  - `SystemMonitorState` persisten di `Mutex` (`cpu_primed` + `MINIMUM_CPU_UPDATE_INTERVAL` agar delta CPU akurat sejak pembacaan pertama), refresh disk ter-throttle (`5s`), dan `GpuWorker` thread khusus (zero-`unsafe`, 0% CPU saat idle) untuk menangani `PDH_HQUERY` (`*mut c_void`) yang tidak `Send` di Windows.
  - 3 async IPC command via `spawn_blocking` terdaftar di `lib.rs`: `get_system_snapshot`, `get_hardware_info`, dan `list_running_applications` (dikelompokkan per executable, diurutkan CPU/Memory tertinggi, maks 50 proses). Sensor yang tidak tersedia dilaporkan jujur sebagai `available: false` / `null` (`Unavailable`).
- **Service Layer, Sample Simulator & Store (`src/types/system.ts`, `src/services/systemClient.ts`, `src/services/in-memory/systemAdapter.ts`, `src/stores/systemStore.ts`):**
  - Dual mode: **Live data** (default di Tauri desktop) dan **Sample data** deterministik (default di web/Vitest, profil `Typical usage`, `High load`, `Idle`), terdaftar di `ServiceRegistry`.
  - Ring buffer riwayat ~31 menit (maks 2000 sampel) untuk rentang `1m`, `5m`, `15m`, `30m` dengan kalkulasi `Current` / `Average` / `Peak`.
  - Polling sadar consumer (`system-view` vs `orbit-bar`): berhenti total saat meninggalkan `#/system` dan modul `System Status` nonaktif, atau saat tombol `Pause` aktif; saat hanya Orbit Bar yang aktif, polling hemat memakai interval minimal `5s`.
- **UI 5 Tab & Sinkronisasi Orbit Bar (`src/features/system/`, `src/features/orbit-bar/`):**
  - Route `#/system` dipromosikan ke grup `core` dengan 5 tab (`Overview`, `Performance` + tabel `Resource comparison`, `Hardware` + `Copy information`, `Storage`, `Applications` dengan search/sort `aria-sort`), toggle `Live data` / `Sample data`, `Pause` / `Resume`, manual refresh, dan `MonitoringSettingsModal` (scrim solid tanpa blur, `Escape` + focus restore).
  - `OrbitBar.tsx`, `OrbitBarCompact.tsx`, dan `OrbitBarExpanded.tsx` tersinkronisasi langsung dengan `systemStore` (menampilkan label `Sample` saat mode simulasi aktif).
  - Kepatuhan visual: 0 warna hex hardcoded di komponen/stylesheet System baru, tanpa `backdrop-filter: blur()`, tanpa em dash.

### Phase 10: Orbit Bar Settings (`0d376eb`)
- **Backend, SQLite `v13` & IPC (`src-tauri/src/db/orbit_bar.rs`, `orbit_bar_commands.rs`):**
  - Migrasi non-destruktif `v12 -> v13` (`013_orbit_bar_settings`) dengan backup otomatis pre-migrasi: menambah tabel `STRICT` `orbit_bar_settings` berbaris tunggal (`id = 1`, `config_json TEXT NOT NULL`, `updated_at TEXT NOT NULL`).
  - IPC async terdaftar di `lib.rs`: `get_orbit_bar_settings` (fallback default bila baris belum ada), `update_orbit_bar_settings` (validasi hex `#RGB`/`#RRGGBB`, rentang slider/offset, `theme_override` non-kosong, dan keunikan tepat 8 modul), serta `reset_orbit_bar_settings`.
  - Mendukung sinkronisasi opsional API native `set_always_on_top` bila jendela berlabel `"orbit-bar"` tersedia (melaporkan `alwaysOnTopSupported: false` di mode jendela tunggal saat ini sambil tetap menyimpan preferensi).
- **Konfigurasi, Presets & Store (`src/types/orbitBar.ts`, `orbitBarConfig.ts`, `src/stores/orbitBarStore.ts`):**
  - Kontrak 5 grup (`appearance`, `position`, `modules`, `behavior`, `integration`) + `activePreset`, IPC client (`orbitBarClient.ts`), adapter in-memory (`in-memory/orbitBarAdapter.ts`) terdaftar di `ServiceRegistry`.
  - 5 **Bar presets** (`Minimal`, `Productivity`, `Media`, `Full`, `Custom` otomatis aktif saat diubah manual), pemisahan `config` (applied) vs `draftConfig` (`isDirty`), dan hidrasi otomatis saat startup di `App.tsx`.
  - Helper permukaan matte translusen (`buildOrbitBarSurfaceStyle`) memakai lapisan opasitas/shadow tanpa `backdrop-filter: blur()` untuk menjaga performa WebView2.
- **UI Settings & Live Sync (`src/features/settings/orbit-bar/`, `src/features/orbit-bar/`):**
  - Tab `Orbit Bar` di `SettingsView` dengan layout 2 kolom: 5 sub-tab (`Appearance`, `Position & Layout`, `Content & Modules`, `Behavior & Interaction`, `Integration`) di kiri dan panel sticky kanan (`Live preview` `Compact`/`Expanded` + fullscreen `Escape`, 5 kartu `Bar presets`, status `All changes saved`/`Unsaved changes`, `Reset`, `Apply changes`).
  - `OrbitBar.tsx`, `OrbitBarCompact.tsx`, dan `OrbitBarExpanded.tsx` tersinkronisasi penuh dengan `orbitBarStore`: ukuran, radius/border/surface matte, posisi & offset terbatasi viewport, urutan prioritas modul compact (maks 2 item atau 1 pada compact visual mode, Music menggantikan Focus timer `idle` saat musik aktif), toggle integrasi, serta perilaku `Expand on`, `Collapse when clicking outside`, `Collapse with Escape`, `Auto-collapse after`, `Keep open while using controls`, dan `Close after a quick action`.

### Phase 9: Theme Studio & Appearance (`53d6a3b`)
- **Backend, SQLite `v12` & IPC (`src-tauri/src/db/themes.rs`, `themes_commands.rs`):**
  - Migrasi non-destruktif `v11 -> v12` (`012_theme_studio_and_appearance`) dengan backup pre-migrasi otomatis: menambah tabel `STRICT` `custom_themes` (`id`, `name`, `base_mode`, `base_preset_id`, `accent_color`, `token_overrides_json`, indeks `idx_custom_themes_updated_at`), serta rebuild `app_settings` untuk mendukung `theme_mode` (`'dark' | 'light' | 'system'`) dan kolom `accent_color_override`, `token_overrides_json`, `mountain_backdrop`, `reduce_transparency`, `reduce_motion` sambil mempertahankan seluruh kolom lama termasuk `focus_daily_goal_minutes`.
  - IPC async terdaftar di `lib.rs`: `get_appearance_settings`, `update_appearance_settings`, `list_custom_themes`, `save_custom_theme`, dan `delete_custom_theme` (validasi hex `#RGB`/`#RRGGBB` serta key/value/ukuran `token_overrides_json`).
  - Kompatibilitas legacy Phase 5 (`settings_get`, `themes_*`) tetap dijaga; `settings_get` memetakan `'system'` secara aman agar tidak gagal decode.
- **Theme Engine, WCAG Contrast & Store (`src/features/theme-studio/`, `src/stores/themeStore.ts`):**
  - 6 preset bawaan (`Orbit Dark`, `Orbit Light`, `Deep Space`, `Aurora`, `Sunset`, `Monochrome`) yang seluruhnya lolos 6/6 pasangan kontras WCAG 2.1 secara default via `contrast.ts`.
  - `themeClient.ts` + `in-memory/themeAdapter.ts` terdaftar di `ServiceRegistry`.
  - `themeStore` memisahkan **applied state** dan **draft state** (`isDirty`), mendukung mode `System` reaktif via `matchMedia('(prefers-color-scheme: dark)')`, dan menyinkronkan atribut `data-theme`, `data-mountain-backdrop`, `data-reduce-transparency`, serta `data-reduce-motion` ke `document.documentElement`.
- **UI Settings, Appearance & Theme Studio (`src/features/settings/`, `src/features/theme-studio/`):**
  - Shell `SettingsView` (`#/settings`) dengan 8 tab (`General`, `Appearance`, `Theme Studio`, `Orbit Bar`, `Desktop Customization`, `Widget Center`, `Notifications`, `About ORBIT`).
  - `AppearanceTab`: pintasan `Theme Studio` dan toggle `Mountain backdrop`, `Reduce transparency`, `Reduce motion`.
  - `ThemeStudioTab`: mode segmented control, grid preset 3x2 (`PresetThumbnail` SVG ringan tanpa aset eksternal), 8 swatch accent + custom picker, accordion `Advanced colors` (5 sub-tab token, triplet RGB, reset per token, `Restore default colors`), sticky `Live preview` terisolasi (`Dashboard`, `Focus`, `Music`), accordion `Accessibility` (6 rasio kontras WCAG live + toggle tersinkron), `Save as...`, `My themes >`, `Reset`, dan `Apply theme`.
  - `MountainBackdrop` SVG/gradient semantik ringan di `AppShell`, aturan global `data-reduce-transparency` / `data-reduce-motion` / `data-mountain-backdrop` di `global.css`, dan `MotionConfig` mengikuti `reduceMotion`.

### Phase 8 Tahap 2: Modul Habits (`7d2bc1d`)
- **Backend, SQLite `v11` & IPC (`src-tauri/src/db/habits.rs`, `habits_commands.rs`):**
  - Migrasi non-destruktif `v10 -> v11` (`011_habits_and_logs`) dengan backup pre-migrasi otomatis: menambah tabel `STRICT` `habits` (`color_token` `'blue' | 'purple' | 'green' | 'amber' | 'rose' | 'cyan'`, `schedule_days` ISO `1..7`, indeks `idx_habits_sort`) dan `habit_logs` (`PRIMARY KEY (habit_id, log_date)`, `ON DELETE CASCADE`, indeks `idx_habit_logs_log_date`).
  - IPC terdaftar di `lib.rs`: `get_habits_overview`, `create_habit`, `update_habit`, `delete_habit`, dan `toggle_habit_log`.
  - Perhitungan `current_streak` berbasis hari terjadwal dan mempertahankan streak hingga hari terjadwal terakhir bila hari ini belum dicentang; `week_percent` dihitung atas slot terjadwal yang sudah berjalan (`<= today_date`).
- **Store & UI (`src/stores/habitsStore.ts`, `src/features/habits/`):**
  - `habitsStore` mendukung pembaruan optimistik saat toggle log harian dengan rollback otomatis bila gagal.
  - `HabitsView` (`#/habits`, grup `core`), `HabitsSummaryBar` (ring SVG hari ini, `Completed`/`Remaining`, 7 bar horizontal `Mon`..`Sun`), `HabitCard` (toggle `Done`/`Complete`, edit, jadwal ringkas, streak, 7 bulatan log mingguan interaktif), dan `HabitFormModal` (tambah/edit/hapus dengan konfirmasi inline, `Escape`, focus restore).
  - Kepatuhan visual: 0 warna hex hardcoded di komponen Habits baru, tanpa `backdrop-filter: blur()`.

### Phase 8 Tahap 1: Modul Focus (`12c7e49`)
- **Backend, SQLite `v10` & IPC (`src-tauri/src/db/focus.rs`, `focus_commands.rs`):**
  - Migrasi non-destruktif `v9 -> v10` (`010_focus_sessions_and_goal`) dengan backup pre-migrasi otomatis: menambah tabel `STRICT` `focus_sessions` (`linked_task_id` memakai `ON DELETE SET NULL`, indeks `idx_focus_sessions_started_at` dan `idx_focus_sessions_ended_at`), serta kolom `focus_daily_goal_minutes` pada `app_settings` (default `240`, `CHECK 15..720`).
  - IPC terdaftar di `lib.rs`: `record_focus_session`, `list_focus_sessions` (limit/offset + `LEFT JOIN tasks`), `delete_focus_session`, `get_focus_stats` (agregasi harian, 7 hari terakhir, perbandingan minggu sebelumnya, timezone lokal `tz_offset_minutes`), `get_focus_daily_goal`, dan `set_focus_daily_goal`.
- **Global Focus Timer Store & Orbit Bar Sync (`src/stores/focusStore.ts`):**
  - Berbasis timestamp nyata (`targetEndAtMs` dibanding `Date.now()`) agar countdown akurat lintas route maupun saat window di-minimize/di-throttle; tanpa `setInterval` saat idle.
  - Mendukung state `ready`, `running`, `paused`, `completed`, preset `25/45/60` menit, durasi `Custom` (`5..180` menit), auto-record sesi `completed` saat `00:00`, dan sinkronisasi real-time ke `OrbitBarCompact`, `OrbitBarExpanded`, serta `OrbitBarView`.
- **UI Modul Focus (`src/features/focus/`):**
  - `FocusView` (route `#/focus`, grup `core`), `FocusTimerCard` (ring SVG 60 tick marks dengan token aksen biru-ungu / amber paused / hijau completed, `Session title`, dropdown `Linked task` untuk task aktif), `FocusMusicCard` (terhubung ke `usePlaybackStore` tanpa subscribe `positionMs`), `FocusStatsPanel` (`Today's progress` + `Edit goal`, `Weekly activity` 7 hari, `Recent sessions`), dan `FocusHistoryModal` (paginated, `Escape` + focus restore, hapus sesi).
  - Kepatuhan visual: 0 warna hex hardcoded di komponen Focus baru, tanpa `backdrop-filter: blur()`.

### Recent Updates / Polish: Unified Search & Player UX (`b8cc127`)
- **Unified Search, Filter Chips & `RECENT SEARCHES`:** Menghapus toggle `Local | YouTube Music` di samping input `MusicSearchBar`; menggabungkan pencarian paralel **Local Library** (debounce `150 ms`, prioritas atas) dan **YouTube Music** (debounce `400 ms`, langsung pada `Enter`) dengan guard *request ID* anti *race condition*, isolasi error + tombol **Retry** khusus seksi YouTube, filter sumber (`All` | `Local` | `YouTube Music`), filter chips kategori horizontal (`All`, `Songs`, `Albums`, `Artists`, `Genres`, `Playlists`), serta **`RECENT SEARCHES`** (maks 8 entri di `localStorage` `orbit.music.recentSearches`, tanpa migrasi SQLite). Klik track lokal/YouTube mengirim `source_id` kanonik yang benar ke `PlaybackCoordinator`.
- **Pembersihan Label Status Playback:** Menghapus teks `Playing` / `Now Playing` / `Paused` / `Stopped` beserta separator `·` dari baris/kartu lagu (`TrackRow`, `MusicHomeView`, `MusicLibraryView`, `MusicPlaylistsView`, `MusicQueueView`, `MusicLyricsView`, `UnifiedSearchResults`) dan `PersistentPlayerBar`, dengan mempertahankan aksen aktif yang tenang, `aria-current`, dan status lewat tombol Play/Pause serta `aria-label`.
- **Smooth Real-Time Volume Slider:** Menambahkan hook `src/hooks/useVolumeSlider.ts` + `.orbit-volume-slider` di `src/styles/global.css` untuk `PersistentPlayerBar` dan `OrbitBarExpanded`. Saat *dragging*, posisi *thumb*/fill/`%` diperbarui instan secara optimis, audio live dikirim lewat `audio.setVolume` ter-*throttle* (`45 ms`) tanpa menulis SQLite, echo backend diabaikan (`isDraggingVolume`), dan preferensi disimpan sekali saat dilepas/blur (`commitVolume`). Memperbaiki bug di mana `audio.volume` tidak ikut diperbarui pada sumber `youtube_music` sambil menjaga isolasi volume sumber non-aktif.
- **Sinkronisasi Indikator Overlay:** Memusatkan state `listeningStatsOpen` & `searchOpen` di `useMusicLibraryStore` bersama `browseTarget` YouTube. Saat overlay terbuka, sorotan aktif `MusicSubNav` serta tombol **Lyrics**/**Queue** di `PersistentPlayerBar` otomatis padam, dan mengklik **Lyrics**/**Queue** langsung menutup overlay lalu membuka view terkait dalam sekali klik.

---

## 3. Aturan Arsitektur & Keputusan Penting yang Sudah Dikunci

- **Single main window & iGPU-friendly:** Tanpa jendela WebView2 sekunder; token CSS semantik saja (`src/styles/`), tanpa warna hex hardcoded, **tanpa `backdrop-filter: blur()`**.
- **Catatan `cn()`:** `src/utils/cn.ts` adalah string joiner ringan tanpa `tailwind-merge`. Untuk tombol toggle yang override warna aktif/background, gunakan `<button type="button">` native agar class `Button variant="ghost"` tidak menang di cascade Tailwind v4.
- **Repository boundary:** UI mengakses backend lewat `ServiceRegistry` (`src/services/`) dengan adapter SQLite IPC dan `in-memory`.
- **SQLite terkunci di `v15`:** WAL mode, `PRAGMA foreign_keys = ON` per koneksi, backup otomatis pre-migrasi ke `<app_data_dir>/backups/`, SQL 100% berparameter. Migrasi `v7 → v8` menambah `'youtube_music'`, mendeprecate `'spotify'`, menambah `music_external_tracks` & `music_youtube_settings` tanpa menyimpan URL `*.googlevideo.com` maupun path `stream_cache/`. Migrasi `v8 → v9` menambah `music_listening_events` (`ON DELETE SET NULL` + snapshot metadata agar statistik tahan hapus track, `CHECK` melarang URL stream). Migrasi `v9 → v10` menambah tabel `STRICT` `focus_sessions` (`linked_task_id` `ON DELETE SET NULL`, indeks `started_at`/`ended_at`) serta `app_settings.focus_daily_goal_minutes` (default `240`). Migrasi `v10 → v11` menambah tabel `STRICT` `habits` dan `habit_logs` (`ON DELETE CASCADE`, indeks `log_date`). Migrasi `v11 -> v12` menambah tabel `STRICT` `custom_themes` (`idx_custom_themes_updated_at`) serta memperluas `app_settings` dengan `theme_mode` (`'dark' | 'light' | 'system'`), `accent_color_override`, `token_overrides_json`, `mountain_backdrop`, `reduce_transparency`, dan `reduce_motion`. Migrasi `v12 -> v13` menambah tabel `STRICT` berbaris tunggal `orbit_bar_settings` (`id = 1`, `config_json`, `updated_at`). Migrasi `v13 -> v14` menambah tabel `STRICT` berbaris tunggal `desktop_customization_settings` (`id = 1`, `cursor_config_json`, `singularity_config_json`, `general_config_json`, `notifications_config_json`, `updated_at`). Migrasi `v14 -> v15` menambah tabel `STRICT` berbaris tunggal `widget_center_settings` (`id = 1`, `config_json`, `updated_at`). Path produksi: `%APPDATA%\com.orbit.desktop\orbit.db` (isolasi QA memakai Tauri CLI `--config` dengan `identifier` terpisah).
- **Constraint `music_view_preferences` tidak diubah:** `'lyrics'` hanya di frontend `MusicViewKey`.
- **Lyrics & Provider:** Presedensi lokal `user file > sidecar (.lrc/.ttml/.txt) > embedded read-only (lofty)`. Provider online `LRCLIB` aktif (cancellable `curl.exe`, HTTPS-only allowlist, `--resolve` DNS pinning, `Retry-After`) dengan auto-fetch 1×/track/sesi di `MusicLyricsView` + fallback manual saat gagal/offline; `LRC.red` *deferred*, `Spotify` digantikan oleh `YouTube Music`. Fallback wajib: `"Lagu instrumental atau lirik tidak tersedia."`

---

## 4. Masalah Diketahui & TODO Terdekat

### Status Tes Terakhir (Commit `8fdfee3`)
- `git diff --check`: **PASS** (`0`)
- `npm run typecheck`: **PASS** (`0` di `app`, `node`, `test`)
- `$env:CI=''; npm test`: **PASS: 37/37 file, 200/200 tests** *(termasuk `tests/widgetCenter.test.ts`: 7 tests, `tests/desktopCustomization.test.ts`: 6 tests, `tests/systemMonitor.test.ts`: 7 tests, `tests/orbitBarSettings.test.ts`: 8 tests, `tests/themeStudio.test.ts`: 7 tests, `tests/habits.test.ts`: 4 tests, `tests/focus.test.ts`: 6 tests, `tests/unifiedSearch.test.ts`: 14 tests, `tests/listeningStats.test.ts`: 8 tests & `tests/youtubeClient.test.ts`: 12 tests)*
- `npm run build`: **PASS** (`3.58s`)
- `cargo test --manifest-path src-tauri/Cargo.toml`: **PASS: 111/111 tests** *(20 suite integrasi termasuk `widget_center_tests.rs`: 4 tests, `desktop_customization_tests.rs`: 4 tests, `system_monitor_tests.rs`: 7 tests, `orbit_bar_tests.rs`: 4 tests, `themes_tests.rs`: 3 tests, `habits_tests.rs`: 4 tests dan `focus_tests.rs`: 3 tests, 0 failed, 1 ignored live test)*

### TODO Terdekat
1. **Phase 14: Final Polish & Release (fase penutup):** perbaikan minor terkumpul, audit konsistensi UI/UX lintas halaman, dan verifikasi production build `npm run tauri build`.
2. **Manual QA akhir / regression sebelum rilis:**
   - Phase 13 (Widget Center, `8fdfee3`), Phase 12 (Desktop Customization & Settings Completion, `3274b02`), Phase 11 (System Monitor, `c01c60b`), Phase 10 (Orbit Bar Settings, `0d376eb`), Phase 9 (Theme Studio & Appearance, `53d6a3b`), Phase 8 Tahap 1 (Focus, `12c7e49`), Phase 8 Tahap 2 (Habits, `7d2bc1d`), YouTube Music (`86492f0`, `6d5ce1e`, `083d194`), dan Listening Stats + Share Card (`edccd58`, `f0a7c25`) sudah diuji manual di `npm run tauri dev`.
   - Selesaikan daftar deferred manual QA Phase 7 & Post-P7 bila ada sebelum rilis (Pointer Events DnD Queue & Playlist, 4 metode input Lyrics Editor, dark/light theme, `Escape` / focus restore / guard unsaved draft, persistensi lirik & volume/mute round-trip setelah restart).
3. **Migrasi database produksi lokal:** `%APPDATA%\com.orbit.desktop\orbit.db` yang masih di `v6`..`v14` akan membuat backup otomatis lalu migrasi aman ke `v15` pada peluncuran pertama build terbaru *(teruji idempotent di unit/integration test)*.
4. **Push manual & sinkronisasi docs:** Jalankan `git push` secara manual setelah ditinjau. `docs/development-roadmap.md` masih menandai Phase 6–7 sebagai *Planned* (opsional diperbarui dalam commit docs terpisah).

### Keterbatasan yang Diketahui
- **Vitest `CI=1` quirk:** Di environment dengan `CI=1`, Vitest `5.1.2` gagal dengan `reading 'config'`. Selalu jalankan dengan `$env:CI=''; npm test` di PowerShell.
- **Ukuran bundle utama:** Warning Vite pre-existing pada `dist/assets/index-*.js` (`856.19 kB` > `500 kB`).
- **Pre-existing `rustfmt` diff:** Beberapa file Phase 5–6 (`migrations.rs`, `media.rs`, `image.rs`, `remote.rs`, `service.rs`) memiliki diff formatting lama; jalankan `rustfmt --check` hanya pada file yang diubah.
- **`tauri-plugin-dialog` belum terpasang:** Pemilihan file lirik & artwork memakai `<input type="file">` + `FileReader` tanpa menambah izin filesystem.
- **Git push manual:** Jangan pernah menjalankan `git push` otomatis; commit hanya setelah konfirmasi eksplisit (`"approve dan lanjut"`).
