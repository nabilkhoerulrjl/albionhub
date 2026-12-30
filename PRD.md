# Product Requirements Document (PRD) — AlbionHub: Economy Suite

- **Product Name:** AlbionHub — Economy Suite
- **Production URL:** `https://albionhub.qwerty.ai.id`
- **Repository:** `https://github.com/nabilkhoerulrjl/albionhub.git` (Primary branch: `master`)
- **Maintainer:** Teras Tangkas (`https://terastangkastech.my.id/`)
- **Document Status:** Updated — v1.2 Live in Production (Gold Market MVP Complete + Multi-User Auth + Per-User Discord Settings & Ping + Plan Buy/Simulate Sell Calculator + Watcher v2.0 Pixel Digit Matcher + Technical SEO + Jenkins CI/CD Discord Notif)
- **Last Updated:** 2026-12-30

---

## 1. Executive Summary & Problem Statement

Pemain Albion Online yang aktif berinvestasi dan melakukan trading **Gold** menghadapi 3 kendala utama di dalam game:
1. **Riwayat grafik di dalam game terbatas maksimal 4 minggu (28 hari)** — menyulitkan analisis tren jangka menengah dan panjang (3M, 6M, 1Y, ALL).
2. **Harus selalu membuka game** untuk mengecek pergerakan harga Gold, spread beli/jual, dan menentukan momen masuk (*buy dip*) atau keluar (*take profit*).
3. **Tidak ada pencatatan portofolio & notifikasi otomatis** — pemain sulit melacak modal rata-rata (*Avg Entry*), *Unrealized/Realized P/L*, maupun mendapatkan peringatan ketika harga Gold menyentuh target tertentu saat sedang sibuk (kuliah/kerja).

**AlbionHub — Economy Suite** hadir sebagai aplikasi web companion bergaya *Stockbit* yang menyediakan data historis Gold jangka panjang (> 1 tahun), grafik interaktif (`Avg | Buy | Sell`), kalkulator P/L berbasis harga Ask/Bid asli, jurnal trading pribadi dengan mode Edit aman, notifikasi target harga 24/7 (Browser + Per-User Discord Webhook), sinkronisasi saldo Gold & Silver otomatis (ToS-safe) via **Windows Watcher v2.0 (Pixel Digit Template Matcher)**, serta optimasi SEO penuh.

---

## 2. Target Users & Scope

### 2.1 Target Users
- **Primary:** Pemilik aplikasi (personal trading & investasi Gold di Albion Online server **Asia / East**).
- **Secondary:** Pemain Albion Online lain (multi-user siap publik) di server **Asia (East)**, **Americas (West)**, dan **Europe**.

### 2.2 Scope — Phase 1 (Live / Done)
- **Gold Market Dashboard** (Stockbit-style) untuk 3 server (default: `Asia (East)`).
- **Interactive Charting** (TradingView Lightweight Charts v4): `Baseline` (default), `Candle`, `Area`; switcher **`Avg | Buy | Sell`**; hover legend lengkap (`Avg`, `Buy ~...`, `Sell ~...`); Range `1D` (default) hingga `ALL`; SMA `7D`, `14D`, `30D`.
- **Historical Data Archiving** dari Albion Online Data Project (AODP) ke SQLite lokal (1-year backfill + smart top-of-hour polling + real-time SSE).
- **Trading Tools:** Profit & Loss Calculator (2 mode: **`Plan Buy`** & **`Simulate Sell`** terintegrasi Trade Journal), My Gold Trade Journal (Safe View/Edit mode + konfirmasi hapus), Price Alerts (Inline Edit + Per-User Discord Webhook Settings 1x setup + Mention/Ping User + Test button).
- **Multi-User Authentication & Security:** Local Register/Login + Google SSO (OAuth 2.0), dedicated `/login` & `/register` pages, per-user data isolation.
- **Windows Auto Screen Watcher (v2.0 — Plan B):** 1-click personalized `.zip` download dengan **Deterministic C# Pixel Digit Template Matcher (0–9)** + Windows Built-in OCR (100% gratis, offline, ToS-safe).
- **Technical & On-Page SEO:** Meta tags, Canonical, Open Graph (`1200x630` `og-image.png`), Twitter Card, JSON-LD (`WebApplication` + `FAQPage`), `/robots.txt`, `/sitemap.xml`, dan FAQ Accordion.
- **Docker & Jenkins Multibranch CI/CD:** Multi-environment deployment di 1 VPS (Host Nginx + Certbot HTTPS) + notifikasi build Discord informatif (prod vs stg-dev).

### 2.3 Future Roadmap (Planned — Sidebar Ready as `Soon` with Interactive Toast)
- **Phase 2 — Market Items:** Price checker & arbitrage antar Royal Cities / Caerleon.
- **Phase 3 — Refining Calculator:** Profitabilitas refining resource per kota dengan bonus Return Rate & Focus.
- **Phase 4 — Crafting Calculator:** Kalkulasi biaya material, journal, dan estimasi margin crafting.
- **Phase 5 — Black Market & Transport:** Analisis peluang flip & transport ke Caerleon Black Market.

---

## 3. Functional Requirements (Implemented)

### 3.1 Gold Ticker Header & Market Zone
- Menampilkan **Harga Utama** (*Hourly Average Trade Price* dari AODP) yang **100% sinkron 1:1 dengan titik ujung kanan chart**, lengkap dengan badge `Avg Trade Price` + tooltip penjelasan.
- Menampilkan estimasi **Buy Gold (Ask) `AUTO`** dan **Sell Gold (Bid) `AUTO`** yang dihitung otomatis dari `AODP Price ± ½ calibrated spread %`.
- Menampilkan badge **Market Zone** terhadap **SMA 30D** (`Buy Zone`, `Neutral`, `Take-Profit Zone`).
- Menampilkan statistik periode (`Open`, `High`, `Low`, `Spread`) dan strip **My Wallet** pribadi (`Gold`, `Silver`, `Net Worth` dalam Silver).
- Responsif penuh di resolusi `1080p`, `1366x720` (1 baris rapi sejajar), tablet, dan mobile, dengan kontras dark-mode tinggi (`#cbd5e1` / `#94a3b8`).

### 3.2 Interactive Gold Chart (Stockbit-Style)
- **3 Tipe Chart:** `Baseline` (**Default**), `Candle` (OHLC), `Area`.
- **Switcher Harga (`Avg | Buy | Sell`):** User dapat menggeser seluruh kurva & SMA ke estimasi `Buy (Ask)` atau `Sell (Bid)` sesuai spread terkalibrasi, tetap di baris toolbar atas bersama pemilih tipe chart.
- **Hover Legend Lengkap:** Setiap titik waktu yang di-hover menampilkan `Avg` (atau OHLC), persentase perubahan, serta estimasi `Buy ~...` dan `Sell ~...` secara bersamaan.
- **Timeframe Range & Interval:** `1D` (**Default**) s/d `ALL`; `Interval [1H 4H 1D 1W]` tampil rapi di baris kedua saat mode `Candle`/`Area`.
- **Indikator Moving Average:** `SMA 7D`, `SMA 14D`, `SMA 30D` (dihitung dari seluruh histori harian).
- **Target Lines:** Garis putus-putus horizontal otomatis untuk setiap **Price Alert** aktif milik user.

### 3.3 Trading & Investment Tools
1. **Profit & Loss Calculator (`Plan Buy` & `Simulate Sell`):**
   - **Tab `Plan Buy`:** Menggunakan **Buy Price (Ask)** asli (tombol **`Use Buy Ask`**) dan **Target Sell (Bid)** (shortcut `+3%`, `+5%`, `+10%`), plus kolom opsional **`Extra Slippage (Silver)`** (default `0`). Menghitung `Capital Required`, `Break-Even Sell`, `Estimated Net Profit / Loss`, `ROI %`, serta tombol 1-klik **`Log Buy (...) to Journal`**.
   - **Tab `Simulate Sell`:** Simulasi penjualan Gold yang sudah dimiliki dengan tombol **`Use My Holdings`** (otomatis mengisi jumlah `HOLDINGS` & `AVG ENTRY` dari Trade Journal) dan **`Use Sell Bid`**, menampilkan **`Silver Received`**, **`Original Cost`**, **`Realized Profit / Loss if Sold`** (`ROI %`), serta tombol 1-klik **`Log Sell (...) to Journal`**.
2. **My Gold Trade Journal:**
   - Mencatat transaksi `BUY Gold` & `SELL Gold` dengan tombol dinamis **`Fill Buy Ask`** / **`Fill Sell Bid`**.
   - Menghitung otomatis `Holdings`, `Avg Entry` (weighted average), `Unrealized P/L` (live), dan `Realized P/L`.
   - **Safe View / Edit Mode:** Default dalam *View Mode* bersih (tanpa tombol hapus yang rawan kepencet). Klik tombol **`Edit`** untuk masuk *Manage Mode* dengan **Edit inline** (`PATCH /api/gold/trades/:id`) dan **Konfirmasi Hapus inline (`Confirm / No`)**.
3. **Price Alerts & Per-User Discord Settings:**
   - **Per-User Discord Webhook Settings (1x Setup):** Tersimpan terenkripsi AES-256-GCM per akun — atur **Buy Alerts Webhook**, pilih switch **"Sell Alerts use the same Buy Webhook channel"** (default aktif) atau isi **Sell Alerts Webhook** terpisah, plus kolom opsional **`Ping / Mention User`** (mendukung Discord User ID 17–20 digit → otomatis `<@ID>`, `<@&RoleID>`, `@everyone`, atau `@here` dengan `allowed_mentions` agar HP/PC langsung bunyi ping), lengkap dengan tombol **`Test Buy` / `Test Sell`** dan **`Clear`**.
   - Form **`Add Alert`** ringkas tanpa perlu paste ulang URL Discord.
   - Mendukung **Browser Notification**, **Inline Edit Alert** (`PATCH /api/gold/alerts/:id`), **`Re-arm`**, dan **`Delete`**.

### 3.4 Multi-User Authentication & Account Isolation
- **Dedicated Auth Pages:** `/login` dan `/register` full-screen bertema gelap dengan branding **AlbionHub — Economy Suite** dan emblem heksagon biru.
- **Auth Providers:** Local Account (`scrypt` + `timingSafeEqual`) & **Google SSO (OAuth 2.0)**.
- **Data Isolation:** **Wallet**, **Trade Journal**, **Price Alerts**, **Discord Notification Settings**, **API Key Watcher**, dan **SSE stream** terisolasi per `user_id`.

### 3.5 Windows Auto Screen Watcher (v2.0 — Plan B Pixel Digit Matcher, ToS-Safe)
- **Prinsip Keamanan Game:** 100% pasif (hanya membaca piksel layar saat jendela `"Get Gold!"` terbuka) — tanpa memory reading, tanpa DLL injection, tanpa modifikasi paket game.
- **1-Click Download:** `GET /api/agent/download` menghasilkan `albionhub-watcher.zip` personal siap jalan (`albionhub-watcher.ps1`, `start-watcher.bat`, `config.json`).
- **Arsitektur 2-Pass Hybrid:**
  - **Pass 1 (Windows Built-in OCR):** Mendeteksi jendela `Gold Market`, jangkar `"You have:"` & `"Purchase Gold:"`, serta harga `Buy Gold` / `Sell Gold` in-game untuk kalibrasi Spread %.
  - **Pass 2 (Deterministic C# Pixel Digit Template Matcher — Plan B):** Pure C# `System.Drawing` (~4ms, 100% gratis & offline) dengan adaptive luminance thresholding, pemisahan karakter otomatis (mengabaikan koma `,`), dan pencocokan `12x16` normalized cosine similarity + aspect-ratio scoring terhadap 10 template font Albion (`0–9`). Terverifikasi **6/6 = 100% exact digit-by-digit** di resolusi `720p`/`1080p` dari `0 Gold` hingga `9,299,150 Silver`.
- **Proteksi Data Chart:** Watcher hanya memperbarui `user_wallets` dan `server_calibration` (Spread %), tidak pernah menyuntikkan titik manual ke `gold_prices`.

### 3.6 Technical & On-Page SEO
- **Meta & Social Embed:** Title, Meta Description, `robots: index, follow`, Canonical `https://albionhub.qwerty.ai.id/`, SVG favicon, Open Graph (`1200x630` `og-image.png`), dan Twitter Card.
- **Structured Data (JSON-LD):** Schema `WebApplication` dan `FAQPage` sinkron dengan section **Albion Online Gold Market Guide & FAQ** (collapsible accordion di bawah dashboard).
- **Static SEO Routes:** `/robots.txt` (`Content-Type: text/plain`) dan `/sitemap.xml` (`Content-Type: application/xml`) dilayani langsung sebelum SPA fallback.

---

## 4. Technical Architecture & Stack

### 4.1 Stack
- **Frontend:** React 19 + TypeScript + Vite 6 + Bootstrap 5.3 (**Metis v3.6.0** Dark/Light Zinc palette) + TradingView `lightweight-charts` v4.
- **Backend:** Node.js 24 LTS + Express + TypeScript.
- **Database:** Built-in `node:sqlite` (`DatabaseSync`, WAL mode) di volume persisten `/app/data/albionhub.db`.
- **External Data Source:** Albion Online Data Project (`east`, `west`, `europe`).
- **Desktop Companion:** PowerShell 5.1 + C# GDI+ Pixel Digit Template Matcher + Windows Built-in WinRT OCR (`watcher/albionhub-watcher.ps1`, TLS 1.2 enabled).

### 4.2 Database Schema (`server/src/db/database.ts`)
| Table | Purpose |
| :--- | :--- |
| `users` | Akun lokal (`password_hash`) dan Google SSO (`google_id`, `avatar_url`). |
| `sessions` | Token sesi opaque (`sha256` hash), kedaluwarsa 30 hari. |
| `gold_prices` | Arsip harga Gold per jam murni dari AODP (`server`, `timestamp`, `price`). |
| `sync_state` | Status backfill & timestamp sinkronisasi terakhir per server. |
| `server_calibration` | Spread % terkalibrasi per `(user_id, server)`. |
| `user_wallets` | Saldo `gold_balance` & `silver_balance` per `(user_id, server)`. |
| `agent_tokens` | Personal API Key (`ah_...`) per user untuk Watcher (mendukung rotasi key). |
| `user_notification_settings` | Pengaturan Discord Webhook per user (`buy_webhook_url`, `sell_same_as_buy`, `sell_webhook_url` terenkripsi AES-256-GCM, dan `discord_mention`). |
| `price_alerts` | Target harga per `(user_id, server)` + dukungan legacy per-alert encrypted webhook. |
| `gold_trades` | Jurnal transaksi Buy/Sell Gold per `(user_id, server)`. |

### 4.3 Security Controls
- **Anti-XSS:** Strict `Content-Security-Policy` (CSP), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.
- **Session Security:** Cookie `HttpOnly`, `SameSite=Lax`, `Secure` (`trust proxy = 1`).
- **Password & Secret Encryption:** `scrypt` per-user salt untuk password; **AES-256-GCM** untuk enkripsi semua Discord Webhook URL menggunakan `APP_SECRET`.
- **Rate Limiting:** Sliding-window IP rate limiter pada endpoint auth.

---

## 5. Deployment & CI/CD Architecture

- **Containerization:** Single-container `Dockerfile` (`node:24-alpine`, `npm ci --ignore-scripts` pada server stages anti `ETXTBSY`, bundle `watcher/` ke `/app/watcher`, tanpa Nginx di dalam container).
- **Host Reverse Proxy:** Nginx di host Ubuntu VPS (`rizqi@VM-0-4-ubuntu`) + SSL Let's Encrypt (Certbot) untuk `https://albionhub.qwerty.ai.id`.
- **Secrets Management:** `/etc/albionhub/env` (`chmod 600`, di luar Git) memuat `PUBLIC_URL`, `APP_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
- **Jenkins Multibranch Pipeline (`Jenkinsfile` + `deploy/deploy-container.sh`):**
  - `master` → Production (`albionhub-prod`, `127.0.0.1:8100`)
  - `feature/development` → Staging (`albionhub-staging`, `127.0.0.1:8101`)
  - `release/*` → Release Candidate (`albionhub-rc`, `127.0.0.1:8102`)
  - `feature/<name>` → Preview Environment terisolasi (`127.0.0.1:8110–8199`)
  - **Discord CI/CD Notifications (`post { always }`):** Otomatis kirim laporan build (Status, Env, Branch, Commit ID + Message + Author, top 5 files changed, App URL, Durasi, Waktu WIB, dan link Console Log `https://jenkins.qwerty.ai.id`) ke `discord-webhook-prod` (`main`/`master`) atau `discord-webhook-stg-dev` (lainnya).

---

## 6. Verification & Quality Gates
- **Backend Automated Tests:** `cd server && npm test` — **9/9 passing** (`goldAggregator` + `security`).
- **Frontend Typecheck & Production Build:** `cd client && npm run build` (`tsc --noEmit && vite build`).
- **SEO Endpoint Verification:** `curl.exe -I` pada `/robots.txt` (`200 OK`, `text/plain`) dan `/sitemap.xml` (`200 OK`, `application/xml`).
- **Watcher v2.0 Verification:** **6/6 = 100% exact digit-by-digit** pada screenshot in-game nyata (`1080p 500/1,971,521`, `500/1,748,304`, `500/1,733,650`, `0/9,299,150`, `271/5,207,863`, `271/132,072`).
