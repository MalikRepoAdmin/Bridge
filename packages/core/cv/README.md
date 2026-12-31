# `@bridge/core/cv`

Logika domain modul CV Bridge (TRD-03). Modul ini murni: tidak mengimpor
Prisma, Redis/BullMQ, Cloudinary, atau adapter notifikasi. Penyimpanan berkas
memakai port `FileStorage` (`@bridge/shared`) dan antrean memakai `TaskQueuePort`.

## Cakupan saat ini

- **T-CV-01** — tipe domain `CvRecord` mencakup `embeddingModelVersion` dan
  `deletedAt` (soft delete O-18).
- **T-CV-02** — `createCvService().uploadCv()` / `getCvFileUrl()`:
  validasi ekstensi/MIME/magic bytes/ukuran (PDF/DOCX, maks 5 MB), unggah ke
  storage privat, simpan key opaque di `cvs.file_url`, enqueue `parse_cv`
  dengan `idempotencyKey` deterministik, dan signed URL untuk pemilik/HR pelamar.
- **T-CV-04** — `getCvReview()`, `updateCvReview()`, `approveCv()`:
  - `CvExtractionSchema` memvalidasi `parsed_data` sesuai kontrak
    `cv-extraction.schema.json`; `computeEmptyFields()` menandai bidang kosong.
  - `GET/PUT /cvs/{id}/review` hanya untuk pemilik dan status `success`;
    koreksi disimpan ke `parsed_data` tanpa menyentuh profil (AC-05).
  - `approveCv()` memvalidasi kelengkapan (`degree` pendidikan,
    `experience[].start_date`, rentang tanggal), memanggil port
    `CvProfileMerger.mergeFromCv()` untuk merge field terisi tanpa menimpa data
    lama, lalu enqueue `embed_cv` + `classify_claims` dengan versi hash
    deterministik. Draf CV builder berbentuk `{ summary, sections, missing_info }`
    juga didukung untuk ditinjau/di-approve.
- **T-CV-06** — `requestCvBuilder()` membuat baris `source='builder'` pending
  dan enqueue `build_cv`; `exportCvPdf()` (FR-CV-14) menghasilkan PDF valid
  dari `parsed_data` via `buildCvPdfBuffer()`, mengunggahnya ke storage privat,
  dan mengembalikan signed URL.
- **T-CV-07** — `listMyCvs()`, `getMyCv()`, `deleteCv()`:
  daftar CV non-deleted dengan paginasi; hapus permanen baris + berkas
  Cloudinary bila belum dipakai lamaran, atau soft delete (`cvs.deleted_at`,
  O-18) bila pernah dipakai pada `applications` sehingga HR pelamar tetap dapat
  mengakses berkas.
- Port `CvUploadRateLimiter` (fixed-window per pengguna) untuk endpoint unggah &
  builder.
