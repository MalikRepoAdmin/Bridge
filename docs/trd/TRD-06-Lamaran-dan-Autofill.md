# TRD-06: Lamaran, Seleksi, dan Safe Autofill Diff Review (DFD 6.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Lamaran dan Seleksi |
| Modul SRS | `core/applications` · Paket: `packages/core/applications` |
| Proses DFD | 6.0 Lamaran dan Seleksi (`dfd-level-2-6-lamaran.md`, `dfd-level-3-6-2-kirim-lamaran.md`, `dfd-level-3-6-4-ubah-status.md`) + SRS §4.12 Safe Template Autofill |
| Role utama | `backend-api` |
| Role pendukung | `backend-ai` (draf surat lamaran FR-LAM-01, susunan kalimat autofill), `frontend` (form lamar, Diff Review, riwayat/status, daftar pelamar HR) |
| Tabel DB | `applications`, `application_status_history`, `application_drafts` (milik `applications`) |
| Job antrean | `draft_cover_letter` |
| Kebutuhan | FR-LAM-01..15; FR-AFL-01..05; NFR-SEC-03; NFR-AND-02, 03; AC-13, AC-14, AC-15, AC-23, AC-24 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

- Menerima lamaran dengan validasi ketat (CV milik pelamar, lowongan `open`, belum pernah melamar, persetujuan tersedia).
- Draf surat lamaran AI (opsional via `backend-ai`) yang wajib disetujui pengguna sebelum dikirim.
- **Safe Template Autofill + Diff Review** (SRS §4.12): mengisi lamaran dari profil + CV tersetujui tanpa menambah fakta baru, menampilkan diff `+`/`~`/`-`, menahan klaim `UNVERIFIED_CLAIM`, dan membatalkan persetujuan bila isi berubah.
- Pengelolaan status lamaran oleh HR (state machine ketat, hanya pemilik lowongan) + riwayat + audit + notifikasi (email/in-app).
- Pelacakan status & riwayat oleh pencari kerja.

**Keputusan terkait:** status `withdrawn` (FR-LAM-15) ditunda (O-07); AI dilarang mengubah status lamaran/menetapkan keputusan (FR-LAM-11); approval hasil AI (surat lamaran, autofill) adalah alur review frontend–backend sebelum lamaran dikirim.

---

## 2. Daftar kebutuhan (SRS §4.6 & §4.12)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-LAM-01 | LLM membuat draf surat lamaran dari CV & detail lowongan | Penting | 4 |
| FR-LAM-02 | Surat opsional/bisa tulis sendiri; tidak terkirim sebelum disetujui | Wajib | 2 |
| FR-LAM-03 | Kirim lamaran dengan CV terpilih + surat (bila ada) | Wajib | 2 |
| FR-LAM-04 | Validasi: CV & persetujuan ada, lowongan `open`, CV milik pengguna, belum pernah melamar | Wajib | 2 |
| FR-LAM-05 | Setelah `submitted`: kirim konfirmasi + sinyal lamaran baru ke matching; penolakan berisi alasan | Wajib | 2 |
| FR-LAM-06 | HR melihat daftar pelamar per lowongan beserta skor, alasan, CV, surat lamaran | Wajib | 2 |
| FR-LAM-07 | HR mengubah status lamaran disertai catatan | Wajib | 2 |
| FR-LAM-08 | Transisi sah: `submitted → screening → interview → accepted`, `rejected` dari tahap mana pun | Wajib | 2 |
| FR-LAM-09 | Hanya HR pemilik lowongan yang dapat mengubah status | Wajib | 2 |
| FR-LAM-10 | Setiap perubahan status menambah 1 riwayat + 1 audit log | Wajib | 2 |
| FR-LAM-11 | AI tidak boleh mengubah status atau menetapkan keputusan penerimaan | Wajib | 2 |
| FR-LAM-12 | Pencari kerja melihat status & riwayat lamarannya | Wajib | 2 |
| FR-LAM-13 | Saran tindak lanjut sesuai status lamaran | Penting | 5 |
| FR-LAM-14 | Notifikasi email saat status lamaran berubah | Penting | 5 |
| FR-LAM-15 | Tarik lamaran (`withdrawn`) — ditunda (O-07) | Opsional | 5 |
| FR-AFL-01 | Autofill templat lamaran dari profil & CV tanpa menambah fakta baru | Wajib | 4 |
| FR-AFL-02 | Tampilkan diff sebelum pengiriman (`+`, `~`, `-`) | Wajib | 4 |
| FR-AFL-03 | Klaim `UNVERIFIED_CLAIM` ditahan otomatis; lepas manual satu per satu dengan label tetap | Wajib | 4 |
| FR-AFL-04 | Pengguna dapat menerima, mengubah, atau menolak tiap perubahan | Wajib | 4 |
| FR-AFL-05 | Lamaran tidak terkirim sebelum persetujuan akhir; perubahan setelah approval membatalkan approval | Wajib | 4 |

---

## 3. Model data

```prisma
model Application {
  id        String            @id @default(uuid()) @db.Uuid
  jobId     String            @map("job_id") @db.Uuid
  seekerId  String            @map("seeker_id") @db.Uuid
  cvId      String            @map("cv_id") @db.Uuid
  coverLetter String?         @map("cover_letter")
  status    ApplicationStatus @default(submitted)
  appliedAt DateTime          @default(now()) @map("applied_at") @db.Timestamptz

  history   ApplicationStatusHistory[]

  @@unique([jobId, seekerId]) // AC-13
  @@index([jobId, status])
  @@map("applications")
}

enum ApplicationStatus { submitted screening interview accepted rejected }

model ApplicationStatusHistory {
  id            String            @id @default(uuid()) @db.Uuid
  applicationId String            @map("application_id") @db.Uuid
  status        ApplicationStatus
  changedBy     String?           @map("changed_by") @db.Uuid
  note          String?
  changedAt     DateTime          @default(now()) @map("changed_at") @db.Timestamptz
  @@index([applicationId, changedAt])
  @@map("application_status_history")
}

model ApplicationDraft {
  id         String    @id @default(uuid()) @db.Uuid
  jobId      String    @map("job_id") @db.Uuid
  seekerId   String    @map("seeker_id") @db.Uuid
  cvId       String    @map("cv_id") @db.Uuid
  content    Json      // isi formulir final draf: field -> { value, source, held_claims[] }
  diff       Json      // daftar perubahan: [{ field, op: '+|~|-', before, after, source, held_claim_ids[] }]
  status     DraftStatus @default(pending_review) // pending_review | approved | discarded
  createdAt  DateTime  @default(now()) @map("created_at") @db.Timestamptz
  approvedAt DateTime? @map("approved_at") @db.Timestamptz
  @@index([seekerId, jobId])
  @@map("application_drafts")
}

enum DraftStatus { pending_review approved discarded }
```

Catatan O-18: `applications.cv_id` merujuk `cvs.id`; CV yang sudah dipakai lamaran memakai soft delete (`cvs.deleted_at`) sehingga relasi tidak putus.

---

## 4. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| POST | `/jobs/{id}/cover-letter` | seeker | Minta draf surat lamaran AI → `202 {task_id, draft?}` | FR-LAM-01 |
| POST | `/jobs/{id}/application-drafts` | seeker | Buat draf autofill + diff dari profil/CV → `201 {draft}` | FR-AFL-01, 02, 03 |
| PATCH | `/application-drafts/{id}` | seeker (pemilik) | Terima/ubah/tolak perubahan, lepas klaim ditahan; mengubah approval me-reset status ke `pending_review` | FR-AFL-03, 04, 05 |
| POST | `/jobs/{id}/applications` | seeker | Kirim lamaran (`cv_id`, `cover_letter?`, `draft_id?`, konfirmasi setuju) → `201 {application}` atau tolak dengan alasan | FR-LAM-02..05 |
| GET | `/me/applications` | seeker | Daftar lamaran + status terakhir | FR-LAM-12 |
| GET | `/me/applications/{id}` | seeker (pemilik) | Detail, status, riwayat, saran tindak lanjut | FR-LAM-12, 13 |
| GET | `/jobs/{id}/applications` | employer (pemilik) | Daftar pelamar beserta skor, alasan, CV signed URL, surat | FR-LAM-06 |
| PATCH | `/applications/{id}/status` | employer (pemilik lowongan) | `{status, note}` ubah status + riwayat + audit + notifikasi | FR-LAM-07..10, 14 |

---

## 5. Aturan bisnis dan alur

### 5.1 Draf surat lamaran (FR-LAM-01, 02)
- `POST /jobs/{id}/cover-letter`: validasi lowongan `open` & pengguna punya CV; enqueue `draft_cover_letter` → `202 {task_id}`.
- Worker memanggil `backend-ai` `POST /internal/v1/applications/cover-letter` dengan data CV + detail lowongan (tanpa atribut dilindungi). Hasil teks draf disimpan/dikembalikan sebagai usulan; pengguna dapat mengedit atau menulis sendiri.
- LLM tidak tersedia → pengguna tetap bisa melamar tanpa surat atau menulis manual (UC-09 A2).

### 5.2 Autofill + Diff Review (FR-AFL-01..05)
1. `POST /jobs/{id}/application-drafts` (sinkron/cepat, tanpa LLM wajib):
   - Kumpulkan fakta dari profil + CV berstatus `success` & `parsed_data` (sumber: `profiles`/`cv` interface).
   - Susun `content` field lamaran (data diri, ringkasan, pengalaman, pendidikan, skill, jawaban pertanyaan templat bila ada) **hanya dari fakta tersedia**; field tanpa fakta → kosong/null (tidak ditambah AI).
   - Ambil status klaim CV dari modul `claims` (`cv_claims`). Semua klaim `UNVERIFIED_CLAIM` ditandai di `held_claims` dan **ditahan otomatis** (tidak masuk `after` diff final / ditandai `held` pada diff) — FR-AFL-03, AC-23.
   - Buat `diff`: array perubahan dengan `op`: `+` (ditambah), `~` (diubah), `-` (dihapus) relatif terhadap templat kosong/profil (FR-AFL-02).
   - Simpan `application_drafts.status='pending_review'`.
2. `PATCH /application-drafts/{id}`:
   - Menerima aksi per field/perubahan (`accept`, `edit`, `reject`) oleh pemilik draf (FR-AFL-04).
   - Lepas klaim ditahan: hanya satu per satu (`release_claim_ids`), tetap berlabel `belum terverifikasi` (FR-AFL-03).
   - **Setiap perubahan setelah status `approved` membatalkan `approved_at` dan mengubah status kembali ke `pending_review`** (FR-AFL-05, AC-24).
3. Saat `POST /jobs/{id}/applications` dengan `draft_id`:
   - Wajib `draft.status = 'approved'` dan `draft.approved_at` masih valid; bila belum → 422 `DRAFT_NOT_APPROVED`; bila isi berubah setelah approval → ditolak sesuai FR-AFL-05.
   - Wajib tidak ada `UNVERIFIED_CLAIM` yang masih ditahan pada isi yang dikirim (kecuali sudah dilepas eksplisit oleh pengguna).
   - LLM opsional hanya untuk menyusun kalimat; fakta & diff tetap dihitung kode `backend-api` (NFR-AI-05).

### 5.3 Pengiriman lamaran (FR-LAM-02..05)
`POST /jobs/{id}/applications`:
1. Ambil `seeker_id` dari sesi; validasi:
   - `cv_id` milik seeker, `parse_status='success'` (atau CV builder disetujui), belum dihapus (`deleted_at IS NULL`);
   - lowongan ada & `status='open'`;
   - belum ada baris `applications` untuk (`job_id`, `seeker_id`) → tolak `409 CONFLICT` (AC-13);
   - pengguna sudah menyetujui pengiriman lamaran (bukan auto-send oleh AI).
2. Insert `applications` status `submitted` (`applied_at=now`) + baris awal `application_status_history` (`status=submitted`, `changed_at=now`).
3. Catat audit `application.submitted`.
4. Kirim konfirmasi (in-app + email Brevo) ke pencari kerja (FR-LAM-05, TRD-14).
5. Enqueue `match` (`trigger='application_created'`, `jobId`, `seekerId`) agar pasangan ini dinilai/diperbarui (FR-LAM-05).
6. Bila validasi gagal: 422/409 dengan alasan jelas; tidak ada data lamaran yang tersimpan.

### 5.4 Daftar pelamar HR (FR-LAM-06)
- `GET /jobs/{id}/applications` hanya untuk pemilik lowongan (`company.owner_user_id === userId`).
- Menggabungkan data lamaran + `match_results` terkait (skor total, cakupan, status wajib, alasan ringkas) + signed URL CV (`GET /cvs/{id}/file`) + `cover_letter`.
- Jika penilaian belum ada → tampilkan "belum dinilai" (tidak menolak permintaan).

### 5.5 Perubahan status oleh HR (FR-LAM-07..11, 14)
- Validasi transisi (FR-LAM-08):
  - `submitted → screening`
  - `screening → interview`
  - `interview → accepted`
  - `{submitted, screening, interview} → rejected`
  - Perpindahan lain (termasuk mundur, `accepted → rejected`, atau dari `rejected`) → `422 INVALID_STATUS_TRANSITION` tanpa mengubah data (AC-14).
- Validasi kepemilikan: application → job → company.owner_user_id = userId (FR-LAM-09, AC-14).
- Transaksi:
  1. Update `applications.status`.
  2. Insert `application_status_history` dengan `status`, `changed_by`, `note`, `changed_at` (FR-LAM-10, AC-15).
  3. Panggil `audit.record` (`application.status_changed`, entity `applications`, dengan status lama/baru di metadata).
  4. Kirim notifikasi in-app + email Brevo ke pencari kerja (FR-LAM-14).
- **AI tidak pernah** memanggil endpoint ini atau mengubah status (FR-LAM-11; tool `change_application_status` tidak terdaftar di TRD-12).

### 5.6 Pelacakan & saran (FR-LAM-12, 13)
- `GET /me/applications` & `GET /me/applications/{id}` mengembalikan status, riwayat terurut waktu, dan saran tindak lanjut statis/deterministik sesuai status (contoh: `submitted` → "Pantau notifikasi", `interview` → "Siapkan latihan wawancara", `rejected` → "Tingkatkan skill gap").

---

## 6. Keamanan, privasi, observabilitas

- Otorisasi objek ketat di setiap endpoint (NFR-SEC-03): seeker hanya lamarannya; HR hanya lowongan perusahaannya.
- CV & surat lamaran tidak pernah dikirim ke pengguna yang tidak berhak; signed URL TTL pendek.
- Layanan AI hanya menerima data yang diperlukan; atribut dilindungi disaring sebelum LLM (FR-MAT-17/FR-AFL-01).
- Log memuat `application_id`, `job_id`, `status_from`, `status_to`; tidak memuat isi surat lamaran/PII mentah.
- Rate limit kirim lamaran (NFR-SEC-05) & endpoint cover-letter.

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-LAM-01 | Schema Prisma `applications`, `application_status_history`, `application_drafts` + unique (job_id, seeker_id) | backend-api | - | 2 | T-ARC-04 | Migrasi; unique & index lamaran berjalan |
| T-LAM-02 | API kirim lamaran (validasi CV/lowongan/duplikat/approval) + riwayat awal + trigger match & notifikasi | backend-api | frontend | 2 | T-LAM-01, TRD-03, TRD-14 | AC-13 lolos; 202/201 sesuai; sinyal matching & notifikasi terpicu |
| T-LAM-03 | Worker `draft_cover_letter` + integrasi `backend-ai` | backend-api | backend-ai | 4 | T-LAM-02, T-AI-05 | Draf dihasilkan via AI; tidak terkirim otomatis |
| T-LAM-04 | API `application-drafts` autofill + diff + tahan klaim UNVERIFIED_CLAIM + invalidasi approval saat berubah | backend-api | frontend, backend-api (claims) | 4 | T-LAM-01, TRD-11 | AC-23, AC-24 lolos; tanpa fakta tambahan dari AI |
| T-LAM-05 | API ubah status HR (state machine + kepemilikan) + riwayat + audit + notifikasi email/in-app | backend-api | frontend | 2 | T-LAM-01, T-ANA-02, T-NOT-03 | AC-14, AC-15 lolos; FR-LAM-14 terkirim |
| T-LAM-06 | API daftar pelamar HR + detail + pelacakan & riwayat seeker + saran tindak lanjut | backend-api | frontend | 2–5 | T-LAM-02, TRD-05 | FR-LAM-06, 12, 13; data skor & CV ditampilkan sesuai hak |
| T-LAM-07 | UI Diff Review (+/~/-), kontrol terima/ubah/tolak, lepas klaim ditahan satu per satu, form lamaran, pelacakan lamaran | frontend | backend-api | 4 | T-LAM-04/06 | Diff tampil jelas; approval batal saat edit; label klaim |
| T-LAM-08 | UI daftar pelamar HR & ubah status + riwayat | frontend | backend-api | 2 | T-LAM-05/06 | Transisi terbatas di UI; catatan & konfirmasi tampil |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-LAM-01 | T-LAM-03, T-AI-05 |
| FR-LAM-02, 03, 04, 05 | T-LAM-02 |
| FR-LAM-06, 12, 13 | T-LAM-06, T-LAM-07, T-LAM-08 |
| FR-LAM-07..11, 14 | T-LAM-05, T-LAM-08, T-NOT-03 |
| FR-LAM-15 | Ditunda (O-07) |
| FR-AFL-01..05 | T-LAM-04, T-LAM-07 |
| AC-13, AC-14, AC-15 | T-LAM-02, T-LAM-05 |
| AC-23, AC-24 | T-LAM-04, T-LAM-07 |
| NFR-SEC-03; NFR-AND-02, 03 | T-LAM-02, T-LAM-05 |
