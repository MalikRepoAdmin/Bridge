# TRD-05: Matching dan Ranking (DFD 5.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Matching dan Ranking |
| Modul SRS | `core/matching` · Paket: `packages/core/matching` |
| Proses DFD | 5.0 Matching dan Ranking (`dfd-level-2-5-matching.md`, `dfd-level-3-5-1-pilih-pasangan.md`, `dfd-level-3-5-2-nilai-indikator.md`, `dfd-level-3-5-3-hitung-skor.md`) |
| Role utama | `backend-api` (pra-seleksi vektor, skor akhir, ranking, persistensi) |
| Role pendukung | `backend-ai` (penilaian indikator LLM + cek bukti), `frontend` (peringkat, detail kandidat, perbandingan, rekomendasi) |
| Tabel DB | `match_results` (termasuk `coverage`, `mandatory_status`), `match_criterion_scores`, `match_failures` (tambahan implementasi O-15) |
| Job antrean | `match` |
| Kebutuhan | FR-MAT-01..19; NFR-AI-01..09; NFR-KIN-04; NFR-SKL-03; NFR-PEM-03; AC-04, AC-07, AC-10, AC-11, AC-12, AC-16, AC-19 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

Mengimplementasikan pipeline pencocokan dua arah (rekomendasi lowongan untuk pencari kerja dan peringkat kandidat untuk HR) sesuai DFD 5.0:

1. **5.1** Pemilihan pasangan kandidat–lowongan (pemicu, cakupan, saringan, pra-seleksi embedding pgvector).
2. **5.2** Penilaian tiap indikator oleh `backend-ai` (LLM) → skor per indikator 0–100/null + alasan + bukti + `model_version` (tanpa bobot, tanpa skor akhir).
3. **5.3** Perhitungan skor akhir, cakupan, status syarat wajib di **kode `backend-api`** secara deterministik.
4. **5.4** Penyajian rekomendasi dan peringkat/perbandingan.

**Prinsip inti:** LLM menilai per indikator + bukti; kode menghitung skor akhir. Bobot (`job_criteria.weight`) tidak pernah dikirim ke `backend-ai`.

---

## 2. Daftar kebutuhan (SRS §4.5)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-MAT-01 | Pemicu matching: `cv_ready`, `job_published`, `application_created`, permintaan seeker, permintaan HR | Wajib | 4 |
| FR-MAT-02 | Cakupan sesuai pemicu | Wajib | 4 |
| FR-MAT-03 | Hanya menilai lowongan `open` | Wajib | 4 |
| FR-MAT-04 | Kandidat berhak: pelamar ATAU `is_searchable=true` + CV `parse_status=success` | Wajib | 4 |
| FR-MAT-05 | Pra-seleksi embedding: N terdekat per lowongan + ambang minimum; pelamar tidak boleh terbuang | Wajib | 4 |
| FR-MAT-06 | LLM menilai tiap indikator: skor 0–100 atau kosong, alasan, bukti | Wajib | 4 |
| FR-MAT-07 | Validasi skema keluaran LLM, retry maks 2x; pasangan gagal ditandai & dicatat tanpa menggagalkan batch | Wajib | 4 |
| FR-MAT-08 | Verifikasi bukti ada di data kandidat; jika tidak → skor null + alasan "bukti tidak ditemukan" | Wajib | 4 |
| FR-MAT-09 | Skor akhir dihitung kode backend: `total = Σ(skor × bobot) ÷ Σ bobot indikator terisi` (0–100) | Wajib | 4 |
| FR-MAT-10 | Bedakan null vs 0; null dikeluarkan & bobot dibagi ulang; catat `coverage` & daftar informasi belum tersedia; semua null → total 0, coverage 0 | Wajib | 4 |
| FR-MAT-11 | Periksa indikator wajib → status `all_met`/`not_met`/`unknown`; tidak memenuhi hanya ditandai | Wajib | 4 |
| FR-MAT-12 | Upsert berdasarkan (`job_id`, `seeker_id`) + rincian per indikator + `model_version` + `computed_at` | Wajib | 4 |
| FR-MAT-13 | Rekomendasi lowongan untuk seeker (urut skor, preferensi lokasi/jenis pekerjaan, alasan ringkas) | Wajib | 4 |
| FR-MAT-14 | Peringkat kandidat untuk HR lengkap dengan skor total, skor/alasan/bukti per indikator, cakupan, missing info | Wajib | 4 |
| FR-MAT-15 | Perbandingan beberapa kandidat berdampingan | Penting | 4 |
| FR-MAT-16 | HR memicu rematch satu lowongan | Penting | 4 |
| FR-MAT-17 | Atribut dilindungi tidak boleh jadi indikator & harus dibuang/disamarkan sebelum dikirim ke LLM | Wajib | 4 |
| FR-MAT-18 | Matching dijalankan di worker lewat antrean, bukan di HTTP | Wajib | 4 |
| FR-MAT-19 | Beri tahu AI dipakai + tampilkan alasan penilaian ke seeker untuk lowongan yang dilihat | Penting | 4 |

---

## 3. Model data

```prisma
model MatchResult {
  id              String   @id @default(uuid()) @db.Uuid
  jobId           String   @map("job_id") @db.Uuid
  seekerId        String   @map("seeker_id") @db.Uuid
  totalScore      Decimal  @map("total_score") @db.Decimal(5, 2) // 0..100
  summary         String?
  missingInfo     Json?    @map("missing_info") // array indikator kosong (criterion_id, description, reason)
  coverage        Decimal  @db.Decimal(5, 2) // 0..100, persen bobot terisi (O-06)
  mandatoryStatus MandatoryStatus @map("mandatory_status") // all_met | not_met | unknown
  modelVersion    String   @map("model_version")
  computedAt      DateTime @map("computed_at") @db.Timestamptz

  criteriaScores  MatchCriterionScore[]

  @@unique([jobId, seekerId])
  @@index([jobId, totalScore(sort: Desc)])
  @@map("match_results")
}

enum MandatoryStatus { all_met not_met unknown }

model MatchCriterionScore {
  id            String  @id @default(uuid()) @db.Uuid
  matchResultId String  @map("match_result_id") @db.Uuid
  criterionId   String  @map("criterion_id") @db.Uuid
  score         Decimal? @db.Decimal(5, 2) // null = belum ada data/bukti (bukan nol)
  reason        String
  evidence      String?

  @@unique([matchResultId, criterionId])
  @@map("match_criterion_scores")
}

// Tambahan implementasi untuk O-15 / FR-MAT-07: catat pasangan yang gagal dinilai agar UI dapat menampilkan "belum dinilai"
model MatchFailure {
  id        String   @id @default(uuid()) @db.Uuid
  jobId     String   @map("job_id") @db.Uuid
  seekerId  String   @map("seeker_id") @db.Uuid
  errorCode String   @map("error_code")
  errorMsg  String   @map("error_message")
  attempts  Int
  failedAt  DateTime @default(now()) @map("failed_at") @db.Timestamptz
  @@unique([jobId, seekerId])
  @@map("match_failures")
}
```

`missing_info` menyimpan array objek mis. `[{ "criterion_id": "...", "description": "...", "reason": "bukti tidak ditemukan" }]`. Untuk menghapus `match_failures` bila pasangan berhasil diulang, lakukan upsert/delete oleh modul `matching`.

---

## 4. Pipeline 5.1 → 5.2 → 5.3 (worker `match`)

### 4.1 Pemicu dan cakupan (FR-MAT-01, 02, 03, 04)

| Pemicu (`trigger`) | Cakupan pasangan |
|---|---|
| `cv_ready` | kandidat itu × semua lowongan `open` |
| `job_published` / `hr_request` | lowongan itu × semua kandidat berhak |
| `application_created` | pasangan pelamar–lowongan itu saja |
| `seeker_request` | kandidat itu × semua lowongan `open` |

Saringan wajib:
- Hanya lowongan `status = 'open'` (FR-MAT-03).
- Kandidat berhak (FR-MAT-04): sudah melamar ke lowongan itu **atau** (`seeker_profiles.is_searchable = true` **dan** punya CV `cvs.parse_status = 'success'` **dan** `cvs.deleted_at IS NULL`).
- Data diambil melalui antarmuka publik modul `jobs`, `cv`, `profiles`, `applications` (SRS §2.7.4 #2, NFR-PEM-10).

### 4.2 Pra-seleksi vektor 5.1.4 (FR-MAT-05) — milik `backend-api`

Untuk tiap lowongan dalam cakupan:

```sql
-- N = 50 (konfigurasi), threshold cosine similarity = ambang terkalibrasi
WITH kandidat AS (
  SELECT c.seeker_id,
         c.embedding,
         1 - (c.embedding <=> j.embedding) AS similarity,
         EXISTS (
           SELECT 1 FROM applications a
           WHERE a.job_id = j.id AND a.seeker_id = c.seeker_id
         ) AS is_applicant
  FROM jobs j
  JOIN LATERAL (
    SELECT DISTINCT ON (cv.seeker_id) cv.seeker_id, cv.embedding
    FROM cvs cv
    JOIN seeker_profiles sp ON sp.id = cv.seeker_id
    WHERE cv.parse_status = 'success'
      AND cv.deleted_at IS NULL
      AND cv.embedding IS NOT NULL
      AND (
        sp.is_searchable = true
        OR EXISTS (SELECT 1 FROM applications a2 WHERE a2.job_id = j.id AND a2.seeker_id = cv.seeker_id)
      )
    ORDER BY cv.seeker_id, cv.created_at DESC
  ) c ON true
  WHERE j.id = :jobId AND j.status = 'open' AND j.embedding IS NOT NULL
  ORDER BY c.embedding <=> j.embedding
  LIMIT :N
)
SELECT seeker_id, similarity, is_applicant
FROM kandidat
WHERE similarity >= :threshold OR is_applicant;
```

- **Pelamar selalu dipertahankan** walau similarity < threshold (FR-MAT-05).
- Bila `jobs.embedding` belum tersedia (job `embed_job` belum selesai), `match` menunda/melewati dengan status tertunda (akan dipicu ulang oleh `embed_job`).
- Indeks `idx_cvs_embedding` (HNSW) wajib dipakai (NFR-SKL-03).

### 4.3 Penilaian indikator 5.2 (FR-MAT-06, 07, 08, 17) — `backend-ai`

Untuk tiap pasangan terpilih:
1. `backend-api` membentuk payload **tanpa bobot** dan **tanpa atribut dilindungi** (jenis kelamin, agama, suku, usia/tanggal lahir, status pernikahan, foto, disabilitas — FR-MAT-17, AC-16):

```json
{
  "job_id": "uuid",
  "criteria": [
    { "criterion_id": "uuid", "type": "skill", "description": "...", "is_mandatory": true }
  ],
  "candidate": {
    "education": [ ... ],
    "experiences": [ ... ],
    "skills": [ ... ],
    "certifications": [ ... ],
    "cv_text": "teks CV tersanitasi (maks 20.000 karakter)"
  }
}
```

2. Panggil `POST /internal/v1/match/evaluate-indicators` di `backend-ai` (timeout 30 dtk per pasangan; header `SERVICE_TOKEN`, `X-Request-ID`).
3. `backend-ai` memanggil LLM suhu rendah, memvalidasi skema `indicator-scoring.schema.json`, retry maksimal 2 kali (FR-MAT-07), memeriksa kutipan bukti terhadap data kandidat (FR-MAT-08: tidak ditemukan → `score: null`, `reason: "bukti tidak ditemukan"`), lalu membalas:

```json
{
  "model_version": "provider:model/prompt-v1",
  "indicators": [
    { "criterion_id": "uuid-1", "score": 80, "reason": "...", "evidence": "..." },
    { "criterion_id": "uuid-2", "score": null, "reason": "CV tidak menyebut sertifikasi.", "evidence": null }
  ]
}
```

4. `backend-api` memvalidasi ulang bentuk respons (Zod) + kelengkapan `criterion_id`; bila tetap gagal setelah retry `backend-ai` atau panggilan HTTP gagal permanen → catat di `match_failures`, lanjut ke pasangan berikutnya (FR-MAT-07: satu pasangan gagal tidak menggagalkan seluruh batch).

### 4.4 Perhitungan skor 5.3 (FR-MAT-09, 10, 11, 12) — **kode `backend-api`**

```ts
export interface ScoreInput {
  criterionId: string;
  description: string;
  weight: number;        // 0..100; total semua kriteria = 100
  isMandatory: boolean;
  score: number | null;  // 0..100 atau null
  reason: string;
  evidence: string | null;
  thresholdMandatory: number; // default 50 (Lampiran B)
}

export function computeWeightedScore(items: ScoreInput[]) {
  const totalWeightKnown = items.reduce((a, b) => a + b.weight, 0);
  const filled = items.filter((i) => i.score !== null);
  const weightFilled = filled.reduce((a, b) => a + b.weight, 0);

  // coverage = persen bobot terisi
  const coverage = totalWeightKnown === 0 ? 0 : (weightFilled / totalWeightKnown) * 100;

  // total = Σ(skor × bobot) ÷ Σ bobot indikator terisi (FR-MAT-09)
  const rawTotal = weightFilled === 0
    ? 0
    : filled.reduce((a, i) => a + (i.score as number) * i.weight, 0) / weightFilled;
  const totalScore = Math.round((rawTotal + Number.EPSILON) * 100) / 100;

  // status syarat wajib (FR-MAT-11)
  const mandatory = items.filter((i) => i.isMandatory);
  let mandatoryStatus: 'all_met' | 'not_met' | 'unknown' = 'all_met';
  if (mandatory.some((i) => i.score !== null && i.score < thresholdMandatory)) {
    mandatoryStatus = 'not_met';
  } else if (mandatory.some((i) => i.score === null)) {
    mandatoryStatus = 'unknown';
  }

  // daftar informasi belum tersedia (FR-MAT-10)
  const missingInfo = items
    .filter((i) => i.score === null)
    .map((i) => ({ criterion_id: i.criterionId, description: i.description, reason: i.reason }));

  return { totalScore, coverage, mandatoryStatus, missingInfo };
}
```

**Verifikasi AC-10:** indikator bobot 50/30/20, skor 80/60/null → `filled=[80,60]`, `weightFilled=80`, `coverage=80`, `total=(80×50 + 60×30)/80 = (4000+1800)/80 = 72,5`. Indikator ketiga masuk `missing_info`.
**Nol vs null:** `score=0` tetap dihitung (termasuk di `weightFilled`), hanya `null` yang dikeluarkan.
**Semua null:** `weightFilled=0` → `totalScore=0`, `coverage=0`, `mandatoryStatus` mengikuti aturan (bila ada mandatory → `unknown`; bila tidak ada mandatory → `all_met`).

**Persistensi (FR-MAT-12):** dalam satu transaksi Prisma:
- Upsert `match_results` by `@@unique([jobId, seekerId])` (set `total_score`, `summary`, `missing_info`, `coverage`, `mandatory_status`, `model_version`, `computed_at=now()`).
- Upsert `match_criterion_scores` by `@@unique([matchResultId, criterionId])` (set `score`, `reason`, `evidence`).
- Hapus `match_failures` untuk pasangan itu bila sebelumnya gagal.
- `summary` ringkas dibuat deterministik di `backend-api` (mis. jumlah indikator terpenuhi/wajib tidak terpenuhi + referensi bukti), bukan dari LLM.

### 4.5 Batch, timeout, dan idempotensi
- Job `match` berjalan di `apps/worker` (FR-MAT-18), timeout 300 dtk (NFR-KIN-04), concurrency worker `match` disetel rendah (mis. 2) agar biaya/laju LLM terkendali.
- Setiap pasangan diproses independen; kegagalan satu pasangan tidak membatalkan pasangan lain. Bila `backend-ai` global down (5xx/timeout), lempar error agar job di-retry exponential backoff 3x lalu DLQ (NFR-AND-04); status UI "tertunda".
- Idempotensi (NFR-AND-03): upsert + `jobId` deterministik (mis. `match_<jobId>_<triggerHash>`); menjalankan ulang menghasilkan data sama tanpa duplikat (AC-12).
- Bila job `match` dipicu ulang setelah bobot berubah (FR-LOW-10), hasil lama ditimpa via upsert.

---

## 5. Kontrak API (5.4)

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| GET | `/me/recommendations` | seeker | Daftar lowongan `open` yang dinilai untuk kandidat, urut `total_score DESC`, dengan preferensi lokasi/job_type, `summary`, `coverage`, `mandatory_status`; sertakan penanda AI (FR-MAT-19) | FR-MAT-13, 19 |
| POST | `/me/recommendations/refresh` | seeker | Enqueue `match` (`trigger: seeker_request`) → `202 {task_id}` | FR-MAT-01 |
| GET | `/jobs/{id}/candidates` | employer (pemilik) | Peringkat kandidat lowongan: `total_score`, `coverage`, `mandatory_status`, `computed_at`, ringkasan; pasangan gagal tampil "belum dinilai" di bawah (O-15) | FR-MAT-14 |
| GET | `/jobs/{id}/candidates/{seekerId}` | employer (pemilik) | Detail: skor/alasan/bukti tiap indikator, `missing_info`, cakupan, status wajib, `model_version` | FR-MAT-14 |
| GET | `/jobs/{id}/compare?seekers=a,b` | employer (pemilik) | Perbandingan berdampingan (maks mis. 4 kandidat) | FR-MAT-15 |
| POST | `/jobs/{id}/rematch` | employer (pemilik) | Enqueue `match` (`trigger: hr_request`, `jobId`) → `202 {task_id}` | FR-MAT-16 |

- Otorisasi: HR hanya untuk lowongan milik perusahaannya (`job.company_id → owner_user_id`), NFR-SEC-03; seeker hanya rekomendasi miliknya.
- Rekomendasi seeker tidak membocorkan data kandidat lain atau bobot/lowongan tertutup; `embedding` tidak pernah dikirim ke frontend.

---

## 6. Fairness, keamanan, observabilitas

- **Sanitasi atribut dilindungi (FR-MAT-17, AC-16):** utilitas `sanitizeCandidateForAi()` membuang field terlarang dari profil & teks CV sebelum dikirim ke `backend-ai` (untuk penilaian maupun embedding); daftar field ada di konfigurasi. Atribut terlarang juga ditolak sebagai `job_criteria` (validasi tipe/deskripsi).
- **Transparansi (FR-MAT-19):** payload API menyertakan `ai_disclaimer` / label bahwa AI dipakai menilai & mengurutkan; detail alasan per indikator ditampilkan untuk lowongan yang dilihat pencari kerja.
- **Observabilitas (NFR-OBS, NFR-AI):** log `match_started`, `pair_scored`, `pair_failed`, `match_finished` dengan `task_id`, `request_id`, `job_id`, `seeker_id`, durasi, jumlah token/biaya (dari header/metadata `backend-ai`); metrik jumlah pairing, laju gagal, distribusi skor untuk pemantauan bias (NFR-AI-09).
- **Unit test (NFR-PEM-03):** cakupan modul matching & skor ≥ 70%, wajib mencakup kasus AC-10 (72,5 & 80%), kasus semua null, kasus nol, mandatory `all_met/not_met/unknown`.

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-MAT-01 | Schema Prisma `match_results` (+ `coverage`, `mandatory_status`), `match_criterion_scores`, `match_failures` + indeks ranking | backend-api | - | 4 | T-ARC-04 | Migrasi; constraint unik (job_id, seeker_id); enum wajib |
| T-MAT-02 | Implementasi 5.1: pemicu, cakupan, saringan lowongan `open` & kandidat berhak | backend-api | - | 4 | T-MAT-01, TRD-02/03/04 | Semua pemicu FR-MAT-01/02 berfungsi; FR-MAT-03/04 lolos |
| T-MAT-03 | Pra-seleksi pgvector 5.1.4 (N=50, ambang, pelamar dipertahankan, pakai HNSW) | backend-api | - | 4 | T-MAT-02, T-CV-05, T-LOW-04 | FR-MAT-05 & NFR-SKL-03 teruji dengan data seed |
| T-MAT-04 | `backend-ai`: endpoint `POST /internal/v1/match/evaluate-indicators` (prompt berversi, validasi skema, retry 2x, cek bukti) | backend-ai | backend-api | 4 | T-ARC-09, T-AI-01 | AC-11 lolos; skema SRS §8.3; tanpa bobot/skor akhir |
| T-MAT-05 | Sanitasi atribut dilindungi sebelum kirim ke AI (FR-MAT-17) | backend-api | backend-ai | 4 | T-MAT-02 | AC-16 lolos; daftar atribut terkonfigurasi |
| T-MAT-06 | Implementasi 5.3: `computeWeightedScore` + coverage + mandatory_status + upsert hasil & rincian | backend-api | - | 4 | T-MAT-01 | AC-10, AC-12 lolos; unit test cakupan ≥70% |
| T-MAT-07 | Worker `match`: orkestrasi batch, per-pair failure handling, retry/DLQ, logging biaya | backend-api | backend-ai | 4 | T-MAT-03/04/06, T-ARC-06 | FR-MAT-07/18 & NFR-KIN-04; satu pair gagal tidak gagalkan batch |
| T-MAT-08 | API ranking & rekomendasi: `/me/recommendations`, `/jobs/{id}/candidates`, detail, compare, rematch, refresh | backend-api | frontend | 4 | T-MAT-06, T-MAT-07 | FR-MAT-13..16, 19; otorisasi objek lolos |
| T-MAT-09 | UI peringkat kandidat, detail skor+alasan+bukti+cakupan, perbandingan, rekomendasi lowongan berlabel AI | frontend | backend-api | 4 | T-MAT-08 | Alasan/bukti/missing info tampil; pasangan gagal "belum dinilai" |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-MAT-01..04 | T-MAT-02 |
| FR-MAT-05 | T-MAT-03 |
| FR-MAT-06, 07, 08 | T-MAT-04, T-MAT-07, T-AI-02 |
| FR-MAT-09, 10, 11, 12 | T-MAT-01, T-MAT-06 |
| FR-MAT-13, 14, 15, 16, 19 | T-MAT-08, T-MAT-09 |
| FR-MAT-17 | T-MAT-05 |
| FR-MAT-18 | T-MAT-07, T-ARC-06 |
| AC-04, AC-07, AC-10, AC-11, AC-12, AC-16, AC-19 | T-MAT-03, T-MAT-04, T-MAT-05, T-MAT-06 |
| NFR-KIN-04; NFR-SKL-03; NFR-PEM-03 | T-MAT-03, T-MAT-06, T-MAT-07 |
