# Product Requirements Document (PRD) — AlbionHub: Economy Suite

- **Product Name:** AlbionHub — Economy Suite
- **Production URL:** `https://albionhub.qwerty.ai.id`
- **Repository:** `https://github.com/nabilkhoerulrjl/albionhub.git` (Primary branch: `master`)
- **Maintainer:** Teras Tangkas (`https://terastangkastech.my.id/`)
- **Document Status:** Updated — v1.0 Live in Production (Gold Market MVP + Multi-User Auth + Windows OCR Watcher v1.5 + Jenkins Multibranch CI/CD)
- **Last Updated:** 2026-12-27

---

## 1. Executive Summary & Problem Statement

Pemain Albion Online yang aktif berinvestasi dan melakukan trading **Gold** menghadapi 3 kendala utama di dalam game:
1. **Riwayat grafik di dalam game terbatas maksimal 4 minggu (28 hari)** — menyulitkan analisis tren jangka menengah dan panjang (3M, 6M, 1Y, ALL).
2. **Harus selalu membuka game** untuk mengecek pergerakan harga Gold, spread beli/jual, dan menentukan momen masuk (*buy dip*) atau keluar (*take profit*).
3. **Tidak ada pencatatan portofolio & notifikasi otomatis** — pemain sulit melacak modal rata-rata (*Avg Entry*), *Unrealized/Realized P/L*, maupun mendapatkan peringatan ketika harga Gold menyentuh target tertentu saat sedang sibuk (kuliah/kerja).

**AlbionHub — Economy Suite** hadir sebagai aplikasi web companion bergaya *Stockbit* yang menyediakan data historis Gold jangka panjang (> 1 tahun), grafik interaktif, kalkulator P/L, jurnal trading pribadi, notifikasi target harga 24/7 (Browser + Discord Webhook), serta sinkronisasi saldo Gold & Silver pribadi secara otomatis dan aman (ToS-safe) via Windows Built-in OCR Watcher.

---

## 2. Target Users & Scope

### 2.1 Target Users
- **Primary:** Pemilik aplikasi (personal trading & investasi Gold di Albion Online server **Asia / East**).
- **Secondary:** Pemain Albion Online lain (multi-user siap publik) di server **Asia (East)**, **Americas (West)**, dan **Europe**.

### 2.2 Scope — Phase 1 (Live / Done)
- **Gold Market Dashboard** (Stockbit-style) untuk 3 server (default: `Asia (East)`).
- **Interactive Charting** (TradingView Lightweight Charts v4): Baseline (default), Candlestick, Area; Range `1D` (default) hingga `ALL`; SMA `7D`, `14D`, `30D`.
- **Historical Data Archiving** dari Albion Online Data Project (AODP) ke SQLite lokal (1-year backfill + smart top-of-hour polling + real-time SSE).
- **Trading Tools:** Profit & Loss Calculator, My Gold Trade Journal, dan Price Alerts (Browser + Discord Webhook).
- **Multi-User Authentication & Security:** Local Register/Login + Google SSO (OAuth 2.0), dedicated `/login` & `/register` pages, per-user data isolation.
- **Windows OCR Auto Screen Watcher (v1.5):** 1-click personalized `.zip` download dari web untuk auto-sync saldo Gold, Silver, dan Spread in-game secara pasif (ToS-safe).
- **Docker & Jenkins Multibranch CI/CD:** Multi-environment deployment di 1 VPS (Host Nginx + Certbot HTTPS).

### 2.3 Future Roadmap (Planned — Sidebar Ready as `Soon`)
- **Phase 2 — Market Items:** Price checker & arbitrage antar Royal Cities / Caerleon.
- **Phase 3 — Refining Calculator:** Profitabilitas refining resource per kota dengan bonus Return Rate & Focus.
- **Phase 4 — Crafting Calculator:** Kalkulasi biaya material, journal, dan estimasi margin crafting.
- **Phase 5 — Black Market & Transport:** Analisis peluang flip & transport ke Caerleon Black Market.

---

## 3. Functional Requirements (Implemented)

### 3.1 Gold Ticker Header & Market Zone
- Menampilkan **Harga Utama** (*Hourly Average Trade Price* dari AODP) yang **100% sinkron 1:1 dengan titik ujung kanan chart**, lengkap dengan badge `Avg Trade Price` + tooltip penjelasan.
- Menampilkan estimasi **Buy Gold (Ask) `AUTO`** dan **Sell Gold (Bid) `AUTO`** yang dihitung otomatis dari `AODP Price ± ½ calibrated spread %`.
- Menampilkan badge **Market Zone** terhadap **SMA 30D**:
  - `Buy Zone` (harga ≤ -2% di bawah SMA 30D)
  - `Neutral` (dalam rentang ±2%)
  - `Take-Profit Zone` (harga ≥ +2% di atas SMA 30D)
- Menampilkan statistik periode (`Open`, `High`, `Low`, `Spread`) dan strip **My Wallet** pribadi (`Gold`, `Silver`, `Total Net Worth` dalam Silver).
- Responsif penuh di resolusi `1080p`, `1366x720` (1 baris rapi sejajar), tablet, dan mobile.

### 3.2 Interactive Gold Chart (Stockbit-Style)
- **3 Tipe Chart:**
  1. `Baseline` (**Default**) — area hijau di atas harga pembukaan periode (*Base Price*), merah di bawahnya.
  2. `Candle` — OHLC candlestick sesuai interval (`1H`, `4H`, `1D`, `1W`).
  3. `Area` — grafik area klasik.
- **Timeframe Range:** `1D` (**Default**), `1W`, `1M`, `3M`, `6M`, `1Y`, `ALL` (zoom & pan interaktif).
- **Indikator Moving Average:** `SMA 7D`, `SMA 14D`, `SMA 30D` (dihitung dari seluruh riwayat harian sehingga tetap akurat meskipun melihat range `1Y` / `ALL`).
- **Target Lines:** Garis putus-putus horizontal otomatis untuk setiap **Price Alert** aktif milik user.

### 3.3 Trading & Investment Tools
1. **Profit & Loss Calculator:**
   - Input `Gold Amount`, `Buy Price`, `Spread Buffer (Silver)` (otomatis mengikuti spread pasar), dan `Target Sell` (dengan shortcut `+3%`, `+5%`, `+10%`).
   - Menghitung `Capital Required`, `Break-Even Sell`, `Estimated Net Profit / Loss`, dan `ROI %`.
   - Tombol 1-klik **`Log Buy to Journal`**.
2. **My Gold Trade Journal:**
   - Mencatat transaksi `BUY Gold` & `SELL Gold` lengkap dengan catatan opsional.
   - Menghitung otomatis `Holdings` (sisa Gold), `Avg Entry` (weighted average), `Unrealized P/L` (live mengikuti harga terkini), dan `Realized P/L`.
3. **Price Alerts:**
   - Kondisi `Buy Target (Price ≤)` dan `Sell Target (Price ≥)` dengan catatan opsional.
   - Mendukung **Browser Notification** (saat tab aktif) dan **Discord Webhook** (dieksekusi otomatis oleh server 24/7 meskipun PC/browser ditutup, URL webhook disimpan terenkripsi AES-256-GCM).
   - Fitur `Re-arm` (aktifkan kembali alert yang sudah terpicu) dan `Delete`.

### 3.4 Multi-User Authentication & Account Isolation
- **Dedicated Auth Pages:** `/login` dan `/register` full-screen bertema gelap dengan branding **AlbionHub — Economy Suite** dan emblem heksagon biru.
- **Auth Providers:**
  - **Local Account:** Email + Password (`scrypt` salted hash + `timingSafeEqual`).
  - **Google SSO (OAuth 2.0):** Login 1-klik via Google (`GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET` di `/etc/albionhub/env` VPS), menampilkan foto profil & nama akun di topbar.
- **Data Isolation:** Setiap user memiliki data **Wallet**, **Trade Journal**, **Price Alerts**, **API Key Watcher**, dan **SSE stream** (`wallet-update`, `alert-triggered`) yang terisolasi per `user_id`. Guest tetap dapat melihat chart publik, namun diarahkan ke `/login` untuk menyimpan data pribadi.

### 3.5 Windows OCR Auto Screen Watcher (v1.5 — ToS-Safe)
- **Prinsip Keamanan Game:** 100% pasif menggunakan **Windows Built-in OCR** (`Windows.Media.Ocr.OcrEngine`) — tanpa memory reading, tanpa DLL injection, tanpa modifikasi paket game.
- **1-Click Download:** Endpoint `GET /api/agent/download` menghasilkan file `.zip` personal (`albionhub-watcher.zip`) berisi `albionhub-watcher.ps1`, `start-watcher.bat`, dan `config.json` yang sudah terisi `url`, `apiKey` pribadi, dan `server`.
- **Cara Kerja:** Saat pemain membuka jendela **"Get Gold!"** di Albion Online, watcher melakukan 2-pass OCR:
  - **Pass 1:** Mendeteksi jendela `Gold Market`, jangkar `"You have:"` & `"Purchase Gold:"`, serta harga `Buy Gold` / `Sell Gold` in-game untuk kalibrasi Spread %.
  - **Pass 2 (Anchored Padded Crop):** Memotong kotak saldo secara presisi di antara `"You have:"` dan `"Purchase Gold:"` (melewati ikon koin di kiri + padding putih 32px), lalu memisahkan baris **Gold** (atas) dan **Silver** (bawah) berdasarkan koordinat `Y` — akurat untuk saldo `0 Gold` maupun Silver hingga puluhan juta (misal `9,299,150 Silver`).
- **Proteksi Data Chart:** Watcher **hanya** mengupdate `user_wallets` dan `server_calibration` (Spread %), tidak pernah menyuntikkan titik manual ke tabel `gold_prices` agar chart tetap 100% konsisten dengan AODP.
- **Integrasi Albion Data Client:** Modal `Wallet & Watcher` juga mencantumkan link opsional ke `albiondata-client` resmi agar pembaruan harga jam-an AODP selalu segar.

---

## 4. Technical Architecture & Stack

### 4.1 Stack
- **Frontend:** React 19 + TypeScript + Vite 6 + Bootstrap 5.3 (standarisasi tema **Metis v3.6.0** Dark/Light Zinc palette) + TradingView `lightweight-charts` v4.
- **Backend:** Node.js 24 LTS + Express + TypeScript.
- **Database:** Built-in `node:sqlite` (`DatabaseSync`, WAL mode) tersimpan di volume persisten `/app/data/albionhub.db`.
- **External Data Source:** Albion Online Data Project (`east.albion-online-data.com`, `west.albion-online-data.com`, `europe.albion-online-data.com`).
- **Desktop Companion:** PowerShell 5.1 + C# GDI+ + Windows Built-in WinRT OCR (`watcher/albionhub-watcher.ps1`, TLS 1.2 enabled).

### 4.2 Database Schema (`server/src/db/database.ts`)
| Table | Purpose |
| :--- | :--- |
| `users` | Akun lokal (`password_hash`) dan Google SSO (`google_id`, `avatar_url`). |
| `sessions` | Token sesi opaque (disimpan sebagai `sha256` hash), kedaluwarsa 14 hari. |
| `gold_prices` | Arsip harga Gold per jam dari AODP (`server`, `timestamp`, `price`). |
| `sync_state` | Status backfill & timestamp sinkronisasi terakhir per server. |
| `server_calibration` | Spread % terkalibrasi per server. |
| `user_wallets` | Saldo `gold_balance` & `silver_balance` per `(user_id, server)`. |
| `agent_tokens` | Personal API Key (`ah_...`) per user untuk Watcher (mendukung rotasi key). |
| `price_alerts` | Target harga per `(user_id, server)` dengan `webhook_url` terenkripsi AES-256-GCM. |
| `gold_trades` | Jurnal transaksi Buy/Sell Gold per `(user_id, server)`. |

### 4.3 Security Controls
- **Anti-XSS:** Strict `Content-Security-Policy` (CSP), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.
- **Session Security:** Cookie `HttpOnly`, `SameSite=Lax`, `Secure` (di balik HTTPS reverse proxy dengan `trust proxy = 1`).
- **Password & Secret Encryption:** `scrypt` per-user salt untuk password; **AES-256-GCM** untuk enkripsi Discord Webhook URL menggunakan `APP_SECRET`.
- **Rate Limiting:** Sliding-window IP rate limiter pada endpoint auth (`/api/auth/login`, `/api/auth/register`) untuk mencegah brute force.

---

## 5. Deployment & CI/CD Architecture

- **Containerization:** Single-container `Dockerfile` (`node:24-alpine`, build client + server + bundle `watcher/` ke `/app/watcher`, tanpa Nginx di dalam container).
- **Host Reverse Proxy:** Nginx berjalan di host Ubuntu VPS (`rizqi@VM-0-4-ubuntu`) dengan SSL Let's Encrypt (Certbot) untuk `https://albionhub.qwerty.ai.id`.
- **Secrets Management:** `/etc/albionhub/env` (`chmod 600`, di luar Git) memuat `PUBLIC_URL`, `APP_SECRET`, `GOOGLE_CLIENT_ID`, dan `GOOGLE_CLIENT_SECRET`.
- **Jenkins Multibranch Pipeline (`Jenkinsfile` + `deploy/deploy-container.sh`):**
  - `master` → Production (`albionhub-prod`, `127.0.0.1:8100`)
  - `feature/development` → Staging (`albionhub-staging`, `127.0.0.1:8101`)
  - `release/*` → Release Candidate (`albionhub-rc`, `127.0.0.1:8102`)
  - `feature/<name>` → Preview Environment terisolasi (`127.0.0.1:8110–8199`)

---

## 6. Verification & Quality Gates
- **Backend Automated Tests:** `cd server && npm test` (unit tests untuk `goldAggregator` & `security` — 9/9 passing).
- **Frontend Typecheck & Production Build:** `cd client && npm run build` (`tsc --noEmit && vite build`).
- **Watcher OCR Verification:** Diuji langsung terhadap 4 screenshot in-game nyata (mencakup kondisi `0 Gold / 9,299,150 Silver`, `271 Gold / 5,207,863 Silver`, `271 Gold / 201,231 Silver`, dan `271 Gold / 132,072 Silver`).
