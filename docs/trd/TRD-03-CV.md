# TRD-03: Kelola CV dan CV Builder (DFD 3.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul CV |
| Modul SRS | `core/cv` · Paket: `packages/core/cv` |
| Proses DFD | 3.0 Kelola CV (`dfd-level-2-3-cv.md`, `dfd-level-3-3-2-ekstraksi-cv.md`, `dfd-level-3-3-3-tinjau-simpan-cv.md`) |
| Role utama | `backend-api` |
| Role pendukung | `backend-ai` (ekstraksi CV, CV builder, embedding), `frontend` (unggah, tinjauan berdampingan, CV builder) |
| Tabel DB | `cvs` (termasuk `deleted_at` v2.1); `cv_claims` ditulis modul `claims` saat `classify_claims` |
| Job antrean | `parse_cv`, `build_cv`, `embed_cv` |
| Kebutuhan | FR-CV-01..14; NFR-SEC-06; NFR-KIN-02, 03; NFR-PRV-05; NFR-AI-01..08; AC-05, AC-06, AC-07, AC-18 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

- Menerima unggahan CV (PDF/DOCX, maks 5 MB) ke Cloudinary privat, memproses ekstraksi teks + struktur secara asinkron lewat `backend-ai`, menampilkan hasil untuk ditinjau/dikoreksi pengguna sebelum disimpan ke profil.
- Membuat embedding CV melalui `backend-ai`, menyimpan vektor di `cvs.embedding` (PostgreSQL + pgvector) milik `backend-api`, lalu memicu matching (`cv_ready`) dan klasifikasi klaim (`classify_claims`).
- Menyediakan CV builder (fase 4) dan ekspor PDF (fase 5, opsional).
- Soft delete CV yang sudah dipakai melamar (O-18, `cvs.deleted_at`).

**Batas kepemilikan:**
- `backend-ai` (`packages/ai`): ekstraksi CV, penyusunan draf CV builder, pembuatan vektor embedding. Tidak menyimpan data CV/vektor dan tidak punya DB domain.
- `backend-api`: validasi berkas, storage Cloudinary, status parsing, review & approve, penyimpanan `cvs.embedding`, pgvector, soft delete.

---

## 2. Daftar kebutuhan (SRS §4.3)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-CV-01 | Terima PDF/DOCX ≤ 5 MB, validasi ekstensi & isi, simpan di object storage privat | Wajib | 3 |
| FR-CV-02 | CV builder menyusun CV dari profil dengan bantuan AI; ditinjau sebelum simpan | Wajib | 4 |
| FR-CV-03 | Proses CV asinkron lewat antrean; status `pending/processing/success/failed` | Wajib | 3 |
| FR-CV-04 | Ekstrak teks dari PDF dan DOCX berteks | Wajib | 3 |
| FR-CV-05 | OCR untuk CV pindaian/gambar (opsional/penting) | Penting | 3 |
| FR-CV-06 | LLM mengekstrak pendidikan, pengalaman, keterampilan, sertifikasi ke skema tetap | Wajib | 3 |
| FR-CV-07 | Validasi keluaran LLM terhadap skema; retry 1x; bila tetap gagal `failed` | Wajib | 3 |
| FR-CV-08 | Isi CV diperlakukan sebagai data, bukan instruksi (anti prompt injection) | Wajib | 3 |
| FR-CV-09 | Tampilkan hasil ekstraksi untuk ditinjau; bidang kosong ditandai; belum masuk profil sebelum approve | Wajib | 3 |
| FR-CV-10 | Setelah approve: simpan `parsed_data`, update profil hanya field yang disetujui | Wajib | 3 |
| FR-CV-11 | Buat embedding CV disetujui, simpan, beri sinyal matching | Wajib | 4 |
| FR-CV-12 | Parsing gagal → arahkan ke CV builder/formulir manual, tidak memblokir fitur lain | Wajib | 3 |
| FR-CV-13 | Banyak CV, pilih satu untuk melamar, hapus CV (termasuk berkas) | Wajib | 3 |
| FR-CV-14 | Unduh CV hasil CV builder sebagai PDF | Opsional | 5 |

---

## 3. Model data (`cvs`)

```prisma
model Cv {
  id          String    @id @default(uuid()) @db.Uuid
  seekerId    String    @map("seeker_id") @db.Uuid
  source      CvSource  // upload | builder
  fileUrl     String?   @map("file_url")       // key/storage ref Cloudinary (private)
  parsedData  Json?     @map("parsed_data")    // data terstruktur hasil approve
  parseStatus ParseStatus @default(pending) @map("parse_status") // pending|processing|success|failed
  embedding   Unsupported("vector(1536)")?     // pgvector; dimensi mengikuti model embedding terpilih
  embeddingModelVersion String? @map("embedding_model_version")
  createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz
  deletedAt   DateTime? @map("deleted_at") @db.Timestamptz // O-18 soft delete

  seeker      SeekerProfile @relation(fields: [seekerId], references: [id])
  claims      CvClaim[]

  @@index([seekerId, deletedAt])
  @@map("cvs")
}

enum CvSource { upload builder }
enum ParseStatus { pending processing success failed }
```

- Indeks vektor dibuat manual di migrasi SQL:

```sql
CREATE INDEX idx_cvs_embedding ON cvs USING hnsw (embedding vector_cosine_ops);
```

- **Dimensi vektor** harus sama dengan model embedding yang dipakai `backend-ai` (mis. 1536 untuk `text-embedding-3-small`); bila model berubah, `embedding_model_version` menandai baris yang perlu di-embed ulang. Untuk fleksibilitas dimensi, gunakan `vector(1536)` sesuai provider awal; dokumentasikan di TRD-13.
- `file_url` tidak dikirim ke frontend; API mengembalikan signed URL berumur pendek dari `packages/storage`.
- Skema `parsed_data` mengikuti SRS §8.3 (education, experience, skills, certifications).

---

## 4. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| POST | `/cvs` | seeker | Upload PDF/DOCX (multipart) → `202 {task_id, cv_id}` | FR-CV-01, 03, 18 |
| POST | `/cvs/builder` | seeker | Minta CV builder AI → `202 {task_id, cv_id}` | FR-CV-02 |
| GET | `/cvs` | seeker | Daftar CV milik sendiri (exclude soft-deleted) | FR-CV-13 |
| GET | `/cvs/{id}` | seeker (pemilik) | Metadata + `parse_status` | FR-CV-03 |
| GET | `/cvs/{id}/review` | seeker (pemilik) | Hasil ekstraksi + teks asli (tanda field kosong) | FR-CV-09 |
| PUT | `/cvs/{id}/review` | seeker (pemilik) | Simpan koreksi sebelum approve | FR-CV-09 |
| POST | `/cvs/{id}/approve` | seeker (pemilik) | Setujui → simpan `parsed_data`, update profil, enqueue `embed_cv` → `202 {task_id}` | FR-CV-10, 11 |
| GET | `/cvs/{id}/file` | pemilik; HR pelamar | `{url}` signed URL berumur pendek | NFR-SEC-06 |
| POST | `/cvs/{id}/export-pdf` | seeker (pemilik) | Unduh PDF CV builder | FR-CV-14 |
| DELETE | `/cvs/{id}` | seeker (pemilik) | Soft delete bila dipakai lamaran; permanen + hapus Cloudinary bila tidak | FR-CV-13, O-18 |
| GET | `/tasks/{taskId}` | pemilik tugas | Status parsing/embedding (`pending/processing/success/failed`) | NFR-KIN-02 |

**Response `POST /cvs`:** `202 { "task_id": "uuid", "cv_id": "uuid" }` dalam < 2 detik (NFR-KIN-02, AC-18).
**Error:** `415 UNSUPPORTED_MEDIA_TYPE` (bukan PDF/DOCX), `413 PAYLOAD_TOO_LARGE` (>5 MB), `422 VALIDATION_ERROR` (magic bytes/isi tidak sesuai), `429 RATE_LIMITED`.

---

## 5. Alur & logika bisnis

### 5.1 Upload CV (`POST /cvs`) — FR-CV-01, 03
1. Autentikasi seeker; terima multipart file (maks 5 MB).
2. Validasi ekstensi `.pdf`/`.docx`, MIME, dan magic bytes (`%PDF-` atau `PK\x03\x04`) — NFR-SEC-06.
3. Buat `cvs` row: `seeker_id`, `source='upload'`, `parse_status='pending'`, `file_url=null`.
4. Upload ke Cloudinary privat (`bridge/cvs/{cvId}/{randomName}`) via `packages/storage.uploadPrivate`; simpan key di `file_url`.
5. Enqueue `parse_cv` dengan `jobId` deterministik (mis. `parse_cv_${cvId}_${uploadHash}`) → respons `202 {task_id, cv_id}`.
6. Bila upload storage gagal: hapus row atau tandai `failed`; kembalikan error `503` agar pengguna dapat mencoba lagi.

### 5.2 Worker `parse_cv` — FR-CV-04..08, 12
1. Set `parse_status='processing'`; catat audit/log.
2. Unduh buffer file dari Cloudinary privat.
3. Ekstraksi teks lokal di `backend-api`:
   - PDF berteks: `pdf-parse`/`pdfjs-dist`;
   - DOCX: `mammoth`;
   - PDF pindaian/gambar: OCR opsional (`tesseract.js`) bila tersedia; bila gagal/kosong → `failed`.
4. Bersihkan teks; batasi maksimal 20.000 karakter (Lampiran B).
5. Panggil `backend-ai` `POST /internal/v1/cv/parse` dengan `{ text, request_id }` (teks dibungkus penanda data; instruksi prompt melarang mengikuti perintah di dalam CV — FR-CV-08).
6. Validasi keluaran terhadap JSON Schema `cv-extraction.schema.json`; jika tidak valid, `backend-ai` sudah retry 1x; bila tetap gagal → `parse_status='failed'` (FR-CV-07, AC-06).
7. Simpan `parsed_data` mentah hasil ekstraksi (belum masuk profil), `parse_status='success'`.
8. Bila `failed`: frontend menampilkan alur A2/A3 — arahkan ke CV builder/formulir manual (FR-CV-12), tidak memblokir fitur lain.
9. Timeout job 60 detik (NFR-KIN-03).

### 5.3 Tinjau, koreksi, approve — FR-CV-09, 10
- `GET /cvs/{id}/review` mengembalikan `{ parsed_data, source_text?, empty_fields: [...], parse_status }`.
- `PUT /cvs/{id}/review` menyimpan draf koreksi pada `parsed_data` (belum update profil).
- `POST /cvs/{id}/approve`:
  1. Wajib `parse_status='success'`.
  2. Validasi ulang bentuk `parsed_data`; pastikan field tanggal wajib yang kosong diminta saat review (catatan SRS `experiences.start_date`).
  3. Simpan `parsed_data` final pada `cvs`.
  4. Panggil antarmuka publik modul `profiles` untuk **merge hanya field yang disetujui pengguna** (tidak menimpa data lama yang tidak dipilih — FR-CV-10).
  5. Enqueue `embed_cv` (async) dan `classify_claims` (modul `claims`) → respons `202`.
  6. Sebelum approve, profil tidak berubah (AC-05).

### 5.4 Worker `embed_cv` — FR-CV-11
1. Ambil teks CV yang sudah disetujui dari `parsed_data` (fallback teks ekstraksi).
2. **Sanitasi atribut dilindungi** (FR-MAT-17): buang jenis kelamin, agama, suku, usia/tanggal lahir, status pernikahan, foto, disabilitas.
3. Panggil `backend-ai` `POST /internal/v1/embeddings` `{ purpose: 'cv', text }` → `{ model_version, dimension, embedding: number[] }`.
4. Simpan `cvs.embedding` (pgvector literal / Prisma raw query) + `embedding_model_version`.
5. Enqueue `match` dengan `trigger: 'cv_ready'`, `seekerId` (FR-MAT-01).
6. Idempotensi: jika `embedding_model_version` sama dan teks/tidak ada perubahan, boleh lewati panggilan ulang (NFR-AI-08).

### 5.5 CV Builder & ekspor PDF — FR-CV-02, 14
- `POST /cvs/builder` membuat row `cvs(source='builder', parse_status='pending')`, enqueue `build_cv`.
- Worker memanggil `backend-ai` (`POST /internal/v1/cv/build`) dengan data profil yang disetujui; menyimpan draf terstruktur ke `parsed_data`; status `success`.
- Pengguna meninjau/mengedit di UI lalu approve seperti alur normal (memperbarui profil dan memicu embedding).
- `POST /cvs/{id}/export-pdf` (fase 5 opsional): render templat HTML→PDF di backend-api (mis. Puppeteer/Playwright) dan kembalikan signed URL atau stream PDF.

### 5.6 Hapus CV — FR-CV-13, O-18
- Cek keberadaan di `applications.cv_id` (query lewat antarmuka modul `applications`).
- Jika **dipakai** lamaran: set `cvs.deleted_at = now()` (soft delete); sembunyikan dari `GET /cvs`; file tetap ada untuk HR pelamar; hapus permanen hanya saat akun dihapus sesuai retensi.
- Jika **tidak dipakai**: hapus file Cloudinary (`packages/storage.delete`), hapus baris (atau soft delete + purge terjadwal).
- Hapus `cv_claims` terkait bila CV dihapus permanen.

---

## 6. Integrasi AI (kontrak ke `backend-ai`)

| Endpoint internal | Input | Output | Validasi/Guardrail |
|---|---|---|---|
| `POST /internal/v1/cv/parse` | `{ text, request_id }` | `{ model_version, data: { education[], experience[], skills[], certifications[] } }` | skema tetap, suhu rendah, teks dibungkus penanda data, retry 1x (FR-CV-07/08) |
| `POST /internal/v1/embeddings` | `{ purpose: 'cv'|'job', text }` | `{ model_version, dimension, embedding }` | teks sudah disanitasi oleh `backend-api`; tanpa DB |
| `POST /internal/v1/cv/build` | `{ profile, request_id }` | `{ model_version, cv: { ...skema } }` | tidak menambah fakta baru |

Penanganan gagal (NFR-AND-04): `5xx`/timeout → worker retry exponential backoff 3x lalu DLQ; `parse_status` tetap `pending`/`processing`/`failed` dengan pesan; pengguna dapat memakai CV builder/manual.

---

## 7. Keamanan, privasi, observabilitas

- Hanya pemilik CV atau HR pelamar lowongan terkait yang dapat meminta `GET /cvs/{id}/file`; signed URL TTL pendek (NFR-SEC-06).
- File tidak pernah disajikan publik; nama file acak; validasi MIME + magic bytes.
- Log tidak memuat isi CV (NFR-SEC-11); log berisi `cv_id`, `task_id`, `request_id`, durasi.
- Enkripsi at-rest file CV & kolom sensitif (NFR-PRV-05).
- Metrik: durasi parsing/embedding, laju gagal parsing, token/biaya LLM.

---

## 8. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-CV-01 | Schema Prisma `cvs` (+ `deleted_at`, `embedding`, `embedding_model_version`) + index pgvector | backend-api | - | 3 | T-ARC-04 | Migrasi + HNSW index; `deleted_at` tersedia |
| T-CV-02 | API `POST /cvs` (multipart), validasi MIME/magic bytes/ukuran, upload Cloudinary, enqueue `parse_cv`, `GET /tasks` | backend-api | frontend, backend-api (storage/queue) | 3 | T-CV-01, T-ARC-08, T-ARC-06 | AC-18 (202 < 2 dtk); file privat & signed URL |
| T-CV-03 | Worker `parse_cv`: ekstraksi PDF/DOCX + OCR opsional + pemanggilan `/internal/v1/cv/parse` + validasi + retry 1x | backend-api | backend-ai | 3 | T-CV-02, T-AI-02 | AC-06, AC-07, AC-05; NFR-KIN-03 |
| T-CV-04 | API `GET/PUT /cvs/{id}/review`, `POST /cvs/{id}/approve` (merge field terpilih ke profil) | backend-api | frontend, (TRD-02) | 3 | T-CV-03 | AC-05 lolos; hanya field disetujui menimpa profil |
| T-CV-05 | Worker `embed_cv`: sanitasi atribut dilindungi + panggil embedding + simpan `cvs.embedding` + enqueue `match` | backend-api | backend-ai | 4 | T-CV-04, T-AI-03 | Vektor tersimpan; sinyal `cv_ready` masuk antrean |
| T-CV-06 | CV builder (`build_cv`) + review + ekspor PDF opsional | backend-api | backend-ai, frontend | 4–5 | T-CV-05, T-AI-02 | FR-CV-02, 14; pengguna meninjau sebelum simpan |
| T-CV-07 | Manajemen banyak CV, hapus CV (soft/hard), akses file HR | backend-api | frontend | 3 | T-CV-04 | FR-CV-13, O-18; HR hanya CV pelamar |
| T-CV-08 | UI unggah CV, status async, halaman tinjau berdampingan, CV builder, daftar CV | frontend | backend-api | 3–4 | T-CV-02/04/06/07 | Bidang kosong ditandai; alur gagal → CV builder |

---

## 9. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-CV-01, 03, 04, 05 | T-CV-02, T-CV-03, T-CV-08 |
| FR-CV-02, 14 | T-CV-06, T-CV-08 |
| FR-CV-06, 07, 08 | T-CV-03, T-AI-02 |
| FR-CV-09, 10 | T-CV-04, T-CV-08 |
| FR-CV-11 | T-CV-05 |
| FR-CV-12 | T-CV-03, T-CV-08 |
| FR-CV-13 | T-CV-07, T-CV-08 |
| AC-05, AC-06, AC-07, AC-18 | T-CV-02, T-CV-03, T-CV-04 |
| NFR-SEC-06; NFR-PRV-05 | T-CV-02, T-CV-07 |
| NFR-KIN-02, 03 | T-CV-02, T-CV-03 |
