# TRD-09: Administrasi Platform

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Administrasi |
| Modul SRS | `core/auth` / `core/jobs` (aksi admin) — tidak ada folder `core/admin` khusus di SRS §2.7.2 |
| Proses DFD | 4.9 Administrasi SRS |
| Role utama | `backend-api` |
| Role pendukung | `frontend` (UI admin: nonaktifkan akun, tutup lowongan) |
| Tabel DB | `users` (+ usulan kolom `disabled_at`), `jobs`, `audit_logs` |
| Kebutuhan | FR-ADM-01, FR-ADM-02; NFR-SEC-03; O-14 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

Menyediakan kemampuan moderasi/administrasi bagi role `admin`:

- **FR-ADM-01 (Penting, Fase 5):** menonaktifkan akun yang melanggar ketentuan.
- **FR-ADM-02 (Opsional, Fase 5):** menutup lowongan yang melanggar ketentuan, termasuk syarat diskriminatif (O-14).

**Catatan skema:** SRS v2.1 memiliki `users.deleted_at` untuk penghapusan akun oleh pengguna sendiri. Menonaktifkan akun oleh admin berbeda dari penghapusan data pribadi (admin tidak menghapus data tanpa prosedur retensi). TRD ini mengusulkan kolom tambahan:

```prisma
// tambahan pada model User
disabledAt DateTime? @map("disabled_at") @db.Timestamptz
```

- Akun dengan `disabled_at IS NOT NULL` tidak dapat login (`401/403 ACCOUNT_DISABLED`), token aktif dicabut/ditolak.
- Kolom ini dicatat sebagai tambahan skema implementasi (usulan penambahan di revisi SRS berikutnya) dan tidak mengubah alur penghapusan akun FR-AUT-15.

---

## 2. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| POST | `/admin/users/{id}/disable` | admin | Nonaktifkan akun `{reason}`; isi `disabled_at`, cabut refresh token, audit log | FR-ADM-01 |
| POST | `/admin/users/{id}/enable` | admin | Aktifkan kembali akun (kebalikan, opsional pendukung) | FR-ADM-01 |
| POST | `/admin/jobs/{id}/close` | admin | Tutup lowongan melanggar ketentuan `{reason}`; status `closed`, beri tahu perusahaan & pelamar | FR-ADM-02 |
| GET | `/admin/jobs/reported` (atau filter) | admin | Antrean lowongan perlu ditinjau (termasuk dari Risk Score tinggi TRD-10) | FR-GJR-05, FR-ADM-02 |

Semua aksi admin wajib alasan (`reason` string) dan dicatat ke `audit_logs` (`admin.user_disabled`, `admin.job_closed`).

---

## 3. Aturan bisnis

### 3.1 Nonaktifkan akun (FR-ADM-01)
1. Hanya admin (RBAC `requireRole('admin')`); admin tidak dapat menonaktifkan dirinya sendiri (`400`).
2. Validasi user ada & aktif; set `disabled_at = now()`, catat alasan di metadata audit.
3. Cabut seluruh refresh token (`refresh_tokens.revoked_at = now()`) dan tolak JWT access berikutnya (middleware `requireAuth` mengecek `disabled_at`/revocation cache; access token yang belum kedaluwarsa ditolak lewat lookup `disabled_at` di DB/cache Redis).
4. Kirim notifikasi email/in-app ke pengguna (opsional sopan) sesuai kebijakan.
5. Audit `admin.user_disabled` dengan `entity='users'`, `entityId=id`.

### 3.2 Tutup lowongan melanggar (FR-ADM-02, O-14)
1. O-14: kebijakan moderasi lowongan belum ditetapkan; implementasi awal berupa **moderasi manual** oleh admin (bukan deteksi otomatis). FR-ADM-02 berprioritas Opsional.
2. Validasi lowongan ada dan status `open` (atau `draft` jika ingin menolak/draft); set `status='closed'` (bila sedang `open`) dan simpan alasan moderasi (di metadata audit / `jobs` catatan internal; tidak mengubah `is_remote`).
3. Lowongan tertutup langsung tidak menerima lamaran & tidak dinilai matching (mengikuti FR-LOW-09/FR-MAT-03).
4. Beri tahu perusahaan (email Brevo + in-app) dan pelamar aktif (status lamaran tidak diubah otomatis oleh admin; pelamar diberi tahu lowongan ditutup — hindari auto-reject AI).
5. Audit `admin.job_closed` dengan alasan & `job_id`.

---

## 4. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-ADM-01 | Kolom `users.disabled_at` + pengecekan akun nonaktif di login/middleware + pencabutan sesi | backend-api | - | 5 | TRD-01 | Akun nonaktif ditolak login & token dicabut |
| T-ADM-02 | Endpoint admin disable/enable akun + audit + notifikasi | backend-api | frontend | 5 | T-ADM-01, T-ANA-02, T-NOT-02 | FR-ADM-01 teruji; audit `admin.user_disabled` |
| T-ADM-03 | Endpoint admin tutup lowongan melanggar (moderasi manual) + notifikasi pihak terkait + audit | backend-api | frontend | 5 | TRD-04, T-ANA-02, T-NOT-02 | FR-ADM-02; lowongan `closed`; alasan tercatat |
| T-ADM-04 | UI admin: aksi nonaktifkan akun & moderasi/tutup lowongan beserta alasan | frontend | backend-api | 5 | T-ADM-02/03 | Konfirmasi & alasan wajib; perilaku sesuai soal |

---

## 5. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-ADM-01 | T-ADM-01, T-ADM-02, T-ADM-04 |
| FR-ADM-02 | T-ADM-03, T-ADM-04 |
| NFR-SEC-03 | T-ADM-02, T-ADM-03 |
| FR-ANA-06 (audit) | T-ADM-02, T-ADM-03 |
