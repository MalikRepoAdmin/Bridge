# TRD-15: Frontend dan Spesifikasi UI/UX

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Frontend & UI/UX (lintas modul, sisi pengguna) |
| Paket/Folder | `apps/web/`, `packages/ui/` (padanan `apps/web` SRS) |
| Proses DFD / SRS | Sisi pengguna seluruh proses (1.0–11.0); SRS §3.1, §3.4, §4.12, §4.13 |
| Role utama | `frontend` |
| Role pendukung | `backend-api` (kontrak API, error format, signed URL), `backend-ai` (format hasil AI & label) |
| Stack | TypeScript, React + Vite, React Router, TanStack Query, React Hook Form + Zod, Tailwind CSS + Radix primitives (komponen aksesibel), tipe dari `packages/contracts/backend.openapi.yaml` |
| Kebutuhan | Seluruh FR dengan komponen UI; NFR-USA-01..04; NFR-KIN-05; NFR-SEC-09; AC UI terkait (AC-05, AC-08, AC-10, AC-20, AC-23, AC-24, AC-25, AC-26) |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

TRD ini melengkapi TRD modul (yang berfokus pada logika bisnis/API) dengan **spesifikasi tampilan, rute, komponen, state, interaksi, aksesibilitas, dan integrasi kontrak** untuk seluruh antarmuka web Bridge:

- Peran **pencari kerja**, **perusahaan/HR**, **admin**, serta halaman **referensi publik** (`/evidence/:token`, tanpa akun).
- Layar desain yang sudah ada (SRS §3.1: layar 01–08 beserta 03b) dan layar yang belum didesain (O-19: perbandingan kandidat, asisten karier, analitik HR, profil lengkap, multi-CV, hapus/ekspor data, katalog skill, moderasi).
- **Tidak ada logika bisnis/keputusan di frontend** — semua validasi akhir, otorisasi, skor, status, dan quota enforced di `backend-api`/`backend-ai`. Frontend hanya menampilkan state & hasil kontrak.

---

## 2. Arsitektur aplikasi web (`apps/web`)

```text
apps/web/
├── index.html
├── vite.config.ts
├── package.json
└── src/
    ├── main.tsx
    ├── router.tsx                 # route publik, seeker, employer, admin, external evidence
    ├── lib/
    │   ├── api/
    │   │   ├── client.ts          # fetch wrapper: credentials include, CSRF, 401 refresh, error mapping
    │   │   └── generated/         # tipe & client dari packages/contracts/backend.openapi.yaml
    │   ├── auth/                  # konteks sesi (dari /auth/me), route guard peran
    │   ├── query/                 # TanStack Query hooks per modul
    │   └── validation/            # skema Zod form (selaras kontrak)
    ├── components/                # AppShell, Navbar, NotificationBell, Modal, ConfirmDialog, Toast,
    │                              # AsyncTaskStatus, DiffViewer, ScoreBreakdown, ClaimBadge, RiskBadge
    ├── features/                  # auth, cvs, claims, jobs, matching, applications, assistant,
    │                              # analytics, audit, risk, agent, notifications, admin
    ├── pages/
    │   ├── public/                # Landing, JobsSearch, JobDetail, EvidenceResponse
    │   ├── auth/                  # Login, Register, ForgotPassword, ResetPassword
    │   ├── seeker/                # Dashboard, Profile, Visibility, Cvs, CvReview, CvBuilder, Claims,
    │   │                          # Recommendations, ApplyDiffReview, Applications, Assistant, Settings
    │   ├── employer/              # Dashboard, Company, Verification, JobList, JobBuilder,
    │   │                          # Candidates, CandidateDetail, Compare, Applicants, Analytics
    │   └── admin/                 # Verifications, Skills, AuditLogs, RiskQueue, Moderation, Users
    └── styles/                    # design tokens (warna, tipografi, spacing, breakpoint)
```

### 2.1 State & data fetching
- **Server state:** TanStack Query (cache + invalidasi setelah mutasi, polling terkontrol untuk tugas async).
- **Client state lokal:** Zustand untuk UI global sederhana (sidebar, modal, tab); tidak menyimpan token/sesi sensitif.
- **Form:** React Hook Form + Zod; pesan validasi mengikuti `error.details` dari API (NFR-USA-03).
- **Sesi:** tidak menyimpan JWT di `localStorage`/`sessionStorage` (cookie `HttpOnly` dikelola server). Konteks sesi membaca `GET /api/v1/auth/me` atau data dari login/refresh.

### 2.2 HTTP client (`lib/api/client.ts`)
- `fetch(..., { credentials: 'include' })` untuk mengirim cookie `bridge_access`/`bridge_refresh`.
- Untuk metode non-GET: baca cookie `bridge_csrf` dan kirim header `X-CSRF-Token` (NFR-SEC-09).
- Kirim `X-Request-ID` opsional; tampilkan kode galat + pesan dari respons sebagai toast/field error.
- Interceptor 401: panggil `POST /auth/refresh` **sekali** (single-flight promise agar request paralel tidak memicu banyak refresh); bila gagal → bersihkan state & arahkan ke `/login`.
- Tangani `429`: tampilkan pesan batas & `reset_at` (kuota AI/login).
- Tangani `202 + task_id`: register polling `GET /tasks/{id}` lewat helper `useAsyncTask(taskId)`.

---

## 3. Prinsip UI/UX (global)

1. **Bahasa Indonesia** untuk seluruh label, pesan, dan pesan galat; format tanggal/waktu lokal WIB pada tampilan, data API UTC (NFR-USA-01).
2. **Responsif mulai lebar 360 px**; tabel padat (kandidat, kriteria, audit) dapat di-scroll horizontal atau berubah menjadi kartu.
3. **WCAG 2.1 AA** (NFR-USA-02): kontras warna cukup, label pada semua input, fokus keyboard terlihat, navigasi keyboard pada modal/diff/console, `aria-live` untuk perubahan status async dan toast, **tidak mengandalkan warna saja** (diff `+`/`~`/`-` selalu disertai teks/simbol; badge risiko disertai teks level).
4. **Label & transparansi AI**:
   - Hasil AI (ekstraksi CV, usul lowongan, draf surat, autofill, analisis, jawaban asisten) diberi label "Hasil AI" + dapat dikoreksi pengguna sebelum disimpan (SRS §3.1).
   - Skor kandidat **selalu** ditampilkan bersama alasan, bukti, cakupan, dan informasi belum tersedia.
   - Penafian asisten: *"Jawaban AI dapat keliru dan tidak menjamin hasil seleksi."* (FR-AST-06).
5. **Tidak memblokir halaman saat proses AI** (NFR-USA-04): tampilkan status `menunggu / diproses / selesai / gagal / tertunda` pada komponen `AsyncTaskStatus`; pengguna tetap dapat berpindah halaman.
6. **Konfirmasi aksi sulit dibatalkan**: hapus akun, hapus CV, tutup lowongan, kirim lamaran, approve/reject aksi agen (SRS §3.1).
7. **Pesan galat jelas**: menyebut penyebab + langkah perbaikan; galat validasi 422 dipetakan ke field terkait + ringkasan di atas form (NFR-USA-03).

---

## 4. Peta rute dan layar

```mermaid
flowchart TB
  ROOT["/ (Publik)"] --> AUTH["/login /register /forgot-password /reset-password"]
  ROOT --> JOBS["/jobs & /jobs/:id (publik, cari lowongan + Risk Badge)"]
  ROOT --> EVID["/evidence/:token (referensi, tanpa akun)"]

  AUTH -->|seeker| SD["/seeker/dashboard"]
  AUTH -->|employer| ED["/employer/dashboard"]
  AUTH -->|admin| AD["/admin/verifications"]

  SD --> SP["/seeker/profile, /visibility, /settings"]
  SD --> SC["/seeker/cvs, /cvs/upload, /cvs/:id/review, /cvs/builder, /cvs/:id/claims"]
  SD --> SR["/seeker/recommendations"]
  SD --> SA["/seeker/jobs/:id/apply (Diff Review)"]
  SD --> SAPP["/seeker/applications, /applications/:id"]
  SD --> SAS["/seeker/assistant (skill gap, CV analysis, interview, chat)"]

  ED --> EC["/employer/company, /verification"]
  ED --> EJ["/employer/jobs, /jobs/new, /jobs/:id/edit (Job Builder)"]
  EJ --> ECAN["/employer/jobs/:id/candidates, /compare"]
  EJ --> EAPP["/employer/jobs/:id/applications"]
  ED --> EAN["/employer/analytics"]
  ED --> EAGT["/agent/actions (HITL Console pemilik aksi)"]

  AD --> AVER["/admin/verifications"]
  AD --> ASK["/admin/skills"]
  AD --> AAUD["/admin/audit-logs"]
  AD --> ARISK["/admin/risk-assessments"]
  AD --> AMOD["/admin/jobs, /admin/users"]
  AD --> AAGT["/agent/actions (baca saja)"]
```

### 4.1 Daftar layar

| Rute | Layar / Isi | Peran | Kebutuhan | Catatan desain SRS |
|---|---|---|---|---|
| `/` | Beranda + daftar lowongan terbuka | Publik | FR-LOW-12 | Termuat ≤ 3 dtk 4G (NFR-KIN-05) |
| `/jobs`, `/jobs/:id` | Pencarian & detail lowongan; filter kata kunci, lokasi, jenis pekerjaan, gaji, remote; badge & detail Risk Score | Publik/terautentikasi | FR-LOW-12, FR-GJR-03/04 | Layar 02 (Risk Auditor) + label AI (FR-MAT-19) |
| `/login`, `/register`, `/forgot-password`, `/reset-password` | Autentikasi, persetujuan data pribadi (`consent`), reset sandi | Publik | FR-AUT-01..08, 14 | Layar 01 (Autentikasi & persetujuan) |
| `/seeker/dashboard` | Dasbor: kelengkapan profil, rekomendasi ringkas, lamaran terbaru, notifikasi | seeker | FR-PRF-06, FR-MAT-13 | — |
| `/seeker/profile` | Profil, pendidikan, pengalaman, sertifikasi, keterampilan (level/years), kelengkapan profil | seeker | FR-PRF-01..07 | Layar profil lengkap (O-19) |
| `/seeker/visibility` (dalam settings) | Toggle `is_searchable` + penjelasan privasi | seeker | FR-PRF-08 | Layar 03 (visibilitas) |
| `/seeker/cvs`, `/seeker/cvs/upload`, `/seeker/cvs/:id/review` | Daftar multi-CV, unggah PDF/DOCX (≤5 MB), status parsing async, tinjau hasil ekstraksi berdampingan teks asli, bidang kosong ditandai | seeker | FR-CV-01, 03..10, 12, 13 | Layar 03 |
| `/seeker/cvs/builder`, `/seeker/cvs/:id/export-pdf` | CV builder AI, review/edit, simpan, unduh PDF | seeker | FR-CV-02, 14 | — |
| `/seeker/cvs/:id/claims` | Daftar klaim CV + badge status, tambah tautan bukti, modal permintaan bukti ke referensi (persetujuan eksplisit) | seeker | FR-CLM-01..05 | Layar 03b |
| `/seeker/recommendations` | Rekomendasi lowongan terurut skor + alasan ringkas + label AI & disclaimer | seeker | FR-MAT-13, 19 | — |
| `/seeker/jobs/:id/apply` | Autofill + **Diff Review** (`+`/`~`/`-`), klaim ditahan, editor surat lamaran opsional, tombol kirim setelah approval | seeker | FR-AFL-01..05; FR-LAM-01..05 | Layar 04 |
| `/seeker/applications`, `/seeker/applications/:id` | Daftar lamaran, status, riwayat, saran tindak lanjut | seeker | FR-LAM-12, 13 | Layar 04, 05, 07 |
| `/seeker/assistant` | Tab: Skill Gap (deterministik), Analisis CV, Latihan Wawancara, Tanya Jawab Karier; kuota & penafian | seeker | FR-AST-01..07 | Belum ada desain (O-19) |
| `/seeker/settings` | Privasi, ubah sandi, unduh salinan data, hapus akun (konfirmasi), daftar notifikasi | seeker | FR-AUT-15, NFR-PRV-02 | — |
| `/employer/dashboard` | Ringkasan lowongan & pelamar, aksi cepat | employer | FR-LOW-01, FR-ANA | — |
| `/employer/company` | Profil perusahaan + status verifikasi (`pending/verified/rejected`) + ajukan verifikasi | employer | FR-PRF-09, 10 | — |
| `/employer/jobs`, `/employer/jobs/new`, `/employer/jobs/:id/edit` | **Job Builder**: form lowongan, toggle remote, rentang gaji, skill lowongan, editor indikator & bobot dengan total live 100%, tombol analisis AI (usulan), checklist & alasan kegagalan publikasi | employer | FR-LOW-01..09, 11, 13 | Layar 06 |
| `/employer/jobs/:id/candidates`, `/candidates/:seekerId`, `/compare` | Peringkat kandidat (skor total, cakupan, status wajib, "belum dinilai"), detail per indikator + alasan + bukti + missing info, perbandingan berdampingan | employer | FR-MAT-14..16 | Layar 07 |
| `/employer/jobs/:id/applications` | Daftar pelamar + skor, detail CV (signed URL), surat lamaran, status klaim, ubah status (hanya transisi sah) + catatan + riwayat | employer | FR-LAM-06..11, FR-CLM-06 | Layar 07 |
| `/employer/analytics` | Ringkasan rekrutmen (grafik/angka) + analitik pasar skill (fase 5) | employer | FR-ANA-01..04 | Belum ada desain (O-19) |
| `/agent/actions` (HITL Console) | Antrean persetujuan (`PENDING_APPROVAL`), detail argumen, tombol approve/reject, hitung mundur expiry, jejak aksi | Pemilik aksi (seeker/employer); admin baca saja | FR-AGT-04..06 | Layar 08 |
| `/admin/verifications` | Antrean verifikasi perusahaan: setujui/tolak + alasan | admin | FR-PRF-11 | — |
| `/admin/skills` | CRUD katalog skill | admin | FR-PRF-14 | Belum ada desain (O-19) |
| `/admin/audit-logs` | Tabel log audit + filter pengguna, aksi, entitas, rentang waktu | admin | FR-ANA-05 | Layar 08 |
| `/admin/risk-assessments` | Antrean tinjauan lowongan berisiko tinggi + tindak lanjut | admin | FR-GJR-05 | — |
| `/admin/jobs`, `/admin/users` | Moderasi: tutup lowongan melanggar, nonaktifkan akun (dengan alasan) | admin | FR-ADM-01, 02 | — |
| `/evidence/:token` | Halaman referensi tanpa akun: lihat permintaan, jawab/tolak, status kedaluwarsa/terpakai | Referensi publik | FR-CLM-05 | Layar 03b |
| Komponen global | Navbar dengan peran, `NotificationBell` + `/me/notifications`, toast, modal konfirmasi | Semua terautentikasi | O-04, FR-ANA | — |

---

## 5. Spesifikasi komponen & state penting

### 5.1 Status tugas async (`AsyncTaskStatus`)
- Menerima `task_id`; polling `GET /api/v1/tasks/{id}` (interval 1,5–3 dtk dengan backoff, berhenti saat `success`/`failed`).
- Pemetaan tampilan: `pending` → "Menunggu diproses", `processing` → "Sedang diproses", `success` → "Selesai", `failed` → "Gagal" + alasan + CTA (mis. CR-CV-12: arahkan ke CV builder/formulir manual), status tertunda saat AI down → "Tertunda, akan dicoba lagi" (NFR-AND-04).
- `aria-live="polite"` agar pembaca layar mengumumkan perubahan status; halaman tidak terkunci (NFR-USA-04).

### 5.2 Tinjau CV berdampingan (layar 03)
- Layout 2 kolom (desktop): panel kiri teks asli/PDF viewer, panel kanan form field hasil ekstraksi (`education`, `experience`, `skills`, `certifications`).
- Bidang kosong ditandai (`null`/larik kosong) dengan badge "Belum ditemukan di CV" — tidak ditebak.
- Tombol **Simpan koreksi** (`PUT /cvs/{id}/review`) dan **Setujui & simpan ke profil** (`POST /cvs/{id}/approve`, menampilkan status embedding async).
- Sebelum approve, tampilkan info bahwa profil belum berubah (AC-05). Bila parsing gagal (`failed`), tampilkan panel alternatif ke CV builder/formulir manual.

### 5.3 Diff Review & Autofill (layar 04, FR-AFL-01..05)
- **Diff list:** setiap perubahan ditampilkan dengan badge teks + simbol (bukan warna saja): `+ Ditambah`, `~ Diubah`, `- Dihapus`; tampilkan nilai before → after dan sumber data ("Profil", "CV").
- **Klaim ditahan:** bagian khusus `UNVERIFIED_CLAIM` ditandai ikon kunci + label "Belum terverifikasi — ditahan". Tombol lepas ditampilkan per klaim individual dengan konfirmasi; setelah dilepas label tetap "Belum terverifikasi" (FR-AFL-03, AC-23).
- **Aksi per perubahan:** Terima / Ubah / Tolak (FR-AFL-04). Mengubah isi setelah status `approved` memicu `PATCH /application-drafts/{id}`, banner *"Isi berubah setelah persetujuan — persetujuan dibatalkan, tinjau ulang"* dan tombol kirim nonaktif sampai disetujui ulang (FR-AFL-05, AC-24).
- **Surat lamaran:** editor opsional; tombol "Buat draf dengan AI" memanggil `POST /jobs/{id}/cover-letter` (async) dan mengisi editor; label AI.
- **Kirim lamaran:** tombol **Kirim Lamaran** hanya aktif bila draf `approved`, tidak ada klaim tertahan yang belum diputuskan, dan konfirmasi modal ditampilkan (aksi sulit dibatalkan).

### 5.4 Job Builder indikator & bobot (layar 06)
- Form field: judul, tanggung jawab, kualifikasi, pengalaman, `location` + toggle `is_remote` (bila remote → lokasi tidak wajib), jenis pekerjaan, gaji min/maks (validasi `min ≤ max`), skill lowongan (`skill_id`, `is_required`, `min_level`).
- **Editor indikator:** baris tabel (tipe, deskripsi, bobot 0–100, wajib checkbox). Menampilkan **total bobot real-time**: hijau "Total bobot: 100% (valid)" atau merah "Total bobot: 90% — harus 100%" (FR-LOW-04).
- Tombol **Gunakan bobot awal** mengisi templat 30/25/20/10/10/5 yang dapat diubah (FR-LOW-05).
- Tombol **Analisis dengan AI** memicu `POST /jobs/{id}/analyze` (202); hasil usulan tampil di panel terpisah dengan tombol "Terapkan usulan" — tidak menimpa otomatis (FR-LOW-02).
- **Tombol Publikasi:** memanggil `POST /jobs/{id}/publish`. Bila 422, tampilkan seluruh alasan kegagalan dalam daftar (AC-08, AC-09) dan sorot field terkait; lowongan tetap `draft` (FR-LOW-07).

### 5.5 Ranking kandidat, detail, dan perbandingan (layar 07)
- Tabel peringkat: kandidat, `total_score`, `coverage` (%), `mandatory_status` (`all_met` / `not_met` / `unknown` dengan label & ikon), `computed_at`, status "belum dinilai" untuk pasangan gagal (O-15). Urutan default skor menurun; filter status wajib.
- Detail kandidat (drawer/halaman): daftar indikator dengan skor (`—` bila null), alasan, kutipan bukti; bagian "Informasi belum tersedia" dari `missing_info`; tampilkan `model_version` & label AI; tombol "Bandingkan" (pilih 2–4 kandidat).
- Perbandingan: tabel kolom per kandidat per indikator + cakupan + status wajib; scroll horizontal di mobile.
- Tombol **Hitung ulang** (`POST /jobs/{id}/rematch`) → konfirmasi → status async; tampilkan status "sedang dihitung" bila belum selesai (UC-20 A1).
- Label AI & penjelasan bahwa AI dipakai menilai/mengurutkan (FR-MAT-19); tidak ada atribut dilindungi ditampilkan dari AI.

### 5.6 Claim Guard (layar 03b)
- Daftar klaim per CV: teks klaim, tipe klaim, badge status (`VERIFIED_CREDENTIAL`, `PROOF_LINK`, `UNVERIFIED_CLAIM`), `proof_url` (tautan buka tab baru).
- Modal tambah bukti: input URL https, validasi, simpan → status `PROOF_LINK`.
- Modal permintaan bukti: nama referensi, email, pesan opsional; tombol **Kirim** yang mengonfirmasi persetujuan pengguna dulu; setelah approve, tampilkan status `sent` dan pesan bahwa email dikirim ke referensi (AC-22).
- Halaman referensi `/evidence/:token`: tanpa login; menampilkan permintaan secara ringkas; tombol Jawab / Tolak + catatan; bila token kedaluwarsa/terpakai tampilkan state jelas (410).

### 5.7 HITL Console (layar 08)
- Tab **Menunggu Persetujuan** (hanya `PENDING_APPROVAL`, diurutkan `expires_at` terdekat) dan **Jejak Aksi**.
- Kartu/baris: `tool_name`, `risk_class` (sensitive), ringkasan argumen, `expires_at` countdown, tombol **Approve** / **Reject** (modal konfirmasi, wajib menyebut aksi & dampak).
- Detail aksi: argumen diformat JSON/terbaca, `decided_by`, `decided_at`, `result`.
- Untuk `admin`: tampilan baca saja — tombol approve/reject **tidak ditampilkan** / dinonaktifkan (FR-AGT-06).
- Bila kedaluwarsa: badge `EXPIRED`; aksi tidak dapat disetujui (AC-25).

### 5.8 Asisten Karier (`/seeker/assistant`)
- Tab **Skill Gap:** form pilih lowongan tujuan → tampilkan daftar gap (wajib dulu), badge jenis gap (`missing` / `level_below_min` / `level_unknown`), saran belajar dari data; tombol "Tambahkan ke profil" menautkan ke edit profil (FR-AST-02).
- Tab **Analisis CV:** pilih CV → async status → tampilkan kekuatan, kekurangan, saran (label AI).
- Tab **Latihan Wawancara:** pilih lowongan/posisi → pertanyaan → input jawaban → umpan balik.
- Tab **Tanya Jawab Karier:** input pertanyaan → jawaban; **tidak ada riwayat persisten**; tampilkan catatan *"Riwayat percakapan tidak disimpan"* (FR-AST-07) dan penafian (FR-AST-06).
- Indikator kuota "X/20 permintaan hari ini" (FR-AST-05); saat 429 tampilkan batas & waktu reset.

### 5.9 Ghost-Job Risk (layar 02)
- Badge level risiko (`low`/`medium`/`high`/`insufficient_data`) dengan **teks** ("Risiko rendah/sedang/tinggi" atau **"Data belum cukup"** — AC-20), bukan warna saja.
- Daftar sinyal beserta alasan (usia tayang, repost, pelamar stagnan, gaji kosong, deskripsi umum); disertai pernyataan tetap: *"Skor ini indikator, bukan tuduhan; lowongan tidak disembunyikan otomatis"* (FR-GJR-04).
- Lowongan tetap tampil; admin melihat antrean di `/admin/risk-assessments`; employer dapat mengirim klarifikasi dari halaman lowongannya.

### 5.10 Notifikasi (global)
- `NotificationBell` di navbar: badge jumlah belum dibaca (dari `GET /me/notifications?unread_only=true`), dropdown daftar terbaru, tombol tandai dibaca (`PATCH /me/notifications/{id}/read`, `POST /me/notifications/read-all`).
- Halaman `/notifications` (atau tab di settings) untuk daftar lengkap dengan paginasi.

### 5.11 Error, loading, empty state
- Setiap halaman memiliki: skeleton loading, empty state dengan CTA relevan, error state dengan tombol "Coba lagi" dan `request_id` (untuk bantuan dukungan).
- Pemetaan kode error API ke pesan UI:
  - `VALIDATION_ERROR` → petakan `details[].field` ke field form + banner ringkasan.
  - `UNAUTHORIZED` → redirect login setelah refresh gagal.
  - `FORBIDDEN` → halaman 403 dengan penjelasan.
  - `NOT_FOUND` → halaman 404 / empty state.
  - `CONFLICT` → pesan khusus (mis. "Kamu sudah pernah melamar lowongan ini").
  - `RATE_LIMITED` → tampilkan `reset_at`/Retry-After.
  - `AI_UNAVAILABLE` → status tertunda + info bahwa fitur non-AI tetap berfungsi (NFR-AND-04).

---

## 6. Aksesibilitas dan kinerja

- **WCAG 2.1 AA (NFR-USA-02):** struktur heading hierarkis, `label` eksplisit, `aria-describedby` untuk error field, fokus terkelola di modal (focus trap + Esc), navigasi keyboard pada tabel/diff/HITL, kontras minimal 4.5:1, teks status selalu disertai ikon/simbol.
- **Responsif ≥ 360 px (NFR-USA-01):** layout single column di mobile; tabel besar (ranking, kandidat, audit) punya wrapper scroll horizontal dengan `aria-label`; tombol aksi menempel di bottom bar mobile.
- **Kinerja (NFR-KIN-05):** code splitting per rute (lazy import halaman berat: CV builder, analitik, HITL), paginasi/list virtualization untuk tabel besar, debounce pencarian lowongan, caching TanStack Query, kompresi aset; target LCP halaman utama ≤ 3 detik pada 4G.
- **Keamanan UI:** jangan pernah merender HTML mentah dari input pengguna/AI tanpa sanitasi; jangan tampilkan `embedding`/`file_url` mentah; signed URL dibuka langsung; tombol aksi hanya tampil untuk peran/status yang berhak (otorisasi final tetap di backend).
- **Rate limit UI:** cegah double-submit dengan disable tombol saat `isPending` dan idempotensi form.

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-UI-01 | Design system `packages/ui` + AppShell + komponen dasar (Button, Input, Modal, ConfirmDialog, Toast, Badge, Tabs, DataTable) + token responsif/a11y | frontend | - | 1 | T-ARC-01 | Komponen lolos audit kontras & keyboard; responsif 360px |
| T-UI-02 | API client dari OpenAPI + refresh interceptor + CSRF + route guard peran + halaman 401/403/404 | frontend | backend-api | 1 | T-UI-01, T-ARC-02/05 | Sesi cookie jalan; refresh single-flight; 403/404 tampil benar |
| T-UI-03 | Halaman publik & auth: beranda, daftar/detail lowongan + filter, login, register + consent, lupa/reset sandi | frontend | backend-api | 1 | T-UI-02, TRD-01, TRD-04 | Form validasi & pesan galat NFR-USA-03; LCP ≤ 3 dtk 4G |
| T-UI-04 | Profil pencari kerja, kelengkapan profil, visibilitas `is_searchable`, pengaturan (hapus akun, ekspor data), pusat notifikasi | frontend | backend-api | 1–2 | T-UI-02, TRD-02, TRD-01, TRD-14 | Semua form & konfirmasi aksi kritis; toggle privasi jelas |
| T-UI-05 | Manajemen CV: unggah, daftar multi-CV, status async (`AsyncTaskStatus`), tinjau ekstraksi berdampingan, CV builder, unduh PDF | frontend | backend-api, backend-ai | 3–4 | T-UI-02, TRD-03 | Bidang kosong ditandai; alur gagal → CV builder; 202 polling |
| T-UI-06 | Claim Guard UI: daftar klaim, badge status, modal tautan bukti, modal permintaan bukti (konfirmasi), halaman publik `/evidence/:token` | frontend | backend-api | 3 | T-UI-05, TRD-11 | AC-22 UI; state expired/used jelas |
| T-UI-07 | Lamaran & Autofill Diff Review: diff `+`/`~`/`-`, klaim ditahan, terima/ubah/tolak, cover letter AI, modal konfirmasi kirim, invalidasi approval saat edit, pelacakan lamaran | frontend | backend-api, backend-ai | 4 | T-UI-05, TRD-06 | AC-23, AC-24 UI; diff tidak hanya warna |
| T-UI-08 | Employer: profil perusahaan + status verifikasi + ajukan verifikasi | frontend | backend-api | 1–2 | T-UI-02, TRD-02 | Status pending/verified/rejected & alasan tampil |
| T-UI-09 | Employer: Job Builder (form lowongan, toggle remote, skill, editor indikator & bobot total live 100%, bobot awal, panel usulan AI, publish checklist 422) | frontend | backend-api, backend-ai | 2–5 | T-UI-08, TRD-04 | AC-08/AC-09 UI; total bobot real-time; seluruh alasan gagal tampil |
| T-UI-10 | Employer: Ranking kandidat, detail skor/alasan/bukti/cakupan/status wajib, "belum dinilai", perbandingan kandidat, rematch, label AI | frontend | backend-api | 4 | T-UI-09, TRD-05 | AC-10/AC-11 tampil; 2–4 kandidat compare; pasangan gagal "belum dinilai" |
| T-UI-11 | Employer: daftar pelamar + detail kandidat (CV signed URL, surat, klaim), ubah status HR sesuai transisi + catatan + riwayat | frontend | backend-api | 2 | T-UI-08, TRD-06 | Hanya transisi sah; AC-14/AC-15 UI; klaim belum terverifikasi tidak dipenalti |
| T-UI-12 | Employer: dasbor analitik rekrutmen & analitik pasar skill (grafik/tabel, filter tanggal) | frontend | backend-api | 5 | T-UI-08, TRD-08 | FR-ANA-01..04 tampil; kelompok <5 tidak ada |
| T-UI-13 | Admin: antrean verifikasi, katalog skill, log audit (filter/paginasi), moderasi lowongan & nonaktifkan akun (alasan wajib) | frontend | backend-api | 1–5 | T-UI-02, TRD-02, TRD-08, TRD-09 | Role guard admin; konfirmasi & alasan wajib |
| T-UI-14 | HITL Console `/agent/actions`: antrean approval, detail argumen, approve/reject dengan konfirmasi, expiry countdown, jejak aksi, mode admin read-only; integrasi NotificationBell | frontend | backend-api, backend-ai | 4 | T-UI-02, TRD-12, TRD-14 | AC-25 UI; admin tidak punya tombol approve; expired disabled |
| T-UI-15 | Tampilan Risk Score (badge + alasan sinyal + disclaimer "bukan tuduhan"/"data belum cukup") + klarifikasi perusahaan + antrean admin | frontend | backend-api | 4 | T-UI-03, TRD-10 | AC-19/AC-20 tampil; teks disclaimer selalu ada |
| T-UI-16 | Asisten Karier UI: tab skill gap, analisis CV async, latihan wawancara, chat stateless, penafian, indikator kuota & 429 | frontend | backend-api, backend-ai | 5 | T-UI-02, TRD-07 | Disclaimer & "riwayat tidak disimpan" tampil; kuota X/20 |
| T-UI-17 | Uji E2E lintas peran (Playwright) + audit aksesibilitas WCAG 2.1 AA + uji responsif 360px | frontend | backend-api, backend-ai | 1–5 | T-UI-01..16 | Skenario utama 3 peran & evidence page lulus; laporan audit a11y |

---

## 8. Matriks keterlacakan

| Area | Layar / komponen | Tiket |
|---|---|---|
| FR-AUT-01..15 | Halaman auth, reset sandi, settings (hapus akun/ekspor) | T-UI-03, T-UI-04 |
| FR-PRF-01..14 | Profil seeker, visibilitas, profil & verifikasi perusahaan, katalog skill | T-UI-04, T-UI-08, T-UI-13 |
| FR-CV-01..14 | Daftar/upload CV, review berdampingan, CV builder, status async | T-UI-05 |
| FR-LOW-01..13 | Pencarian lowongan, Job Builder, indikator & bobot, publish checklist | T-UI-03, T-UI-09 |
| FR-MAT-01..19 | Rekomendasi, ranking, detail bukti/cakupan, compare, label AI | T-UI-10 |
| FR-LAM-01..15, FR-AFL-01..05 | Diff Review, cover letter, kirim lamaran, pelacakan, ubah status HR | T-UI-07, T-UI-11 |
| FR-AST-01..07 | Asisten karier, skill gap, wawancara, chat, penafian, kuota | T-UI-16 |
| FR-ANA-01..07 | Analitik HR, analitik pasar, log audit admin | T-UI-12, T-UI-13 |
| FR-ADM-01..02 | Moderasi akun & lowongan | T-UI-13 |
| FR-GJR-01..05 | Badge risiko, alasan sinyal, disclaimer, klarifikasi, antrean admin | T-UI-15 |
| FR-CLM-01..06 | Klaim CV, tautan bukti, modal permintaan bukti, halaman referensi, status klaim HR | T-UI-06, T-UI-11 |
| FR-AGT-01..07 | HITL Console, approval/reject, jejak aksi, admin read-only | T-UI-14 |
| O-04 notifikasi | NotificationBell & halaman notifikasi | T-UI-04, T-UI-14 |
| NFR-USA-01..04, NFR-KIN-05 | Seluruh layar | T-UI-01, T-UI-03, T-UI-17 |
| NFR-SEC-03, 09 | Route guard, cookie/CSRF, error mapping | T-UI-02 |
| AC-05, 08, 09, 10, 11, 14, 15, 20, 22, 23, 24, 25, 26 | Layar terkait | T-UI-05..16 |
