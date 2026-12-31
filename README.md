# AI Mind Map Generator

Aplikasi web **full-stack** untuk mengubah dokumen panjang (PDF, Word, PowerPoint, Excel, gambar/scan OCR, HTML, CSV, JSON, Markdown, dan teks) menjadi **peta pikiran (mind map) interaktif** menggunakan **Google Gemini AI**, **React 19**, **D3.js**, **Tailwind CSS v4**, dan **Vercel Functions**.

---

## Fitur Utama

- **Pembuatan Mind Map Otomatis (AI)**: Menganalisis teks/dokumen hingga 120.000 karakter dan menghasilkan struktur pohon hierarkis 3–4 level dalam bahasa asli dokumen.
- **Konverter Dokumen Multi-Format ke Markdown**:
  - **AI OCR & Pemahaman Dokumen**: PDF, PNG, JPG, JPEG, WEBP, GIF
  - **Parser Native (Tanpa Kuota AI)**: DOCX, PPTX, XLSX, ODT/ODP/ODS, EPUB, HTML, RTF, CSV/TSV, JSON, XML, TXT, MD
- **Visualisasi Mind Map Interaktif (D3.js)**: Expand/collapse per cabang, Expand All, Collapse, Zoom In/Out, Drag/Pan, dan Fit to View.
- **Tata Letak Ruang Kerja Fleksibel**: Mode *Teks Penuh*, *Seimbang (50:50)*, dan *Mind Map Penuh*.
- **Full-Stack Siap Produksi**:
  - **Vercel**: Frontend Vite di CDN global + Backend **Vercel Functions** (`/api/*`) di Node.js Fluid Compute dengan streaming SSE (`ReadableStream`) dan Vercel Custom Metrics (`@vercel/functions`).
  - **Lokal / Self-Hosted**: Server Express 5 (`server.ts`) dengan Vite HMR saat development dan static serving saat produksi.
- **Proteksi Rate Limiting & Kuota**: Pembatasan per-IP dan global, batas konkurensi, serta tampilan sisa kuota real-time di UI.

---

## Arsitektur Proyek

```text
├── api/                         # Vercel Functions (Node.js Fluid Compute, Web Request/Response)
│   ├── health.ts                # GET  /api/health
│   ├── quota.ts                 # GET  /api/quota
│   ├── mindmap.ts               # POST /api/mindmap (SSE stream)
│   └── convert-document.ts      # POST /api/convert-document (multipart/form-data -> SSE stream)
├── server/                      # Logika backend bersama (dipakai oleh api/ dan server.ts)
│   ├── config.ts                # Konstanta batas ukuran & konfigurasi model
│   ├── geminiClient.ts          # Klien Google GenAI, retry, fallback model saat 429
│   ├── mindmapService.ts        # Validasi, prompt, normalisasi tree JSON
│   ├── documentConverter.ts     # Ekstraksi & konversi 15+ format dokumen ke Markdown
│   ├── rateLimiter.ts           # Sliding-window rate limiter & ekstraksi IP proxy
│   └── sse.ts                   # Helper Server-Sent Events (Web Stream & Express)
├── components/                  # Komponen React (WelcomeScreen, MindMap, DocumentConverterModal, Loader)
├── services/                    # Klien API frontend (fetch + parser SSE)
├── public/                      # Aset statis & favicon.svg
├── server.ts                    # Server Express lokal (dev HMR) & self-hosted production
├── vercel.json                  # Konfigurasi build, Fluid Compute, header keamanan, SPA rewrites
└── .github/workflows/ci.yml     # GitHub Actions CI (typecheck & build)
```

---

## Menjalankan Secara Lokal

### Prasyarat

- **Node.js >= 22.0.0** (disarankan Node.js 22 LTS atau 26 LTS)
- **Google Gemini API Key** dari [Google AI Studio](https://aistudio.google.com/apikey)

### Langkah Instalasi

```bash
# 1. Instal dependensi
npm install

# 2. Salin templat environment variable
cp .env.example .env.local
```

Buka `.env.local` dan isi `GEMINI_API_KEY`:

```env
GEMINI_API_KEY=your_gemini_api_key_here
```

Jalankan server development (Frontend Vite + Backend API pada satu port):

```bash
npm run dev
```

Buka **http://localhost:3000** di browser.

### Perintah Tersedia

| Perintah | Deskripsi |
| --- | --- |
| `npm run dev` | Menjalankan server full-stack lokal (Vite HMR + Express API) |
| `npm run build` | Membangun bundle produksi frontend ke folder `dist/` |
| `npm start` | Menjalankan server Express mode produksi (melayani `dist/` + `/api/*`) |
| `npm run typecheck` | Memeriksa tipe TypeScript seluruh proyek (`tsc --noEmit`) |

---

## Distribusi via GitHub & Deploy ke Vercel

### 1. Push ke GitHub

```bash
git add .
git commit -m "feat: full-stack app ready for GitHub and Vercel"
git branch -M main
git remote add origin https://github.com/<username>/<repo-name>.git
git push -u origin main
```

> **Keamanan**: File `.env`, `.env.local`, `.vercel`, dan `.antigravity` sudah otomatis dikecualikan di `.gitignore` agar API key tidak pernah ikut ter-commit.

### 2. Deploy ke Vercel

1. Masuk ke [Vercel Dashboard](https://vercel.com/new) dan klik **Add New → Project**.
2. Impor repositori GitHub Anda.
3. Vercel akan otomatis mendeteksi `vercel.json` (Framework: **Vite**, Build Command: `npm run build`, Output Directory: `dist`, Functions: `api/*.ts`).
4. Tambahkan Environment Variable di **Project Settings → Environment Variables**:
   - `GEMINI_API_KEY` = API key Gemini Anda (**wajib**)
5. Klik **Deploy**.

Setiap push ke branch `main` akan otomatis diverifikasi oleh GitHub Actions CI dan di-deploy ke produksi Vercel; setiap Pull Request akan mendapatkan **Preview URL** otomatis.

---

## Environment Variables

| Variabel | Wajib | Default | Keterangan |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Ya | — | Kunci API Google Gemini |
| `GEMINI_MODELS` | Tidak | `gemini-helium,gemini-3.5-flash-lite,gemini-4-hydrogen` | Daftar model fallback dipisahkan koma |
| `MAX_UPLOAD_MB` | Tidak | `4` (Vercel) / `20` (lokal) | Batas ukuran berkas unggahan (MB) |
| `RATE_LIMIT_AI_PER_10MIN` | Tidak | `3` | Maksimal permintaan AI per IP / 10 menit |
| `RATE_LIMIT_AI_PER_DAY` | Tidak | `5` | Maksimal permintaan AI per IP / 24 jam |
| `RATE_LIMIT_GLOBAL_AI_PER_DAY` | Tidak | `40` | Kuota harian global seluruh pengguna |
| `RATE_LIMIT_UPLOAD_PER_10MIN` | Tidak | `15` | Maksimal unggahan dokumen per IP / 10 menit |
| `PORT` | Tidak | `3000` | Port server lokal / self-hosted |

---

## API Endpoints

| Method | Path | Deskripsi |
| --- | --- | --- |
| `GET` | `/api/health` | Status kesehatan API, runtime, status konfigurasi API key, dan batas unggahan |
| `GET` | `/api/quota` | Mengambil sisa kuota AI untuk IP pemanggil |
| `POST` | `/api/mindmap` | Menerima `{ "documentText": "..." }`, mengembalikan SSE stream (`event: result` / `event: error`) |
| `POST` | `/api/convert-document` | Menerima `multipart/form-data` (`file`), mengembalikan SSE stream hasil konversi Markdown |

---

## Catatan Deployment Serverless (Vercel)

- **Batas Payload Unggahan (4.5 MB)**: Vercel Functions membatasi ukuran body request sebesar 4.5 MB. Secara otomatis aplikasi ini menerapkan batas aman **4 MB** saat berjalan di Vercel. Untuk file lebih besar di produksi, pertimbangkan integrasi **Vercel Blob** client uploads.
- **Rate Limiter In-Memory**: Rate limiter bawaan berjalan in-memory per instance Fluid Compute (efektif untuk trafik rendah–menengah). Untuk pembatasan kuota terdistribusi ketat lintas region/instance, sambungkan **Upstash Redis** melalui Vercel Marketplace.

---

## Lisensi

[MIT](./LICENSE)
