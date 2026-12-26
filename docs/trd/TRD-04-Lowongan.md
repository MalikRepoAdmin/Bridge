# TRD-04: Kelola Lowongan dan Indikator/Bobot (DFD 4.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Lowongan |
| Modul SRS | `core/jobs` · Paket: `packages/core/jobs` |
| Proses DFD | 4.0 Kelola Lowongan (`dfd-level-2-4-lowongan.md`, `dfd-level-3-4-4-publikasi-lowongan.md`) |
| Role utama | `backend-api` |
| Role pendukung | `backend-ai` (analisis lowongan FR-LOW-02 & embedding), `frontend` (form lowongan, kriteria/bobot, toggle remote, katalog publik) |
| Tabel DB | `jobs`, `job_skills`, `job_criteria` (milik `jobs`) |
| Job antrean | `analyze_job`, `embed_job` |
| Kebutuhan | FR-LOW-01..13; NFR-SEC-03, 05; NFR-SKL-03; AC-08, AC-09 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

Mengelola siklus hidup lowongan: draf, keterampilan lowongan, indikator seleksi + bobot (total tepat 100%), analisis AI opsional, validasi publikasi, embedding lowongan, publikasi (`open`), penutupan (`closed`), pencarian lowongan terbuka, dan pemicu hitung ulang saat indikator/bobot berubah.

**Keputusan terkait:**
- `jobs.is_remote` wajib tersedia (O-17 selesai di SRS v2.0).
- Pencarian lowongan memakai **pencarian teks penuh PostgreSQL** dulu, vektor ditunda (O-16).
- Embedding lowongan dibuat `backend-ai`, disimpan & dipakai pra-seleksi oleh `backend-api`.
- Publikasi lowongan memicu `embed_job`, `assess_job_risk` (TRD-10), dan `match` (`job_published`).

---

## 2. Daftar kebutuhan (SRS §4.4)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-LOW-01 | Buat draf lowongan: jabatan, tanggung jawab, kualifikasi, pengalaman, lokasi, toggle remote, jenis pekerjaan, rentang gaji | Wajib | 2 |
| FR-LOW-02 | LLM merapikan deskripsi & mengusulkan indikator (usulan, dapat diubah HR) | Penting | 5 |
| FR-LOW-03 | HR menetapkan indikator: tipe (skill/experience/technical/education/certification/special), deskripsi, bobot, wajib/tidak | Wajib | 2 |
| FR-LOW-04 | Total bobot satu lowongan tepat 100 sebelum publikasi | Wajib | 2 |
| FR-LOW-05 | Bobot awal dapat diubah: keterampilan 30, pengalaman 25, teknis 20, pendidikan 10, khusus 10, sertifikasi 5 | Penting | 2 |
| FR-LOW-06 | Validasi publikasi: perusahaan verified, total bobot 100, field wajib terisi (judul, tanggung jawab, kualifikasi, lokasi atau remote, jenis pekerjaan, ≥1 indikator, ≥1 skill wajib) | Wajib | 2 |
| FR-LOW-07 | Gagal validasi → tetap `draft`, tampilkan seluruh alasan | Wajib | 2 |
| FR-LOW-08 | Saat publikasi: buat embedding, ubah status `open`, beri sinyal matching | Wajib | 4 |
| FR-LOW-09 | Tutup lowongan (`closed`); tidak menerima lamaran & tidak dinilai | Wajib | 2 |
| FR-LOW-10 | Ubah indikator/bobot lowongan terbuka → hitung ulang skor pelamar + audit log | Penting | 4 |
| FR-LOW-11 | Gaji minimum ≤ gaji maksimum; keduanya boleh kosong (rahasia) | Wajib | 2 |
| FR-LOW-12 | Cari & saring lowongan terbuka: kata kunci, lokasi, jenis pekerjaan, rentang gaji | Wajib | 2 |
| FR-LOW-13 | Daftar skill lowongan dari katalog: wajib/opsional, level minimal (1–5) | Wajib | 2 |

---

## 3. Model data

```prisma
model Job {
  id              String    @id @default(uuid()) @db.Uuid
  companyId       String    @map("company_id") @db.Uuid
  title           String
  responsibilities String?
  qualifications  String?
  location        String?
  isRemote        Boolean   @default(false) @map("is_remote")
  jobType         JobType   @map("job_type")
  salaryMin       Int?      @map("salary_min")
  salaryMax       Int?      @map("salary_max")
  status          JobStatus @default(draft)
  embedding       Unsupported("vector(1536)")?
  embeddingModelVersion String? @map("embedding_model_version")
  createdAt       DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt       DateTime  @updatedAt @map("updated_at") @db.Timestamptz

  company         Company   @relation(fields: [companyId], references: [id])
  skills          JobSkill[]
  criteria        JobCriterion[]

  @@index([status, companyId])
  @@map("jobs")
}

enum JobStatus { draft open closed }
enum JobType { full_time part_time contract internship freelance }

model JobSkill {
  jobId     String @map("job_id") @db.Uuid
  skillId   String @map("skill_id") @db.Uuid
  isRequired Boolean @default(false) @map("is_required")
  minLevel  Int?   @map("min_level") // 1..5
  @@id([jobId, skillId])
  @@map("job_skills")
}

model JobCriterion {
  id          String        @id @default(uuid()) @db.Uuid
  jobId       String        @map("job_id") @db.Uuid
  type        CriterionType
  description String
  weight      Decimal       @db.Decimal(5, 2) // 0..100; total per job = 100
  isMandatory Boolean       @default(false) @map("is_mandatory")
  @@index([jobId])
  @@map("job_criteria")
}

enum CriterionType { skill experience technical education certification special }
```

- Migrasi tambahan:

```sql
CREATE INDEX idx_jobs_embedding ON jobs USING hnsw (embedding vector_cosine_ops);
-- FR-LOW-12 full-text search
ALTER TABLE jobs ADD COLUMN search_vector tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(qualifications,''))) STORED;
CREATE INDEX idx_jobs_search_vector ON jobs USING gin (search_vector);
```

- `is_remote = true` → `location` boleh kosong; `is_remote = false` → `location` wajib terisi saat publikasi.
- CHECK: `salary_min IS NULL OR salary_max IS NULL OR salary_min <= salary_max`; `job_skills.min_level BETWEEN 1 AND 5`; `job_criteria.weight BETWEEN 0 AND 100`.

---

## 4. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| POST, GET | `/jobs` | employer | Buat draf; daftar lowongan milik perusahaan sendiri (paginasi/filter status) | FR-LOW-01 |
| GET, PUT | `/jobs/{id}` | employer (pemilik) | Lihat/ubah lowongan; ubah indikator/bobot lowongan `open` memicu rematch + audit | FR-LOW-01, 10 |
| PUT | `/jobs/{id}/skills` | employer (pemilik) | Ganti daftar skill lowongan (`skill_id`, `is_required`, `min_level`) | FR-LOW-13 |
| PUT | `/jobs/{id}/criteria` | employer (pemilik) | Ganti indikator & bobot; response menyertakan total bobot & status valid | FR-LOW-03, 04, 05 |
| POST | `/jobs/{id}/analyze` | employer (pemilik) | Minta AI merapikan deskripsi & usul indikator → `202 {task_id}` | FR-LOW-02 |
| POST | `/jobs/{id}/publish` | employer (pemilik) | Validasi & publikasi → `200 {status:'open'}` atau `422` daftar alasan | FR-LOW-06..08 |
| POST | `/jobs/{id}/close` | employer (pemilik) | Tutup lowongan → `status='closed'` | FR-LOW-09 |
| GET | `/public/jobs` | publik/terautentikasi | Cari & saring lowongan `open`: `q`, `location`, `job_type`, `salary_min`, `salary_max`, `is_remote`, paginasi | FR-LOW-12 |
| GET | `/public/jobs/{id}` | publik/terautentikasi | Detail lowongan terbuka (embedding tidak dikirim) | FR-LOW-12 |

**Contoh validasi gagal publikasi (422):**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Lowongan belum memenuhi syarat publikasi",
    "details": [
      { "field": "criteria", "code": "WEIGHT_TOTAL_NOT_100", "message": "Total bobot indikator harus 100 (sekarang 90)" },
      { "field": "company.verification_status", "code": "COMPANY_NOT_VERIFIED", "message": "Perusahaan belum terverifikasi" }
    ],
    "request_id": "req_123"
  }
}
```

---

## 5. Aturan bisnis dan alur

### 5.1 Draf dan bobot (FR-LOW-01, 03, 04, 05, 11)
- Hanya role `employer` dengan profil perusahaan miliknya yang boleh membuat/mengubah lowongan (`company_id` diambil dari sesi, bukan body).
- `PUT /jobs/{id}/criteria`:
  - Validasi tiap indikator: `type` enum, `description` tidak kosong, `weight` 0–100 (desimal 2 angka), `is_mandatory` boolean; minimal 1 indikator.
  - Simpan daftar secara transaksional (delete-then-insert) — **boleh disimpan walau total bobot ≠ 100 sebagai draf** (validasi total tepat 100 adalah prasyarat publikasi FR-LOW-04), tetapi response mengembalikan `{ total_weight, is_valid: boolean }` agar UI menampilkan peringatan.
  - FR-LOW-05: endpoint/konfigurasi menyediakan templat bobot awal `{ skill: 30, experience: 25, technical: 20, education: 10, special: 10, certification: 5 }` yang dapat diubah HR.
- `PUT /jobs/{id}/skills`: `min_level` nullable 1–5; saat publikasi minimal satu `is_required = true` (FR-LOW-06).
- Validasi gaji: `salary_min <= salary_max`; keduanya boleh null (rahasia) (FR-LOW-11).

### 5.2 Analisis AI (FR-LOW-02, fase 5, async)
- `POST /jobs/{id}/analyze` → enqueue `analyze_job` → `202 {task_id}`.
- Worker memanggil `backend-ai` `POST /internal/v1/jobs/analyze` dengan kebutuhan posisi/draf deskripsi.
- Hasil (`cleaned_description`, `suggested_indicators[]` dengan tipe & bobot usulan) **tidak** langsung menimpa lowongan; dikembalikan sebagai proposal (disimpan sementara pada response task/`jobs` metadata) agar HR dapat menerima/mengubah via `PUT /jobs/{id}` dan `/criteria`.

### 5.3 Publikasi lowongan (FR-LOW-06, 07, 08)
`POST /jobs/{id}/publish`:
1. Cek kepemilikan & status saat ini harus `draft` (atau `closed`? lowongan `open` tidak perlu publikasi ulang).
2. Kumpulkan semua kegagalan validasi (bukan berhenti di satu kesalahan) dan kembalikan 422 bila ada:
   - perusahaan `verification_status = 'verified'` (AC-09);
   - total `job_criteria.weight` tepat `100` (AC-08);
   - `title` terisi;
   - `responsibilities` & `qualifications` tidak kosong;
   - `location` terisi ATAU `is_remote = true`;
   - `job_type` terisi;
   - minimal 1 `job_criteria`;
   - minimal 1 `job_skills` dengan `is_required = true`.
3. Bila valid: dalam transaksi set `status = 'open'`; enqueue **`embed_job`** (embedding dibuat `backend-ai`, disimpan ke `jobs.embedding` oleh worker) — catatan: agar embedding siap saat matching, worker `embed_job` setelah menyimpan vektor meng-enqueue `match` (`trigger: 'job_published'`, `jobId`) (FR-LOW-08) dan `assess_job_risk` (`trigger: 'publish'`). Respons `200 { id, status: 'open', embedding_status: 'processing' }`.
4. Bila perusahaan belum verified, lowongan tetap `draft` dan seluruh alasan ditampilkan (FR-LOW-07, AC-08, AC-09).

### 5.4 Worker `embed_job` (FR-LOW-08)
1. Ambil teks lowongan: `title`, `responsibilities`, `qualifications`, daftar skill, lokasi/job_type (tanpa data atribut sensitif).
2. Panggil `backend-ai` `POST /internal/v1/embeddings` `{ purpose: 'job', text }`.
3. Simpan `jobs.embedding` + `embedding_model_version` (raw SQL pgvector).
4. Enqueue `match` (`trigger: 'job_published'`, `jobId`) dan `assess_job_risk` (`trigger: 'publish'`, `jobId`).
5. Idempotensi: bila lowongan sudah `closed` saat job berjalan, batalkan embedding/matching.

### 5.5 Ubah indikator/bobot pada lowongan `open` (FR-LOW-10)
- Bila `PUT /jobs/{id}/criteria` dijalankan pada status `open`:
  - Simpan perubahan;
  - Catat audit `job.criteria_changed` (sebelum/sesudah, tanpa PII);
  - Enqueue `match` dengan `trigger: 'hr_request'` atau rematch untuk lowongan tersebut agar skor dihitung ulang (TRD-05).
- Bila total bobot menjadi ≠ 100 saat lowongan `open`, tolak perubahan atau wajibkan tetap 100 (keputusan implementasi: **tolak 422** agar skor tetap valid; ubah hanya jika total 100).

### 5.6 Penutupan lowongan (FR-LOW-09)
- `POST /jobs/{id}/close`: set `status='closed'`; lowongan tertutup tidak muncul di `/public/jobs`, ditolak untuk lamaran baru (FR-LAM-04), dan tidak dinilai matching (FR-MAT-03). Lowongan yang sudah punya pelamar tetap dapat dilihat HR untuk riwayat.
- Penutupan karena penghapusan akun perusahaan (UC-24 A1) mengikuti alur ini + notifikasi pelamar.

### 5.7 Pencarian lowongan (FR-LOW-12)
- Hanya `status = 'open'`; filter `q` memakai `search_vector @@ plainto_tsquery('simple', q)` (fallback `ILIKE` bila perlu), `location` (ILIKE), `job_type`, `salary_min/salary_max` (overlap rentang), `is_remote`.
- Paginasi `page`/`limit` (default 20, maks 50); urutan default `created_at DESC`; response tidak memuat `embedding`.
- Endpoint publik boleh diakses tanpa login (SRS A.4 `GET /public/jobs`), tetapi rate-limited.

---

## 6. Keamanan dan observabilitas

- Semua endpoint manajemen lowongan memeriksa kepemilikan `job.company_id` → `company.owner_user_id === userId` (NFR-SEC-03).
- Rate limit endpoint `analyze` per perusahaan/pengguna (NFR-SEC-05).
- Log perubahan status/bobot + audit log untuk publikasi dan perubahan indikator (FR-ANA-06, FR-LOW-10).

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-LOW-01 | Schema Prisma `jobs`, `job_skills`, `job_criteria` (+ `is_remote`, index FTS & pgvector) | backend-api | - | 2 | T-ARC-04 | Migrasi & constraint gaji/level/bobot berjalan |
| T-LOW-02 | API CRUD lowongan draf + `PUT /skills` + `PUT /criteria` (bobot awal FR-LOW-05) | backend-api | frontend | 2 | T-LOW-01 | Validasi gaji, bobot 0–100, total bobot dilaporkan |
| T-LOW-03 | API publikasi: validasi lengkap FR-LOW-06/07, transisi `open`, pemicu embedding/risk/match | backend-api | frontend | 2–4 | T-LOW-02 | AC-08 & AC-09 lolos; semua alasan gagal ditampilkan |
| T-LOW-04 | Worker `embed_job` (panggil `backend-ai` embeddings, simpan `jobs.embedding`, enqueue match & risk) | backend-api | backend-ai | 4 | T-LOW-03, T-AI-03 | Vektor tersimpan; `match` & `assess_job_risk` terpicu |
| T-LOW-05 | Worker `analyze_job` (usulan deskripsi & indikator AI) | backend-api | backend-ai | 5 | T-LOW-02, T-AI-04 | Hasil berupa usulan, tidak menimpa otomatis |
| T-LOW-06 | Pencarian lowongan publik (FTS + filter) & detail lowongan | backend-api | frontend | 2 | T-LOW-01 | Filter q/lokasi/job_type/gaji/remote; hanya `open` |
| T-LOW-07 | Penutupan lowongan + perubahan kriteria pada lowongan `open` (rematch + audit) | backend-api | frontend | 2–4 | T-LOW-03, TRD-05 | FR-LOW-09/10; audit tercatat |
| T-LOW-08 | UI Job Builder (form deskripsi, skill, indikator & bobot interaktif, toggle remote) & pencarian lowongan | frontend | backend-api | 2 | T-LOW-02/03/06 | Total bobot real-time; pesan gagal publikasi lengkap |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-LOW-01, 03, 04, 05, 11, 13 | T-LOW-01, T-LOW-02, T-LOW-08 |
| FR-LOW-02 | T-LOW-05, T-LOW-08 |
| FR-LOW-06, 07, 08 | T-LOW-03, T-LOW-04 |
| FR-LOW-09, 10 | T-LOW-07 |
| FR-LOW-12 | T-LOW-06, T-LOW-08 |
| AC-08, AC-09 | T-LOW-03 |
| NFR-SEC-03, 05 | T-LOW-02, T-LOW-03 |
| NFR-SKL-03 | T-LOW-01, T-LOW-04 |
