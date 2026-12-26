# TRD-11: CV Claim Guard dan Evidence Request (Proses 10.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Claim Guard |
| Modul SRS | `core/claims` · Paket: `packages/core/claims` |
| Proses DFD | 10.0 Claim Guard (SRS §4.11, §6.4 — belum digambar di DFD, O-20) |
| Role utama | `backend-api` |
| Role pendukung | `backend-ai` (memecah CV menjadi klaim — tidak menentukan status), `frontend` (UI klaim CV, tautan bukti, modal permintaan bukti, halaman referensi publik), `backend-api` notifikasi |
| Tabel DB | `cv_claims`, `evidence_requests` (milik `claims`) |
| Job antrean | `classify_claims`, `send_evidence_request` |
| Kebutuhan | FR-CLM-01..06; FR-AFL-03; NFR-SEC-03; NFR-PRV-09; NFR-AI-05; AC-21, AC-22 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

- Mengklasifikasikan klaim CV menjadi `VERIFIED_CREDENTIAL`, `PROOF_LINK`, atau `UNVERIFIED_CLAIM`.
- Menetapkan bahwa **klaim baru selalu `UNVERIFIED_CLAIM`**; LLM hanya memecah CV menjadi klaim, tidak boleh menaikkan status (FR-CLM-02, AC-21).
- Memungkinkan pengguna menambah tautan bukti dan mengirim permintaan bukti ke referensi setelah persetujuan pengguna; referensi menjawab via tautan sekali pakai tanpa akun.
- Menampilkan status klaim ke HR tanpa menghukum otomatis klaim belum terverifikasi (FR-CLM-06).

**Keputusan/isu terkait:** O-22 (cara verifikasi `VERIFIED_CREDENTIAL` belum final; jawaban referensi tidak otomatis menjadi `VERIFIED_CREDENTIAL`). O-23 (usulan: klaim ditahan boleh dilepas manual di Diff Review dengan label — diimplementasikan di TRD-06/FR-AFL-03).

---

## 2. Daftar kebutuhan (SRS §4.11)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-CLM-01 | Klasifikasi klaim: `VERIFIED_CREDENTIAL` (kredensial asli diperiksa), `PROOF_LINK` (ada tautan bukti, belum diverifikasi), `UNVERIFIED_CLAIM` | Wajib | 3 |
| FR-CLM-02 | Klaim baru wajib `UNVERIFIED_CLAIM`; LLM hanya memecah CV, tidak menaikkan status | Wajib | 3 |
| FR-CLM-03 | Pengguna dapat menambah tautan bukti pada klaim | Wajib | 3 |
| FR-CLM-04 | Modal permintaan bukti ke referensi; pesan baru terkirim setelah pengguna menyetujui | Wajib | 3 |
| FR-CLM-05 | Referensi menjawab lewat tautan sekali pakai bermasa berlaku, tanpa akun | Wajib | 3 |
| FR-CLM-06 | HR melihat status tiap klaim; klaim belum terverifikasi tidak otomatis dianggap palsu, mengurangi skor, atau menolak kandidat | Wajib | 4 |

---

## 3. Model data

```prisma
model CvClaim {
  id         String        @id @default(uuid()) @db.Uuid
  cvId       String        @map("cv_id") @db.Uuid
  claimType  ClaimType     @map("claim_type") // skill | experience | education | certification
  claimText  String        @map("claim_text")
  status     ClaimStatus   @default(UNVERIFIED_CLAIM)
  proofUrl   String?       @map("proof_url")
  sourceQuote String?      @map("source_quote") // kutipan asli CV untuk audit
  verifiedAt DateTime?     @map("verified_at") @db.Timestamptz
  createdAt  DateTime      @default(now()) @map("created_at") @db.Timestamptz

  evidenceRequests EvidenceRequest[]
  @@index([cvId])
  @@map("cv_claims")
}

enum ClaimType { skill experience education certification }
enum ClaimStatus { VERIFIED_CREDENTIAL PROOF_LINK UNVERIFIED_CLAIM }

model EvidenceRequest {
  id             String            @id @default(uuid()) @db.Uuid
  claimId        String            @map("claim_id") @db.Uuid
  referenceName  String            @map("reference_name")
  referenceEmail String            @map("reference_email")
  message        String?
  status         EvidenceStatus    @default(draft) // draft|sent|responded|declined|expired
  tokenHash      String?           @map("token_hash") // simpan hash, bukan token mentah
  expiresAt      DateTime?         @map("expires_at") @db.Timestamptz
  sentAt         DateTime?         @map("sent_at") @db.Timestamptz
  respondedAt    DateTime?         @map("responded_at") @db.Timestamptz
  response       Json?             // { answer, note, evidence_text }
  @@index([claimId])
  @@index([tokenHash])
  @@map("evidence_requests")
}

enum EvidenceStatus { draft sent responded declined expired }
```

---

## 4. Alur dan aturan bisnis

### 4.1 Pemecahan klaim CV (FR-CLM-01, 02) — async `classify_claims`
- Dipicu saat CV disetujui (`POST /cvs/{id}/approve`, TRD-03) → enqueue `classify_claims` (`jobId` deterministik per `cvId` + versi `parsed_data`).
- Worker memanggil `backend-ai` `POST /internal/v1/claims/split` dengan `parsed_data`/teks CV tersanitasi; `backend-ai` mengembalikan `claims: [{ claim_type, claim_text, source_quote }]` + `model_version`.
- **Guardrail kode `backend-api`:** status dari LLM **diabaikan**; semua klaim disimpan dengan `status = 'UNVERIFIED_CLAIM'` (FR-CLM-02, AC-21). Validasi `claim_type ∈ enum`; klaim duplikat pada CV yang sama di-upsert/deduplikasi berdasarkan `(cvId, claim_type, normalized claim_text)`.
- Bila `classify_claims` gagal: log + DLQ; CV tetap `success`; klaim dapat dipicu ulang; tidak memblokir fitur lain atau matching (klaim tidak memengaruhi Fit Score — FR-CLM-06).

### 4.2 Tautan bukti (FR-CLM-03)
- `PUT /api/v1/claims/{id}/proof` body `{ proof_url }` (pemilik klaim; URL https valid; tolak skema lain).
- Set `proof_url`, `status = 'PROOF_LINK'` (tetap belum terverifikasi; bukan `VERIFIED_CREDENTIAL`).
- Catat audit `claim.proof_added`.

### 4.3 Permintaan bukti ke referensi (FR-CLM-04, 05) — `send_evidence_request`
1. `POST /api/v1/claims/{id}/evidence-requests` (pemilik klaim) body `{ reference_name, reference_email, message? }`.
2. Buat baris `evidence_requests` dengan `status = 'draft'`; **belum ada email terkirim** (AC-22).
3. Pengguna menyetujui modal → `POST /api/v1/evidence-requests/{id}/approve` (atau endpoint setara):
   - Generate token acak 32 byte (base64url), simpan `token_hash = sha256(token)`, `expires_at = now + 7 hari` (Lampiran B), `status = 'sent'`, `sent_at = now`.
   - Enqueue `send_evidence_request` (job) → `packages/notifications` mengirim email Brevo ke `reference_email` berisi tautan publik `${FRONTEND_URL}/evidence/{token}` (token mentah hanya ada di email, tidak disimpan DB/log — NFR-SEC-11).
   - Catat audit `claim.evidence_requested`.
4. **Referensi (tanpa akun):**
   - `GET /api/v1/evidence/{token}` (publik, rate-limited): hash token → cari `evidence_requests`; tolak bila tidak ada (404), sudah dipakai (`responded`/`declined` → 410), atau kedaluwarsa (`expires_at < now` → status `expired`, 410). Tampilkan nama perusahaan/permintaan minimal (tanpa PII berlebih).
   - `POST /api/v1/evidence/{token}` body `{ decision: 'respond'|'decline', note?, evidence_text? }`:
     - Validasi status masih `sent` & belum kadaluarsa; set `status`, `responded_at=now`, `response` jsonb; **token sekali pakai** (simpan `token_hash` tetap untuk jejak, tapi tolak pemakaian kedua).
     - **Status klaim:** jawaban referensi **tidak otomatis menaikkan ke `VERIFIED_CREDENTIAL`** (O-22). Klaim tetap minimal `UNVERIFIED_CLAIM`/`PROOF_LINK` sampai ada proses verifikasi kredensial yang ditetapkan (mis. verifikasi manual/admin atau integrasi penerbit sertifikat). Kode mencatat bukti diterima di `response` dan bila ada `evidence_text` boleh menandai `PROOF_LINK`. Perubahan status di luar itu harus eksplisit dan diaudit.
   - Job `send_evidence_request` punya retry/DLQ; bila status sudah bukan `sent`/draft, skip (idempoten).

### 4.4 Tampilan HR & integritas skor (FR-CLM-06)
- `GET /api/v1/cvs/{id}/claims` untuk pemilik CV; HR (pemilik lowongan yang dilamar) melihat status klaim pada detail kandidat/pelamar.
- **Tidak boleh**:
  - menganggap `UNVERIFIED_CLAIM` sebagai palsu;
  - mengurangi `match_results.total_score` atau mengubah ranking;
  - menolak lamaran otomatis.
- Klaim ditahan di Diff Review autofill (FR-AFL-03) mengambil data status klaim dari modul `claims` via antarmuka publiknya.

---

## 5. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| GET | `/cvs/{id}/claims` | seeker (pemilik), HR pelamar (baca) | Daftar klaim CV + status | FR-CLM-01 |
| PUT | `/claims/{id}/proof` | seeker (pemilik) | Tambah tautan bukti → `PROOF_LINK` | FR-CLM-03 |
| POST | `/claims/{id}/evidence-requests` | seeker (pemilik) | Buat draf permintaan bukti | FR-CLM-04 |
| POST | `/evidence-requests/{id}/approve` | seeker (pemilik) | Setujui & kirim email ke referensi | FR-CLM-04 |
| GET, POST | `/evidence/{token}` | Publik (referensi, tanpa akun) | Lihat & jawab permintaan bukti | FR-CLM-05 |

---

## 6. Keamanan, privasi, observabilitas

- Token tautan referensi: acak ≥ 32 byte, hanya hash disimpan, sekali pakai, expired 7 hari (Lampiran B), rate limit endpoint publik `/evidence/{token}` (NFR-SEC-05).
- Data referensi hanya untuk permintaan bukti; jelaskan tujuan di email; dapat menolak; ikut kebijakan retensi (NFR-PRV-09).
- Enkripsi kolom sensitif (`reference_email`, `response`) saat at-rest (NFR-PRV-05).
- Validasi URL bukti (https only, tanpa kredensial di URL, tidak di-fetch server-side kecuali fitur verifikasi tambahan yang aman).
- Log tidak memuat token mentah, email referensi penuh, atau isi CV.

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-CLM-01 | Schema Prisma `cv_claims`, `evidence_requests` + enum + index | backend-api | - | 3 | T-ARC-04 | Migrasi; unique/dedup klaim; token_hash unik |
| T-CLM-02 | Worker `classify_claims` + integrasi `backend-ai` `/internal/v1/claims/split` + paksa status `UNVERIFIED_CLAIM` | backend-api | backend-ai | 3 | T-CLM-01, T-AI-08, TRD-03 | AC-21 lolos; LLM tidak bisa menaikkan status |
| T-CLM-03 | API daftar klaim + `PUT /claims/{id}/proof` (→ `PROOF_LINK`) + audit | backend-api | frontend | 3 | T-CLM-01 | FR-CLM-01/03; URL tervalidasi |
| T-CLM-04 | API permintaan bukti: draft → approve → token sekali pakai → job `send_evidence_request` (Brevo) | backend-api | backend-ai? (tidak), frontend | 3 | T-CLM-01, T-NOT-04 | AC-22 lolos; email belum terkirim sebelum approve; token hash tersimpan |
| T-CLM-05 | Endpoint publik referensi `GET/POST /evidence/{token}` (validasi expiry, sekali pakai, jawaban tersimpan) | backend-api | frontend | 3 | T-CLM-04 | FR-CLM-05; token kedaluwarsa/dipakai ditolak 410 |
| T-CLM-06 | UI klaim CV pengguna, tambah tautan bukti, modal permintaan bukti, halaman referensi publik, tampilan status di HR | frontend | backend-api | 3–4 | T-CLM-03/04/05 | Modal persetujuan sebelum kirim; label klaim jelas |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-CLM-01, 02 | T-CLM-01, T-CLM-02 |
| FR-CLM-03 | T-CLM-03, T-CLM-06 |
| FR-CLM-04 | T-CLM-04, T-CLM-06 |
| FR-CLM-05 | T-CLM-05, T-CLM-06 |
| FR-CLM-06 | T-CLM-02 (tidak memengaruhi skor), T-CLM-06, TRD-05/06 |
| AC-21, AC-22 | T-CLM-02, T-CLM-04 |
| NFR-PRV-09; NFR-SEC-03, 05 | T-CLM-04, T-CLM-05 |
