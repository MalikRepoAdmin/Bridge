# `@bridge/core/applications`

Logika domain Lamaran, Safe Template Autofill + Diff Review, dan seleksi
kandidat (TRD-06, DFD 6.0). Modul murni: tidak mengimpor Prisma, BullMQ/ioredis,
atau adapter layanan luar; adapter berada di `apps/api`.

## Cakupan

- **T-LAM-01/02** — tipe domain `Application`, `ApplicationStatusHistory`,
  `ApplicationDraft`, state machine transisi status (`submitted → screening →
  interview → accepted`, `rejected` dari tahap `submitted`/`screening`/`interview`),
  validasi kirim lamaran (CV milik pengguna & `parse_status=success`, lowongan
  `open`, belum pernah melamar, `confirmed=true`, draf `approved` +
  `DRAFT_NOT_APPROVED`), riwayat awal `submitted`, audit
  `application.submitted`, notifikasi in-app/email, dan sinyal matching
  `application_created`.
- **T-LAM-03** — `requestCoverLetter()` memvalidasi lowongan open + CV pengguna
  dan meng-enqueue job `draft_cover_letter` (202 `{ task_id }`); worker
  memanggil `POST /internal/v1/applications/cover-letter` dan tidak pernah
  mengirim lamaran otomatis.
- **T-LAM-04** — `buildAutofillDraft()` menyusun `content` + `diff` (`+`/`~`/`-`)
  hanya dari fakta profil & `parsed_data` CV tanpa AI/fakta baru; klaim
  `UNVERIFIED_CLAIM` ditahan otomatis (`held_claims`, `held_claim_ids`,
  `held:true`) dan tidak masuk nilai `after`; `applyDraftChanges()` mendukung
  `accept`/`edit`/`reject`, `release_claim_ids` satu per satu (tetap berstatus
  `UNVERIFIED_CLAIM`/label belum terverifikasi), serta membatalkan approval
  (kembali `pending_review`, `approved_at=null`) setiap kali isi berubah
  setelah approved (FR-AFL-05 / AC-24).
- **T-LAM-05** — `updateApplicationStatus()` memeriksa kepemilikan HR lowongan
  lalu transisi FR-LAM-08; transisi tidak sah → `422 INVALID_STATUS_TRANSITION`
  tanpa mengubah data. Perubahan sah menulis status + riwayat, audit
  `application.status_changed`, serta notifikasi in-app/email
  `application.status_changed`.
- **T-LAM-06** — `listMyApplications()` / `getMyApplicationDetail()`
  (kepemilikan seeker, riwayat terurut waktu, saran tindak lanjut deterministik)
  dan `listJobApplicants()` untuk HR pemilik lowongan (data lamaran, ringkasan
  seeker, hasil matching atau `null` = belum dinilai, klaim CV, signed URL CV).
- **Rate limiter** — port `ApplicationRateLimiter` (`submit`, `cover_letter`)
  dengan default 10 permintaan / 900 detik.
