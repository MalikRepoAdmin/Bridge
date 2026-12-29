# `@bridge/core/cv`

Logika domain modul CV Bridge (TRD-03). Modul ini murni: tidak mengimpor
Prisma, Redis/BullMQ, Cloudinary, atau adapter notifikasi. Penyimpanan berkas
memakai port `FileStorage` (`@bridge/shared`) dan antrean memakai `TaskQueuePort`.

## Cakupan saat ini

- **T-CV-02** — `createCvService`:
  - `uploadCv()` memvalidasi ekstensi/MIME/magic bytes/ukuran (PDF/DOCX, maks
    5 MB) sebelum membuat baris `cvs` berstatus `pending` dengan `source='upload'`.
  - Mengunggah berkas ke storage privat (`bridge/cvs/{cvId}/{randomName}`) dan
    menyimpan key opaque di `cvs.file_url` (tidak pernah dikirim ke frontend).
  - Meng-enqueue job `parse_cv` dengan `idempotencyKey` deterministik
    `parse_cv_{cvId}_{sha256(file)}` dan payload `{ cvId, fileKey, uploadHash }`.
  - Mengembalikan `{ task_id, cv_id }`; bila storage/antrean gagal, baris dan
    berkas dibersihkan lalu melempar `503`.
  - `getCvFileUrl()` membuat signed URL berumur pendek untuk pemilik CV atau HR
    pelamar lowongan terkait.
- **T-CV-01** — tipe domain `CvRecord` mencakup `embeddingModelVersion` dan
  `deletedAt` (soft delete O-18).
- Port `CvUploadRateLimiter` (fixed-window per pengguna) untuk endpoint unggah.
