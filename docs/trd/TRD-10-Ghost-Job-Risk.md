# TRD-10: Ghost-Job Risk Auditor (Proses 9.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Ghost-Job Risk Auditor |
| Modul SRS | `core/risk` · Paket: `packages/core/risk` |
| Proses DFD | 9.0 Audit Risiko Lowongan (SRS §4.10, §6.4 — belum digambar di DFD, O-20) |
| Role utama | `backend-api` |
| Role pendukung | `frontend` (badge/tampilan risiko pada detail lowongan & antrean admin), `backend-ai` (opsional hanya untuk analisis teks generik bila nanti diperlukan — bukan penentu skor) |
| Tabel DB | `job_risk_assessments` (milik `risk`) |
| Job antrean | `assess_job_risk` |
| Kebutuhan | FR-GJR-01..05; NFR-AI-05; NFR-SKL-01; AC-19, AC-20; O-21 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

Memberi indikator risiko (Risk Score 0–100) bahwa sebuah lowongan terbuka kemungkinan tidak aktif merekrut (*ghost job*), **terpisah dari Fit Score** dan **tidak mengubah peringkat kandidat**.

**Keputusan dan batasan:**
- Risk Score dihitung **kode backend deterministik** dari sinyal yang dapat dijelaskan (FR-GJR-02, NFR-AI-05).
- Sinyal dan bobot sekarang masih usulan; perlu dicocokkan dengan Project Charter (belum dibuat) dan dikalibrasi (O-21) — semua bobot di konfigurasi, bukan hardcode.
- Tidak menyembunyikan/menutup lowongan otomatis (FR-GJR-04).
- Data belum cukup → tampilkan **"data belum cukup"** (`insufficient_data`), bukan risiko rendah (FR-GJR-03, AC-20).

---

## 2. Daftar kebutuhan (SRS §4.10)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-GJR-01 | Hitung Risk Score 0–100 tiap lowongan terbuka, terpisah dari Fit Score, tidak mengubahnya | Wajib | 4 |
| FR-GJR-02 | Dihitung kode backend dari sinyal: usia tayang, penayangan ulang, pelamar tanpa perubahan status dalam jangka waktu tertentu, rentang gaji kosong, deskripsi sangat umum | Wajib | 4 |
| FR-GJR-03 | Tampilkan tingkat risiko (rendah/sedang/tinggi) + alasan tiap sinyal; data belum cukup → "data belum cukup" | Wajib | 4 |
| FR-GJR-04 | Tampilan menyatakan indikator, bukan tuduhan; tidak menyembunyikan lowongan otomatis | Wajib | 4 |
| FR-GJR-05 | Lowongan risiko tinggi masuk antrean tinjauan admin; perusahaan dapat memberi klarifikasi | Penting | 4 |

---

## 3. Model data

```prisma
model JobRiskAssessment {
  id         String        @id @default(uuid()) @db.Uuid
  jobId      String        @map("job_id") @db.Uuid
  riskScore  Decimal?      @map("risk_score") @db.Decimal(5, 2) // 0..100; null bila insufficient_data
  riskLevel  RiskLevel     @map("risk_level")
  signals    Json          // array sinyal: { key, value, contribution, reason }
  computedAt DateTime      @default(now()) @map("computed_at") @db.Timestamptz
  @@index([jobId, computedAt(sort: Desc)])
  @@index([riskLevel])
  @@map("job_risk_assessments")
}

enum RiskLevel { low medium high insufficient_data }
```

- Riwayat penilaian disimpan per waktu (`computed_at`); API mengambil assessment terbaru per lowongan.
- Klarifikasi perusahaan (FR-GJR-05): tambahan tabel sederhana `risk_clarifications` (`id`, `job_id`, `company_id`, `message`, `created_at`) ATAU kolom `clarification jsonb` di assessment terbaru. Usulan TRD: tabel `risk_clarifications` agar jejak waktu & audit rapi (tambahan skema di luar SRS v2.1).

---

## 4. Perhitungan Risk Score (deterministik, milik `backend-api`)

### 4.1 Sinyal dan rumus

Semua sinyal dihitung dari DB domain `backend-api`; tidak memanggil LLM untuk skor.

| Kode sinyal | Sumber data | Aturan penilaian (usulan awal, konfigurasi) | Bobot usulan |
|---|---|---|---|
| `posting_age` | `jobs.created_at` | Semakin lama tayang tanpa aktivitas seleksi → skor lebih tinggi (mis. 0–30 hari linear 0→20 poin, >60 hari maks) | 20 |
| `repost_count` | riwayat publikasi ulang lowongan (audit `job.published` atau duplikasi `title`+`company_id`+deskripsi dalam 90 hari) | 0x = 0 poin; 1x = 10; ≥2x = 20 | 20 |
| `stale_applicants` | `applications` lowongan dengan `status='submitted'` dan `applied_at` lebih tua dari 30 hari (Lampiran B) | Proporsi pelamar stagnan; ≥1 pelamar stagnan → skor naik (maks 25) | 25 |
| `missing_salary` | `jobs.salary_min` & `jobs.salary_max` | Keduanya kosong → 15 poin; salah satu kosong → 5 poin | 15 |
| `generic_description` | `jobs.responsibilities`, `qualifications`, `job_skills` | Deskripsi terlalu pendek (< 120 karakter), tanpa skill spesifik, atau kalimat generik → 0–20 poin (heuristik deterministik: panjang, jumlah skill, rasio kata unik) | 20 |

Rumus: `risk_score = min(100, Σ poin sinyal yang tersedia)` dengan skala 0–100. Aturan poin per sinyal disimpan di konfigurasi `packages/core/risk/config/risk-signals.ts` agar dapat dikalibrasi (O-21).

**Aturan data belum cukup (AC-20):** bila lowongan baru tayang < 3 hari **dan** belum memiliki pelamar/riwayat cukup → `risk_level = 'insufficient_data'`, `risk_score = null`; `signals` tetap memuat sinyal yang sudah diketahui dengan `reason` "data belum cukup".

**Klasifikasi level (usulan, konfigurasi):** `low` (< 30), `medium` (30–59), `high` (≥ 60), `insufficient_data`.

Setiap sinyal dalam `signals` berbentuk:

```json
{
  "key": "missing_salary",
  "value": true,
  "points": 15,
  "reason": "Rentang gaji tidak dicantumkan"
}
```

### 4.2 Pemicu job `assess_job_risk`
- **Saat publikasi lowongan** (`embed_job` / publish → enqueue `assess_job_risk`, `trigger: 'publish'`).
- **Terjadwal berkala** (cron harian, mis. 02:00) untuk semua lowongan `open` (memperbarui assessment karena usia tayang & pelamar stagnan berubah).
- Opsional: on-demand oleh admin.

### 4.3 Pemisahan dari Fit Score (FR-GJR-01, AC-19)
- `assess_job_risk` hanya menulis `job_risk_assessments`; **tidak pernah** menyentuh `match_results`, `match_criterion_scores`, atau bobot `job_criteria`.
- Fit Score (TRD-05) dihitung tanpa membaca `job_risk_assessments`.
- Risk Score tidak menjadi penalti skor kandidat dan tidak menyembunyikan lowongan otomatis (FR-GJR-04).

---

## 5. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| GET | `/public/jobs/{id}/risk` | publik/terautentikasi | Assessment terbaru: `risk_score?`, `risk_level`, `signals[]`, `computed_at`, `disclaimer` ("indikator, bukan tuduhan") | FR-GJR-03, 04 |
| GET | `/admin/risk-assessments?level=high` | admin | Antrean tinjauan admin untuk lowongan berisiko tinggi | FR-GJR-05 |
| POST | `/jobs/{id}/risk-clarifications` | employer (pemilik) | Perusahaan memberi klarifikasi atas tanda risiko | FR-GJR-05 |
| POST | `/admin/jobs/{id}/risk-review` | admin | Tandai sudah ditinjau / catatan tindak lanjut (tidak menyembunyikan otomatis; penutupan via TRD-09) | FR-GJR-05 |

- Endpoint publik hanya untuk lowongan `open`; lowongan `draft`/`closed` → 404.
- `risk_score` null + `risk_level: insufficient_data` ditampilkan frontend sebagai teks **"Data belum cukup"** (AC-20).

---

## 6. Keamanan, privasi, observabilitas

- Endpoint publik tidak membocorkan detail internal perusahaan di luar alasan sinyal yang memang untuk pencari kerja (mis. "rentang gaji tidak dicantumkan").
- Job `assess_job_risk` tercatat di metrik; durasi & jumlah penilaian dipantau.
- Audit perubahan moderasi admin (T-ADM-03) dan klarifikasi perusahaan.

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-GJR-01 | Schema Prisma `job_risk_assessments` + `risk_clarifications` + enum `risk_level` | backend-api | - | 4 | T-ARC-04 | Migrasi jalan; index level/computed_at |
| T-GJR-02 | Implementasi kalkulator sinyal & Risk Score deterministik + konfigurasi bobot (O-21) | backend-api | - | 4 | T-GJR-01, TRD-04, TRD-06 | AC-19 & AC-20 lolos; unit test tiap sinyal; tidak sentuh match_results |
| T-GJR-03 | Worker `assess_job_risk` (trigger publish + cron harian) + integrasi pencatatan | backend-api | - | 4 | T-GJR-02, T-ARC-06 | Assessment tersimpan saat publish & terjadwal |
| T-GJR-04 | API publik risiko + antrean admin + klarifikasi perusahaan | backend-api | frontend | 4 | T-GJR-03 | FR-GJR-03..05; 404 untuk non-open |
| T-GJR-05 | UI tampilan risiko lowongan (badge, alasan sinyal, disclaimer) + antrean admin + form klarifikasi | frontend | backend-api | 4 | T-GJR-04 | Teks "data belum cukup"; disclaimer indikator bukan tuduhan |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-GJR-01 | T-GJR-01, T-GJR-02 |
| FR-GJR-02 | T-GJR-02, T-GJR-03 |
| FR-GJR-03, 04 | T-GJR-04, T-GJR-05 |
| FR-GJR-05 | T-GJR-04, T-GJR-05, T-ADM-03 |
| AC-19, AC-20 | T-GJR-02, T-GJR-05 |
| NFR-AI-05; NFR-SKL-01 | T-GJR-02, T-GJR-03 |
