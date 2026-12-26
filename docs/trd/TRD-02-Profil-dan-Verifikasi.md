# TRD-02: Profil dan Verifikasi Perusahaan (DFD 2.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Profil dan Verifikasi |
| Modul SRS | `core/profiles` · Paket: `packages/core/profiles` |
| Proses DFD | 2.0 Kelola Profil (`dfd-level-2-2-profil.md`) |
| Role utama | `backend-api` |
| Role pendukung | `frontend` (form profil, katalog skill admin, antrean verifikasi), `backend-ai` (FR-PRF-07 opsional) |
| Tabel DB | `seeker_profiles`, `companies`, `educations`, `experiences`, `certifications`, `skills`, `seeker_skills` (semua milik `profiles`) |
| Kebutuhan | FR-PRF-01..14; NFR-SEC-03; NFR-PRV-01, 03; AC-04 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

Mengelola profil pencari kerja (data diri, pendidikan, pengalaman, sertifikasi, keterampilan), profil perusahaan, pengajuan & keputusan verifikasi perusahaan, visibilitas pencarian kandidat (`is_searchable`), dan katalog skill yang dikelola admin.

**Keputusan terkait:** satu akun perusahaan mengelola satu profil perusahaan (`owner_user_id` unik) — multi-HR ditunda (O-08). Katalog skill tanpa level/bobot AI. Ringkasan kompetensi (FR-PRF-07) opsional fase 5 memakai `backend-ai` dengan masukan profil + CV disetujui.

---

## 2. Daftar kebutuhan (SRS §4.2)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-PRF-01 | Profil pencari kerja: nama, telepon, lokasi, preferred_job_type, expected_salary, headline | Wajib | 1 |
| FR-PRF-02 | CRUD pendidikan (institusi, jenjang, jurusan, tanggal mulai/selesai) | Wajib | 1 |
| FR-PRF-03 | CRUD pengalaman kerja (`end_date` null = masih bekerja) | Wajib | 1 |
| FR-PRF-04 | CRUD sertifikasi (nama, penerbit, tanggal terbit, kedaluwarsa opsional) | Wajib | 1 |
| FR-PRF-05 | Pilih skill dari katalog + level 1–5 & years (boleh kosong) | Wajib | 1 |
| FR-PRF-06 | Tampilkan tingkat kelengkapan profil & tandai informasi belum lengkap | Penting | 3 |
| FR-PRF-07 | Ringkasan profil kompetensi dari profil + CV disetujui | Opsional | 5 |
| FR-PRF-08 | `is_searchable` default false; aktif atas persetujuan eksplisit; dapat ditarik; ubah dicatat audit | Wajib | 1 |
| FR-PRF-09 | Profil perusahaan: nama, industri, lokasi, deskripsi | Wajib | 1 |
| FR-PRF-10 | Ajukan verifikasi & lihat status (`pending`, `verified`, `rejected`) | Wajib | 2 |
| FR-PRF-11 | Admin lihat antrean, setujui/tolak, beri tahu perusahaan | Wajib | 2 |
| FR-PRF-12 | Satu akun perusahaan mengelola tepat satu profil perusahaan (`owner_user_id` unik) | Wajib | 1 |
| FR-PRF-13 | Pengguna ubah profil sendiri; HR hanya lihat pelamar lowongannya atau profil `is_searchable=true` | Wajib | 1 |
| FR-PRF-14 | Katalog skill nama unik dikelola admin | Penting | 1 |

---

## 3. Model data (Prisma)

```prisma
model SeekerProfile {
  id               String   @id @default(uuid()) @db.Uuid
  userId           String   @unique @map("user_id") @db.Uuid
  fullName         String   @map("full_name")
  phone            String?
  location         String?
  preferredJobType JobType? @map("preferred_job_type")
  expectedSalary   Int?     @map("expected_salary")
  headline         String?
  isSearchable     Boolean  @default(false) @map("is_searchable")
  // relasi: educations, experiences, certifications, seekerSkills, cvs, applications, matchResults
  @@index([isSearchable])
  @@map("seeker_profiles")
}

model Company {
  id                 String             @id @default(uuid()) @db.Uuid
  ownerUserId        String             @unique @map("owner_user_id") @db.Uuid
  name               String
  industry           String?
  location           String?
  description        String?
  verificationStatus VerificationStatus @default(pending) @map("verification_status")
  @@map("companies")
}

model Education {
  id          String  @id @default(uuid()) @db.Uuid
  seekerId    String  @map("seeker_id") @db.Uuid
  institution String
  degree      Degree
  major       String?
  startDate   DateTime? @map("start_date") @db.Date
  endDate     DateTime? @map("end_date") @db.Date
  @@map("educations")
}

model Experience {
  id          String   @id @default(uuid()) @db.Uuid
  seekerId    String   @map("seeker_id") @db.Uuid
  companyName String   @map("company_name")
  position    String
  description String?
  startDate   DateTime @map("start_date") @db.Date
  endDate     DateTime? @map("end_date") @db.Date
  @@map("experiences")
}

model Certification {
  id         String    @id @default(uuid()) @db.Uuid
  seekerId   String    @map("seeker_id") @db.Uuid
  name       String
  issuer     String?
  issuedDate DateTime? @map("issued_date") @db.Date
  expiryDate DateTime? @map("expiry_date") @db.Date
  @@map("certifications")
}

model Skill {
  id       String  @id @default(uuid()) @db.Uuid
  name     String  @unique
  category String?
  @@map("skills")
}

model SeekerSkill {
  seekerId String   @map("seeker_id") @db.Uuid
  skillId  String   @map("skill_id") @db.Uuid
  level    Int?     // 1..5
  years    Decimal? @db.Decimal(4, 1)
  @@id([seekerId, skillId])
  @@map("seeker_skills")
}
```

Semua nilai enum mengacu SRS §5.4; nilai enum final ditunda (O-13) — gunakan tipe enum Prisma yang selaras dengan SRS agar mudah diperluas.

---

## 4. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| GET, PUT | `/me/profile` | seeker | Lihat/ubah profil pencari kerja | FR-PRF-01 |
| GET, POST | `/me/educations` | seeker | Daftar / tambah pendidikan | FR-PRF-02 |
| PUT, DELETE | `/me/educations/{id}` | seeker (pemilik) | Ubah / hapus | FR-PRF-02 |
| GET, POST | `/me/experiences` | seeker | Daftar / tambah pengalaman | FR-PRF-03 |
| PUT, DELETE | `/me/experiences/{id}` | seeker (pemilik) | Ubah / hapus | FR-PRF-03 |
| GET, POST | `/me/certifications` | seeker | Daftar / tambah sertifikasi | FR-PRF-04 |
| PUT, DELETE | `/me/certifications/{id}` | seeker (pemilik) | Ubah / hapus | FR-PRF-04 |
| PUT | `/me/skills` | seeker | Ganti daftar keterampilan (array `{skill_id, level?, years?}`) | FR-PRF-05 |
| PATCH | `/me/visibility` | seeker | `{is_searchable: boolean}` | FR-PRF-08 |
| GET | `/me/profile/completeness` | seeker | Skor & daftar bagian belum lengkap (FR-PRF-06) | FR-PRF-06 |
| GET | `/skills?q=` | Terautentikasi | Cari katalog skill (paginasi) | FR-PRF-05, 14 |
| POST, PATCH | `/admin/skills`, `/admin/skills/{id}` | admin | Tambah/ubah katalog skill | FR-PRF-14 |
| GET, PUT | `/company` | employer | Lihat/ubah profil perusahaan | FR-PRF-09 |
| POST | `/company/verification` | employer | Ajukan verifikasi (status → `pending`) | FR-PRF-10 |
| GET | `/admin/verifications?status=pending` | admin | Antrean pengajuan verifikasi | FR-PRF-11 |
| PATCH | `/admin/verifications/{companyId}` | admin | `{decision: 'verified'|'rejected', reason?}` | FR-PRF-11 |
| GET | `/seekers/{id}` | HR (sesuai FR-PRF-13) | Lihat profil kandidat yang berhak | FR-PRF-13 |

Implementasi tambahan opsional (fase 5): `POST /me/profile/summary` (async `backend-ai`) untuk FR-PRF-07.

---

## 5. Aturan bisnis

### 5.1 Profil & kepemilikan
- Semua endpoint `/me/*` memakai `userId` dari token; tidak menerima `user_id` dari body.
- Validasi `level` 1–5, `years >= 0`, `start_date <= end_date`, `end_date` boleh null untuk pengalaman yang masih berjalan; `salary_min <= salary_max` (di modul jobs).
- `PUT /me/skills` mengganti seluruh daftar secara transaksional (delete-then-insert) dalam satu transaksi untuk menjaga konsistensi `seeker_skills`.
- Pencarian profil oleh HR: hanya jika kandidat sudah melamar ke lowongan perusahaan HR tersebut, ATAU `seeker_profiles.is_searchable = true` (FR-PRF-13, AC-04).

### 5.2 Visibilitas (FR-PRF-08)
- Default `false` saat profil dibuat (termasuk registrasi dan hasil approval CV — approval CV tidak otomatis mengubah `is_searchable`).
- `PATCH /me/visibility` hanya menerima boolean eksplisit; setiap perubahan mencatat audit `profile.visibility_changed` dengan nilai lama & baru (lewat antarmuka modul `audit`).
- Menarik visibilitas (`true → false`) tidak menghapus hasil matching yang sudah ada, tetapi kandidat tidak masuk pra-seleksi berikutnya (kecuali pelamar).

### 5.3 Katalog skill (FR-PRF-14)
- Nama skill unik (case-insensitive; simpan canonical + unique index pada `lower(name)` atau normalisasi).
- Admin dapat tambah/ubah nama & kategori; hapus hanya jika belum dipakai `seeker_skills`/`job_skills` (jika sudah dipakai tolak `409 CONFLICT`).
- Endpoint `GET /skills?q=` mendukung pencarian prefix/ILIKE dan paginasi (default 20).

### 5.4 Verifikasi perusahaan (FR-PRF-10/11)
1. Employer mengisi profil perusahaan lalu `POST /company/verification` → status `pending` (atau tetap `pending` bila sudah). Bila sudah `verified`, ajukan ulang tidak diperlukan (409).
2. Admin melihat daftar `pending`; memutuskan `PATCH /admin/verifications/{companyId}`:
   - `verified`: `verification_status = 'verified'`; perusahaan boleh publikasi lowongan (FR-LOW-06).
   - `rejected`: status `rejected`, alasan disimpan/dikembalikan; perusahaan dapat mengajukan ulang setelah memperbaiki data (`rejected → pending`).
3. Setiap keputusan mengirim notifikasi in-app + email Brevo ke pemilik perusahaan (FR-PRF-11) dan mencatat audit `company.verification_decided`.
4. Perubahan status yang bukan oleh admin ditolak 403.

### 5.5 Kelengkapan profil (FR-PRF-06)
- Hitung persentase bagian wajib yang terisi: data diri, minimal 1 pendidikan, minimal 1 pengalaman (opsional untuk lulusan baru? tetap tandai belum lengkap), minimal 1 skill, visibilitas (hanya sebagai info).
- Kembalikan `{percentage, missing_sections: [...]}`; bukan aturan pemblokiran.

### 5.6 Ringkasan kompetensi (FR-PRF-07, opsional fase 5)
- Input: profil + CV berstatus `parse_status=success` dan sudah disetujui.
- Panggil `backend-ai` (endpoint analisis ringkasan; tidak menyimpan data ke DB `backend-ai`); hasil disimpan/dikembalikan sebagai teks saran; tandai label AI; pengguna dapat mengabaikan.

---

## 6. Keamanan, privasi, dan observabilitas

- Otorisasi objek: setiap `PUT/DELETE /me/{entity}/{id}` memastikan baris milik `seeker_id` pengguna (NFR-SEC-03).
- Tidak ada kolom/field agama, suku, status pernikahan, atau foto di profil (NFR-PRV-03).
- Audit: perubahan verifikasi perusahaan, perubahan visibilitas, perubahan profil sensitif (FR-ANA-06).
- Log tidak memuat PII lengkap (nama/email/telepon) di level `info`; gunakan `user_id`/`company_id`.

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-PRF-01 | Schema Prisma & migrasi 7 tabel profil + relasi ke users | backend-api | - | 1 | T-ARC-04 | Migrasi + constraint level/years/unique berjalan |
| T-PRF-02 | API profil pencari kerja + CRUD pendidikan/pengalaman/sertifikasi | backend-api | frontend | 1 | T-PRF-01 | CRUD lengkap, otorisasi pemilik, validasi tanggal |
| T-PRF-03 | API `/me/skills` + katalog skill admin + pencarian `GET /skills` | backend-api | frontend | 1 | T-PRF-01 | Transaksi ganti skill; skill unik; admin CRUD |
| T-PRF-04 | Visibilitas `is_searchable` + audit log perubahan | backend-api | frontend | 1 | T-PRF-01, T-ANA-02 | Default false; ubah tercatat audit; AC-04 |
| T-PRF-05 | Profil perusahaan + pengajuan & keputusan verifikasi + notifikasi | backend-api | frontend | 2 | T-PRF-01, T-NOT-02 | Alur pending/verified/rejected; email/in-app terkirim |
| T-PRF-06 | Endpoint kelengkapan profil + ringkasan kompetensi opsional (AI) | backend-api | frontend, backend-ai | 3 & 5 | T-PRF-02/03 | Persentase & missing sections; ringkasan AI berlabel |
| T-PRF-07 | UI profil seeker, katalog skill admin, profil & verifikasi perusahaan | frontend | backend-api | 1–2 | T-PRF-02..05 | Form lengkap, pesan galat jelas, aksesibilitas |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-PRF-01..05, 09, 12, 13, 14 | T-PRF-01, T-PRF-02, T-PRF-03, T-PRF-07 |
| FR-PRF-06, 07 | T-PRF-06 |
| FR-PRF-08 | T-PRF-04 |
| FR-PRF-10, 11 | T-PRF-05, T-NOT-02 |
| AC-04 | T-PRF-04, TRD-05 |
| NFR-SEC-03; NFR-PRV-01 | T-PRF-02, T-PRF-03, T-PRF-04 |
| NFR-PRV-03 | T-PRF-01, T-PRF-02 |
