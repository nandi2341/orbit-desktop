# ORBIT — Technical Handoff

> **Updated:** 2026-12-30 | **Branch:** `main...origin/main` | **HEAD:** `e674395` *(sebelum commit docs ini)*
> **Tagline:** Everything you need, within your orbit. — Local-first Windows 10 productivity desktop app.

---

## 1. Tech Stack & Struktur Folder Utama

### Tech Stack (Pinned di repo)
- **Desktop shell:** Tauri `2.13` (`withGlobalTauri: false`, single main window, strict CSP, `capabilities` minimal)
- **Backend:** Rust (edition 2021), SQLite via `rusqlite 0.44` (`bundled`, `backup`, `cache`), `serde`/`serde_json`, `time 0.3`, `uuid 1.29`, `sha2 0.11.3`
- **Audio & Media (Native):** `symphonia 0.6.1` (`mp3`, `aac`, `alac`, `flac`, `vorbis`, `pcm`, `wav`, `ogg`, `isomp4`), `symphonia-opus 0.1.3`, `cpal 0.18.2`, `lofty 0.26.0`, `roxmltree 0.21.3` (TTML, `default-features = false`), `notify 9.0.1` + `notify-debouncer-full 0.8.0`, `walkdir 2.5.1`
- **Frontend:** React `19.3.1`, TypeScript `~5.9.3`, Vite `8.4.5`, Tailwind CSS `v4.3.5`, Zustand `5.1.1`, Motion `15.0.3`, Lucide React `1.94.0`, `@fontsource/inter 5.3.2` (self-hosted, tanpa CDN)
- **Testing:** `cargo test` (Rust unit/integration) & Vitest `5.1.2` (Node environment, tanpa `jsdom`)
- **Target hardware:** Windows 10 Pro (i5-6440HQ, Intel HD Graphics 530, **7.89 GB RAM**, 256 GB SSD)

### Struktur Folder Utama
```text
ORBIT/
├─ src/                          # Frontend React + TypeScript
│  ├─ app/                       # App.tsx, hash-synced routing (routes.ts)
│  ├─ components/                # UI primitives & layout (AppShell, Sidebar, TopBar)
│  ├─ features/                  # Module views: dashboard, orbit-bar, notes, tasks, calendar, music
│  ├─ hooks/                     # useLyricsSync.ts, usePlaybackShortcuts.ts, usePointerReorder.ts
│  ├─ services/                  # Typed IPC clients, ServiceRegistry, in-memory/ adapters
│  ├─ stores/                    # Zustand stores (app, theme, notes, tasks, calendar, musicLibrary, playback, lyrics)
│  ├─ styles/                    # Global CSS Custom Properties (tokens.css, themes.css)
│  ├─ types/                     # Shared TypeScript domain contracts
│  └─ utils/                     # cn.ts, volumePrefs.ts
├─ src-tauri/src/                # Backend Rust + Native Services
│  ├─ audio/                     # Audio actor, CPAL output, lock-free PCM ring buffer, decoder/resampler
│  ├─ db/                        # Database manager, WAL/backup, migrations (v1..v7), domain repositories
│  ├─ lyrics/                    # Models, plain/LRC/ELRC/TTML parsers, embedded/sidecar, HTTP/LRCLIB coordinator
│  ├─ media/                     # Metadata & artwork extraction, LRU artwork cache (playlist-pinned), remote SSRF checks
│  ├─ scanner/                   # Library scanner, content sniffing, duplicate detection, file watcher
│  └─ *_commands.rs              # Typed Tauri IPC command handlers (didaftarkan di lib.rs)
├─ src-tauri/tests/              # 10 suite integrasi Rust (69 tests)
├─ tests/                        # 27 file Vitest (121 tests)
├─ docs/                         # Arsitektur, database-schema, design-system, roadmap, ORBIT_HANDOFF.md
└─ design/reference/             # Referensi visual .jpg per modul (01-dashboard..06-music)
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
| **Phase 8** | Productivity Suite (Focus & Habits) | **Belum dimulai** | Membutuhkan referensi desain & otorisasi eksplisit |
| **Phase 9** | Theme Studio | **Belum dimulai** | Backend `themes` table & IPC sudah siap dari Phase 5 |
| **Phase 10–12** | Cursor Studio / Singularity, Windows Integration, Optimasi & Final QA | **Belum dimulai** | System Monitor (`#/system`) & Floating Widgets (`#/widgets`) masih placeholder |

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

---

## 3. Aturan Arsitektur & Keputusan Penting yang Sudah Dikunci

- **Single main window & iGPU-friendly:** Tanpa jendela WebView2 sekunder; token CSS semantik saja (`src/styles/`), tanpa warna hex hardcoded, **tanpa `backdrop-filter: blur()`**.
- **Catatan `cn()`:** `src/utils/cn.ts` adalah string joiner ringan tanpa `tailwind-merge`. Untuk tombol toggle yang override warna aktif/background, gunakan `<button type="button">` native agar class `Button variant="ghost"` tidak menang di cascade Tailwind v4.
- **Repository boundary:** UI mengakses backend lewat `ServiceRegistry` (`src/services/`) dengan adapter SQLite IPC dan `in-memory`.
- **SQLite terkunci di `v7`:** WAL mode, `PRAGMA foreign_keys = ON` per koneksi, backup otomatis pre-migrasi ke `<app_data_dir>/backups/`, SQL 100% berparameter. Path produksi: `%APPDATA%\com.orbit.desktop\orbit.db` (isolasi QA memakai Tauri CLI `--config` dengan `identifier` terpisah).
- **Constraint `music_view_preferences` tidak diubah:** `'lyrics'` hanya di frontend `MusicViewKey`.
- **Lyrics & Provider:** Presedensi lokal `user file > sidecar (.lrc/.ttml/.txt) > embedded read-only (lofty)`. Provider online manual/opt-in saja: `LRCLIB` aktif (cancellable `curl.exe`, HTTPS-only allowlist, `--resolve` DNS pinning, `Retry-After`), `LRC.red` *deferred*, `Spotify` *unsupported*. Fallback wajib: `"Lagu instrumental atau lirik tidak tersedia."`

---

## 4. Masalah Diketahui & TODO Terdekat

### Status Tes Terakhir (Commit `e674395`)
- `git diff --check`: **PASS** (`0`)
- `npm run typecheck`: **PASS** (`0` di `app`, `node`, `test`)
- `$env:CI=''; npm test`: **PASS — 27/27 file, 121/121 tests** *(termasuk `volumePersistence.test.ts`)*
- `npm run build`: **PASS** (`1.84s`; `MusicLyricsView` terpisah `54.88 kB` / gzip `13.40 kB`)
- `cargo test --manifest-path src-tauri/Cargo.toml`: **PASS — 69/69 tests** *(baseline dari `f95dee4`; tidak ada perubahan `src-tauri/` di `e674395`)*

### TODO Terdekat
1. **Manual QA akhir di native Windows WebView2 (sebelum rilis):**
   - Uji interaktif seluruh fitur `f95dee4` & `e674395` (Pointer Events DnD Queue & Playlist, indikator aktif Lyrics/Queue, hyperlink judul/artis & menu `⋮` ke atas di `PersistentPlayerBar`, klik kartu album / label album `TrackRow` & sortir terpersisten `orbit.music.artistDetailSort` di detail Artist, `ArtworkLightbox`, custom playlist artwork & auto-collage 2×2, menu `⋮` & `Add to playlist`, font zoom popover + `Ctrl+Scroll`, shortcut keyboard, dan persistensi volume/mute setelah restart).
   - Selesaikan daftar deferred manual QA Phase 7 (4 metode input Lyrics Editor, dark/light theme, `Escape` / focus restore / guard unsaved draft, persistensi lirik round-trip).
2. **Database produksi lokal masih di `v6`:** `%APPDATA%\com.orbit.desktop\orbit.db` belum dimigrasi saat QA M.7.6; peluncuran pertama build terbaru akan membuat backup otomatis lalu migrasi ke `v7` *(sudah teruji sukses & idempotent di copy terisolasi)*.
3. **Sinkronisasi dokumentasi (opsional):** `docs/development-roadmap.md` masih menandai Phase 6–7 sebagai *Planned*; perbarui dalam commit docs terpisah bila diperlukan.

### Keterbatasan yang Diketahui
- **Vitest `CI=1` quirk:** Di environment dengan `CI=1`, Vitest `5.1.2` gagal dengan `reading 'config'`. Selalu jalankan dengan `$env:CI=''; npm test` di PowerShell.
- **Ukuran bundle utama:** Warning Vite pre-existing pada `dist/assets/index-*.js` (`856.19 kB` > `500 kB`).
- **Pre-existing `rustfmt` diff:** Beberapa file Phase 5–6 (`migrations.rs`, `media.rs`, `image.rs`, `remote.rs`, `service.rs`) memiliki diff formatting lama; jalankan `rustfmt --check` hanya pada file yang diubah.
- **`tauri-plugin-dialog` belum terpasang:** Pemilihan file lirik & artwork memakai `<input type="file">` + `FileReader` tanpa menambah izin filesystem.
- **Git push manual:** Jangan pernah menjalankan `git push` otomatis; commit hanya setelah konfirmasi eksplisit (`"approve dan lanjut"`).
