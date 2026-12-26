# TRD-08: Analitik dan Audit (DFD 8.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Analitik dan Audit |
| Modul SRS | `core/analytics` (baca) dan `core/audit` (tulis) |
| Proses DFD | 8.0 Analitik dan Audit (`dfd-level-2-8-analitik-audit.md`) |
| Role utama | `backend-api` |
| Role pendukung | `frontend` (dasbor HR, tampilan log audit admin) |
| Tabel DB | `audit_logs` (milik `audit`); `analytics` hanya membaca tabel modul lain via antarmuka/kueri baca khusus |
| Kebutuhan | FR-ANA-01..07; NFR-OBS-01..03; NFR-PRV-02; AC terkait (audit) |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

- **Analitik rekrutmen** untuk HR: ringkasan lowongan, pelamar, sebaran status, rata-rata skor pelamar, waktu rata-rata per tahap seleksi.
- **Analitik pasar** (opsional fase 5): agregat permintaan keterampilan tanpa PII dan dengan ambang kelompok minimum (5).
- **Audit log** append-only: pencatatan aksi penting seluruh sistem (FR-ANA-06) dan tampilan filter untuk admin (FR-ANA-05).

**Keputusan terkait:** `audit_logs` tidak dapat diubah/dihapus melalui aplikasi (FR-ANA-07); `audit_logs.user_id` diisi `NULL` saat pengguna dihapus untuk menjaga privasi (NFR-PRV-04); analitik HR dibatasi pada data perusahaannya sendiri (FR-ANA-02).

---

## 2. Daftar kebutuhan (SRS §4.8)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-ANA-01 | Ringkasan rekrutmen HR: jumlah lowongan per status, jumlah pelamar per lowongan, sebaran status lamaran, rata-rata skor pelamar | Wajib | 5 |
| FR-ANA-02 | Analitik HR dibatasi pada lowongan perusahaannya sendiri | Wajib | 5 |
| FR-ANA-03 | Waktu rata-rata kandidat di tiap tahap seleksi dari riwayat status | Penting | 5 |
| FR-ANA-04 | Ringkasan agregat permintaan keterampilan pasar; tanpa PII; kelompok < ambang (5) tidak ditampilkan | Opsional | 5 |
| FR-ANA-05 | Tampilan log audit untuk admin dengan filter pengguna, aksi, entitas, rentang waktu | Penting | 4 |
| FR-ANA-06 | Catat ke audit log: login, perubahan persetujuan & visibilitas, verifikasi perusahaan, publikasi & perubahan indikator lowongan, perubahan status lamaran, penghapusan data | Wajib | 1 |
| FR-ANA-07 | Log audit append-only: tidak ada cara mengubah/menghapus dari aplikasi | Wajib | 1 |

---

## 3. Model data (`audit_logs`)

```prisma
model AuditLog {
  id        String   @id @default(uuid()) @db.Uuid
  userId    String?  @map("user_id") @db.Uuid
  action    String   @db.VarChar(100) // mis. auth.login, job.criteria_changed, application.status_changed
  entity    String   @db.VarChar(100) // mis. users, jobs, applications, companies
  entityId  String?  @map("entity_id") @db.Uuid
  metadata  Json?    // detail aman (status_from, status_to, dll.) — tanpa PII mentah
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz

  @@index([entity, entityId])
  @@index([createdAt])
  @@index([userId])
  @@map("audit_logs")
}
```

- `metadata` tidak wajib di SRS tetapi disarankan untuk kebutuhan penelusuran (mis. status lama/baru). Tidak boleh berisi sandi, token, isi CV, atau PII sensitif (NFR-SEC-11).
- **Append-only di level DB (FR-ANA-07):**
  - Aplikasi hanya memakai `INSERT` dan `SELECT`; tidak ada endpoint `PUT/PATCH/DELETE` untuk `/admin/audit-logs`.
  - Enforce di PostgreSQL: cabut hak `UPDATE, DELETE` pada tabel `audit_logs` dari role aplikasi, atau pasang trigger yang menolak `UPDATE/DELETE`:

```sql
REVOKE UPDATE, DELETE ON audit_logs FROM app_user;
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_audit_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
```

- Saat pengguna dihapus: `UPDATE users` tidak menghapus baris; proses hapus akun menjalankan `SET audit_logs.user_id = NULL WHERE user_id = ...` (FK `ON DELETE SET NULL`). Ini adalah satu-satunya `UPDATE` yang diizinkan (atau dilakukan lewat prosedur khusus sebelum revoke); alternatif: simpan `user_id` sebagai uuid tanpa FK ketat sehingga tidak perlu update. Pilih kebijakan konsisten di migrasi.

### 3.1 Daftar event audit minimum (FR-ANA-06)

| Event (`action`) | Modul pemanggil | Entity |
|---|---|---|
| `auth.login` | auth | `users` |
| `auth.account_delete`, `auth.data_export` | auth | `users` |
| `profile.visibility_changed` | profiles | `seeker_profiles` |
| `profile.consent_updated` | profiles/auth | `users` |
| `company.verification_submitted`, `company.verification_decided` | profiles | `companies` |
| `job.published`, `job.closed`, `job.criteria_changed` | jobs | `jobs` |
| `application.submitted`, `application.status_changed` | applications | `applications` |
| `claim.proof_added`, `claim.evidence_requested`, `claim.status_changed` | claims | `cv_claims` |
| `agent.action_approved`, `agent.action_rejected`, `agent.action_executed` | agent | `agent_actions` |
| `admin.user_disabled`, `admin.job_closed` | admin | `users` / `jobs` |

Antarmuka publik modul audit: `audit.record({ userId, action, entity, entityId, metadata })` — dipanggil modul lain (SRS §2.7.4 #2/#4). Kegagalan penulisan audit tidak boleh membuat aksi bisnis utama gagal diam-diam; gunakan transaksi yang sama untuk aksi kritis (mis. status lamaran) atau antrean retry.

---

## 4. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| GET | `/analytics/recruitment` | employer | Ringkasan rekrutmen perusahaan sendiri; query opsional `from`, `to`, `job_id` | FR-ANA-01, 02, 03 |
| GET | `/analytics/market-skills` | employer, admin | Agregat permintaan skill lintas lowongan `open` (tanpa PII; kelompok < 5 disembunyikan) | FR-ANA-04 |
| GET | `/admin/audit-logs` | admin | Daftar log dengan filter `user_id`, `action`, `entity`, `entity_id`, `from`, `to`, paginasi | FR-ANA-05 |

**Response contoh `/analytics/recruitment`:**

```json
{
  "jobs_by_status": { "draft": 2, "open": 3, "closed": 1 },
  "applications_per_job": [{ "job_id": "uuid", "title": "...", "count": 12 }],
  "applications_by_status": { "submitted": 8, "screening": 3, "interview": 1, "accepted": 0, "rejected": 2 },
  "average_applicant_score": 74.25,
  "avg_days_per_stage": {
    "submitted_to_screening": 1.8,
    "screening_to_interview": 3.5,
    "interview_to_accepted": 2.1
  }
}
```

---

## 5. Aturan bisnis

### 5.1 Analitik rekrutmen (FR-ANA-01..03)
- Wajib role `employer`; seluruh agregasi difilter `jobs.company_id = companyMilikSesi` (FR-ANA-02). Mencoba mengirim `company_id` lain di query diabaikan/ditolak 403.
- Ringkasan:
  - jumlah lowongan per status (`jobs.status`);
  - jumlah pelamar per lowongan (`applications` group by `job_id`);
  - sebaran status lamaran (`applications.status`);
  - rata-rata skor pelamar: `AVG(match_results.total_score)` untuk pasangan pelamar (`applications`) pada lowongan perusahaan; `NULL` bila belum ada skor.
- Waktu rata-rata per tahap (FR-ANA-03): pairing baris `application_status_history` berurutan per `application_id`; selisih `changed_at` antara status asal dan tujuan; dibagi jumlah transisi yang terjadi; satuan hari (desimal 1 tempat).
- Kueri read-only oleh modul `analytics` (SRS §2.7.3 mengizinkan kueri baca khusus); tidak menulis tabel modul lain.
- Tidak memuat data pribadi kandidat (hanya agregat & `job_id`).

### 5.2 Analitik pasar (FR-ANA-04, opsional fase 5)
- Sumber: `job_skills` join `jobs` dengan `status='open'`; hitung jumlah lowongan unik yang meminta tiap skill.
- **Privasi:** hanya kembalikan `{ skill_id, name, category, job_count }`; tidak ada identitas perusahaan/kandidat.
- **Ambang minimum kelompok 5 (Lampiran B):** kelompok skill/perusahaan dengan jumlah di bawah 5 tidak ditampilkan (`HAVING COUNT(DISTINCT j.id) >= 5`; bila perlu, pangkas dimensi kecil).
- Dapat diakses employer & admin.

### 5.3 Tampilan log audit admin (FR-ANA-05)
- Hanya role `admin` (403 untuk role lain).
- Filter: `user_id` (uuid), `action` (prefix/exact), `entity`, `entity_id`, `from`/`to` (ISO 8601), paginasi (`page`, `limit` maks 100), urut `created_at DESC`.
- Hanya operasi baca; tidak ada endpoint mutasi (FR-ANA-07).
- Tidak ada refresh otomatis yang membebani; gunakan paginasi.

---

## 6. Keamanan, privasi, observabilitas

- Audit log tidak boleh memuat PII mentah, sandi, token, isi CV, atau isi pesan AI (NFR-SEC-11).
- Akses dasbor HR wajib otorisasi objek `company_id` dari sesi (NFR-SEC-03).
- Metrik observabilitas analitik tidak diperlukan khusus; kueri agregasi harus diindeks (index `jobs(status, company_id)`, `applications(job_id, status)`, `application_status_history(application_id, changed_at)`, `match_results(job_id, total_score)`).

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-ANA-01 | Schema Prisma `audit_logs` + trigger/REVOKE append-only + indeks | backend-api | - | 1 | T-ARC-04 | UPDATE/DELETE ditolak DB; index terpasang |
| T-ANA-02 | Modul `core/audit`: antarmuka `record()` + integrasi ke modul auth/profiles/jobs/applications | backend-api | - | 1 | T-ANA-01 | Event FR-ANA-06 tercatat; tidak ada PII mentah |
| T-ANA-03 | API `GET /admin/audit-logs` dengan filter & paginasi (admin only) | backend-api | frontend | 4 | T-ANA-01/02 | FR-ANA-05, 07 lolos; 403 untuk non-admin |
| T-ANA-04 | API `GET /analytics/recruitment` (lowongan, pelamar, status, rata-rata skor, waktu per tahap) | backend-api | frontend | 5 | TRD-05, TRD-06 | FR-ANA-01..03; hanya data perusahaan sendiri (AC terkait) |
| T-ANA-05 | API `GET /analytics/market-skills` dengan ambang minimum 5 & tanpa PII | backend-api | frontend | 5 | TRD-04 | FR-ANA-04; kelompok < 5 tidak muncul |
| T-ANA-06 | UI dasbor analitik HR + halaman log audit admin | frontend | backend-api | 4–5 | T-ANA-03/04/05 | Filter & paginasi; angka sesuai query |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-ANA-01, 02, 03 | T-ANA-04, T-ANA-06 |
| FR-ANA-04 | T-ANA-05, T-ANA-06 |
| FR-ANA-05 | T-ANA-03, T-ANA-06 |
| FR-ANA-06 | T-ANA-02 |
| FR-ANA-07 | T-ANA-01, T-ANA-03 |
| NFR-OBS-01..03; NFR-PRV-02 | T-ANA-01, T-ANA-04 |
