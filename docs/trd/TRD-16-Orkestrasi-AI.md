# TRD-16: Spesifikasi Orkestrasi AI Lintas Service

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Orkestrasi AI (lintas `backend-api` dan `backend-ai`) |
| Paket/Folder | `packages/ai` (Laravel/PHP), `apps/worker` + `packages/queue` + `packages/core/*` + `apps/api` (Node/TS), `packages/contracts` |
| Proses DFD / SRS | SRS §8 (Kebutuhan Integrasi AI), DFD 3.2, 3.4, 4.2, 4.4, 5.1, 5.2, 5.3, 6.1, 7.1, 7.2, 7.3, 7.4, 9.0, 10.0, 11.0 |
| Role utama | `backend-ai` (spec & layanan LLM/prompt/guardrail) dan `backend-api` (orkestrasi worker, antrean, guardrail deterministik & persistensi) |
| Role pendukung | `frontend` (konsumsi kontrak, status async, label/disclaimer AI) |
| Kebutuhan | FR-CV-06..08, FR-CV-11, FR-LOW-02/08, FR-MAT-05..09, FR-LAM-01, FR-AST-01..07, FR-CLM-01/02, FR-GJR-02, FR-AGT-01..07; NFR-AI-01..09; NFR-AND-02..04; NFR-KIN-02..04; NFR-OBS-01..03; NFR-POR-02; NFR-SEC-07/08 |
| Status | Draf 1.0 — 26 Desember 2026 |

> Dokumen ini adalah **spesifikasi orkestrasi end-to-end** — bagaimana `backend-api` dan `backend-ai` bekerja sama untuk semua tugas AI. Detail internal service `/packages/ai` ada di [TRD-13-Backend-AI.md](TRD-13-Backend-AI.md); detail logika bisnis tiap fitur ada di TRD modul masing-masing. TRD ini melengkapi keduanya agar alur lintas service, guardrail, retry, kuota, evaluasi, dan HITL konsisten.

---

## 1. Prinsip orkestrasi

1. **LLM menilai/ekstrak, kode menghitung & memutuskan.** `backend-ai` tidak pernah mengembalikan `total_score`, `coverage`, `mandatory_status`, skor Risk Score, status klaim, atau status lamaran; semua dihitung/ditetapkan `backend-api` (atau manusia).
2. **Satu arah panggilan:** `frontend` → `backend-api` → `backend-ai` → penyedia LLM. `frontend` tidak pernah memanggil `backend-ai`; `backend-ai` tidak mengakses DB domain/jaringan internal (NFR-SEC-08).
3. **Antrean hanya di `backend-api`.** Semua tugas asinkron berjalan lewat Redis/BullMQ di `apps/worker` (`backend-api`). `backend-ai` bersifat **stateless & sinkron per request**; retry transport & DLQ ditangani `backend-api`.
4. **Kontrak dulu (`packages/contracts/orchestrator.openapi.yaml` + JSON Schema).** Perubahan kontrak/skema direview `backend-ai` dan `backend-api`.
5. **Data pengguna adalah data, bukan instruksi.** Teks CV/pesan dibungkus penanda data; atribut dilindungi disaring sebelum dikirim.
6. **Semua panggilan terukur:** `request_id`, `task_id`, `model_version`, durasi, token, dan biaya tercatat (NFR-OBS-01/02, NFR-AI-01).
7. **Gagal AI tidak mematikan fitur non-AI** (NFR-AND-04); tugas tertunda/retry, pengguna diberi tahu.
8. **Tidak menyimpan riwayat percakapan asisten** (O-05, FR-AST-07).

---

## 2. Arsitektur orkestrasi AI

```mermaid
flowchart LR
  subgraph FE["frontend (TS)"]
    WEB["apps/web"]
  end

  subgraph BA["backend-api (Node/TS)"]
    API["apps/api (Express)"]
    Q[("Redis + BullMQ")]
    W["apps/worker"]
    CORE["packages/core/*"]
    DB[("PostgreSQL + pgvector")]
  end

  subgraph AI["backend-ai (PHP/Laravel, packages/ai)"]
    HTTP["Internal API /internal/v1/*"]
    PROMPT["Prompt + JSON Schema registry"]
    GUARD["Guardrails: wrap data, validate schema, evidence check"]
    PROV["Provider abstraction (LLM + embedding)"]
  end

  LLM["Penyedia LLM/Embedding (TBD, O-09)"]
  CONT["packages/contracts"]

  WEB -->|"HTTP /api/v1"| API
  API --> CORE
  CORE --> DB
  API -->|"enqueue (async)"| Q
  Q --> W
  W --> CORE
  W --> DB
  API -->|"sync call (ringan) + SERVICE_TOKEN"| HTTP
  W -->|"async call + SERVICE_TOKEN"| HTTP
  HTTP --> PROMPT
  HTTP --> GUARD
  HTTP --> PROV
  PROV --> LLM
  HTTP -.-> CONT
  API -.-> CONT
```

- **Sync path** (oleh `apps/api`): hanya operasi AI ringan/cepat yang tidak butuh antrean — skill gap (sebenarnya tanpa AI), tanya jawab karier (`/assistant/chat`), pertanyaan/umpan balik wawancara, dan interaksi agen (`/agent/runs` memanggil `/agent/propose`). Tetap memakai timeout pendek & kuota.
- **Async path** (oleh `apps/api` → `packages/queue` → `apps/worker`): semua tugas berat/panggilan batch — `parse_cv`, `build_cv`, `embed_cv`, `analyze_job`, `embed_job`, `match`, `draft_cover_letter`, `analyze_cv`, `assess_job_risk` (tanpa AI), `classify_claims`, `send_evidence_request` (tanpa AI), `agent_action`.
- Respons endpoint pemicu async: `202 Accepted` + `{ task_id }` ≤ 2 detik (NFR-KIN-02).

---

## 3. Katalog tugas AI & klasifikasi eksekusi

| Tugas | Proses | Pemicu | Sync/Async | Job (worker `backend-api`) | Endpoint `backend-ai` | Timeout | Retry skema | Hasil & penyimpanan | Dihitung di |
|---|---|---|---|---|---|---|---|---|---|
| Ekstraksi CV | 3.2 | `POST /cvs` | Async | `parse_cv` | `POST /internal/v1/cv/parse` | 60 dtk | 1x | `cvs.parsed_data`, `parse_status` | `backend-api` (status & simpan) |
| Embedding CV | 3.4 | `POST /cvs/{id}/approve` | Async | `embed_cv` | `POST /internal/v1/embeddings` | 30 dtk | 0 (retry worker) | `cvs.embedding` (pgvector), `embedding_model_version` | `backend-api` (simpan + query) |
| Embedding lowongan | 4.4 | `POST /jobs/{id}/publish` | Async | `embed_job` | `POST /internal/v1/embeddings` | 30 dtk | 0 | `jobs.embedding` | `backend-api` |
| Analisis lowongan & usul indikator | 4.2 | `POST /jobs/{id}/analyze` | Async | `analyze_job` | `POST /internal/v1/jobs/analyze` | 60 dtk | 1x | usulan (tidak menimpa otomatis) | `backend-api` (simpan usulan) |
| Pra-seleksi vektor | 5.1.4 | pemicu matching | Async | `match` (tahap 1) | — (tidak ke AI) | — | — | daftar pasangan terpilih | `backend-api` (pgvector) |
| Penilaian indikator | 5.2 | pemicu matching | Async | `match` (tahap 2) | `POST /internal/v1/match/evaluate-indicators` | 30 dtk/pasangan | 2x | skor per indikator + alasan + bukti + `model_version` | `backend-ai` (validasi & cek bukti) |
| Skor akhir, cakupan, syarat wajib | 5.3 | pasca 5.2 | Async | `match` (tahap 3) | — | — | — | `match_results`, `match_criterion_scores` | **`backend-api`** (FR-MAT-09/10/11) |
| Draf surat lamaran | 6.1 | `POST /jobs/{id}/cover-letter` | Async | `draft_cover_letter` | `POST /internal/v1/applications/cover-letter` | 60 dtk | 1x | draf teks (belum terkirim) | `backend-api` |
| Autofill lamaran + diff | 6.0/§4.12 | `POST /jobs/{id}/application-drafts` | Sync | — | opsional (hanya susunan kalimat) | 20 dtk | 1x | `application_drafts.content`, `diff` | **`backend-api`** (fakta & diff deterministik) |
| Analisis kualitas CV | 7.1 | `POST /assistant/cv-analysis` | Async | `analyze_cv` | `POST /internal/v1/assistant/cv-analysis` | 60 dtk | 1x | hasil sementara (tidak disimpan permanen) | `backend-api` |
| Skill gap | 7.2 | `POST /assistant/skill-gap` | Sync | — | **tidak memanggil AI** | — | — | respons langsung | **`backend-api`** (FR-AST-02) |
| Latihan wawancara (pertanyaan & umpan balik) | 7.3 | `POST /assistant/interview/questions`, `/feedback` | Sync | — | `POST /internal/v1/assistant/interview/questions`, `/feedback` | 20 dtk | 1x | respons langsung (tidak disimpan) | `backend-api` (kuota) |
| Tanya jawab karier | 7.4 | `POST /assistant/chat` | Sync | — | `POST /internal/v1/assistant/chat` | 20 dtk | 1x | respons langsung (tidak disimpan, O-05) | `backend-api` (konteks profil & kuota) |
| Pemecahan CV menjadi klaim | 10.0 | `POST /cvs/{id}/approve` | Async | `classify_claims` | `POST /internal/v1/claims/split` | 60 dtk | 1x | `cv_claims` (status dipaksa `UNVERIFIED_CLAIM`) | `backend-api` (status FR-CLM-02) |
| Risk Score | 9.0 | publish & cron | Async | `assess_job_risk` | — | 30 dtk | — | `job_risk_assessments` | **`backend-api`** (FR-GJR-02) |
| Orkestrasi agen (usulan tool) | 11.0 | `POST /agent/runs` | Sync | — | `POST /internal/v1/agent/propose` | 20 dtk | 1x | `agent_runs`, `agent_actions` | `backend-api` (allowlist, state machine, eksekusi) |
| Eksekusi aksi agen approved | 11.0 | approve HITL | Async | `agent_action` | opsional (bila perlu) | 60 dtk | — | `agent_actions.state`, `result` | `backend-api` |

Catatan: Kolom "Dihitung di" mempertegas pemisah tanggung jawab — LLM hanya menghasilkan penilaian/teks/vektor per item; seluruh agregasi, status, dan keputusan deterministik di `backend-api`.

---

## 4. Alur orkestrasi utama

### 4.1 Pipeline CV → embedding → matching

```mermaid
sequenceDiagram
  actor S as Pencari Kerja
  participant API as apps/api
  participant Q as Redis/BullMQ
  participant W as apps/worker
  participant AI as backend-ai
  participant DB as PostgreSQL + pgvector
  S->>API: POST /cvs (PDF/DOCX ≤5MB)
  API->>DB: cvs (parse_status=pending) + upload Cloudinary
  API->>Q: enqueue parse_cv
  API-->>S: 202 { task_id }
  Q->>W: parse_cv
  W->>W: ekstrak teks (PDF/DOCX/OCR opsional, maks 20k char)
  W->>AI: POST /internal/v1/cv/parse { text }
  AI-->>W: data terstruktur + model_version (retry 1x bila skema invalid)
  W->>DB: parsed_data + parse_status=success
  S->>API: POST /cvs/{id}/approve
  API->>DB: parsed_data final + merge profil (field disetujui)
  API->>Q: enqueue embed_cv + classify_claims
  API-->>S: 202 { task_id }
  Q->>W: embed_cv
  W->>W: sanitasi atribut dilindungi
  W->>AI: POST /internal/v1/embeddings { purpose:'cv', text }
  AI-->>W: { model_version, dimension, embedding }
  W->>DB: cvs.embedding (pgvector)
  W->>Q: enqueue match (trigger=cv_ready)
```

### 4.2 Matching & skor deterministik (paling kritis)

```mermaid
sequenceDiagram
  participant W as apps/worker (backend-api)
  participant DB as PostgreSQL + pgvector
  participant AI as backend-ai
  participant LLM as LLM API
  W->>DB: 5.1 cakupan + saringan lowongan open & kandidat berhak
  W->>DB: 5.1.4 pra-seleksi pgvector N=50 + ambang (pelamar selalu dipertahankan)
  loop tiap pasangan terpilih
    W->>W: sanitasi atribut dilindungi (FR-MAT-17); bobot TIDAK dikirim
    W->>AI: POST /internal/v1/match/evaluate-indicators { job_id, criteria[], candidate }
    AI->>LLM: prompt penilaian indikator (suhu rendah, teks dibungkus data)
    LLM-->>AI: skor per indikator + alasan + bukti (JSON)
    AI->>AI: validasi skema (retry maks 2x) + EvidenceVerifier (FR-MAT-08)
    AI-->>W: { model_version, indicators[{criterion_id, score|null, reason, evidence}] }
    W->>W: hitung FR-MAT-09/10/11 (bobot terisi, coverage, mandatory_status)
    W->>DB: upsert match_results + match_criterion_scores
  end
```

- Gagal satu pasangan (mis. `AI_OUTPUT_INVALID` setelah retry) → catat `match_failures`, lanjut pasangan lain (FR-MAT-07, O-15). Error transport global (provider down) → retry job exponential backoff 3x lalu DLQ (NFR-AND-02).

### 4.3 Orkestrasi agen & HITL (proses 11.0)

```mermaid
sequenceDiagram
  actor U as Pengguna
  participant API as apps/api (core/agent)
  participant AI as backend-ai (/agent/propose)
  participant DB as PostgreSQL
  participant Q as Redis/BullMQ
  participant W as apps/worker
  U->>API: POST /agent/runs { purpose, message }
  API->>AI: POST /internal/v1/agent/propose (tools allowlist, step_limit=8)
  AI-->>API: proposals[{tool_name, arguments}] + model_version
  loop tiap proposal (maks 8)
    API->>API: validasi allowlist + JSON Schema/Zod + otorisasi pengguna + kelas risiko (dari registry)
    alt risk_class = read/draft
      API->>DB: agent_actions PROPOSED->EXECUTING->SUCCEEDED
    else risk_class = sensitive
      API->>DB: agent_actions PENDING_APPROVAL (expires_at = +24 jam)
      U->>API: POST /agent/actions/{id}/approve (hanya pemilik)
      API->>DB: APPROVED (decided_by, decided_at)
      API->>Q: enqueue agent_action (jobId deterministik)
      Q->>W: agent_action
      W->>W: lock atomik APPROVED->EXECUTING, eksekusi idempoten (send_application / send_evidence_request)
      W->>DB: SUCCEEDED / FAILED + result + audit
    end
  end
```

- Persetujuan bersifat **per-argumen**; perubahan argumen membuat aksi baru; keputusan yang sama tidak dieksekusi dua kali (guideline HITL).
- Approval hasil AI biasa (ekstraksi CV, usul lowongan, surat lamaran, autofill) bukan HITL Console, melainkan alur review/setujui di frontend–backend (TRD-15 §5.2/5.3).

### 4.4 Asisten karier & skill gap

- **Skill gap (FR-AST-02):** sinkron di `backend-api`, tanpa LLM; membandingkan `seeker_skills` vs `job_skills`; saran belajar dari katalog/konfigurasi; tidak memakai kuota AI.
- **Chat / wawancara (FR-AST-03/04):** sinkron `apps/api` → `backend-ai`; konteks profil disanitasi; **tanpa penyimpanan riwayat** (FR-AST-07, O-05); kuota 20/hari pengguna dicek `backend-api` sebelum memanggil AI; penafian (FR-AST-06) selalu dikembalikan/ditampilkan.
- **Analisis CV (FR-AST-01):** async `analyze_cv` via worker; hasil dikembalikan lewat task tanpa menyimpan riwayat permanen.

---

## 5. Prompt, skema, dan versioning

- **Lokasi:** prompt di `packages/ai/resources/prompts/{task}/{version}.md`; JSON Schema di `packages/ai/resources/schemas/{task}/{version}.json`; salinan kontrak publik di `packages/contracts/schemas/*.schema.json` (direview `backend-api`).
- **Format versi:** `model_version = "{provider}:{model}/{prompt_name}@v{n}"` (contoh: `openai:gpt-x/indicator_scoring@v2`). Disimpan bersama hasil (`match_results.model_version`, task result) dan dikirim ke frontend/log.
- **Siklus perubahan:** `draft` → uji evaluasi (NFR-AI-07) → `active` → `deprecated`. Prompt/skema lama tidak ditimpa; perubahan breaking membuat versi baru.
- **Gate rilis:** perubahan prompt/model/providers wajib menjalankan `php artisan ai:eval` (laporan akurasi/konsistensi pada dataset berlabel CV & lowongan) sebelum aktivasi di produksi.
- **Tidak ada prompt hardcode** di controller atau di `backend-api` (NFR-PEM-05).

---

## 6. Pipeline guardrail (berurutan)

| # | Tahap | Lokasi | Aturan |
|---|---|---|---|
| 1 | Validasi input & batas ukuran | `backend-api` | Teks CV maks 20.000 karakter (Lampiran B); tolak payload kosong/berlebihan; rate limit endpoint AI (NFR-SEC-05) |
| 2 | Sanitasi atribut dilindungi | `backend-api` | Buang jenis kelamin, agama, suku, usia/tanggal lahir, status pernikahan, foto, disabilitas sebelum kirim (FR-MAT-17, AC-16, NFR-PRV-08) |
| 3 | Pembungkus data & instruksi sistem | `backend-ai` | Teks pengguna dibungkus `<user_data>...</user_data>`; sistem melarang mengikuti perintah di dalam data (NFR-AI-03, FR-CV-08, AC-07) |
| 4 | Panggilan LLM terbatas | `backend-ai` | Suhu rendah (0–0.2), timeout < timeout job, `max_tokens` wajar, abstraksi provider (NFR-AI-02, NFR-POR-02) |
| 5 | Validasi skema + retry | `backend-ai` | Validasi JSON Schema; retry CV 1x, penilaian 2x; gagal → `422 AI_OUTPUT_INVALID` (NFR-AI-04, FR-CV-07, FR-MAT-07) |
| 6 | Guard semantik | `backend-ai` + `backend-api` | Tolak/abaikan field skor akhir/status dari LLM; klaim selalu dipaksa `UNVERIFIED_CLAIM` (FR-CLM-02); agen hanya usul alat (NFR-AI-05) |
| 7 | Verifikasi bukti | `backend-ai` (+ validasi ulang `backend-api`) | Kutipan bukti harus ada di data kandidat; jika tidak → `score: null`, alasan `"bukti tidak ditemukan"` (FR-MAT-08, AC-11) |
| 8 | Perhitungan deterministik & persistensi | `backend-api` | Skor akhir/cakupan/wajib/skill gap/risk score dihitung kode; simpan dengan `model_version` & `computed_at` (FR-MAT-09..12, NFR-AI-05) |

---

## 7. Klasifikasi error, retry, fallback, dan DLQ

| Kondisi | Terjadi di | Klasifikasi | Penanganan | Dampak ke pengguna |
|---|---|---|---|---|
| Provider 5xx / timeout / network error | `backend-ai` | Transient | `backend-ai` → `503 AI_UNAVAILABLE`; worker retry exponential backoff maks 3x (5/10/20 dtk), lalu DLQ (NFR-AND-02) | Status "tertunda", fitur non-AI tetap jalan (NFR-AND-04) |
| Provider rate limit (429) | `backend-ai` | Transient | Kembalikan `503 AI_UNAVAILABLE` (bukan 429 ke user); worker retry backoff; konfigurasi concurrency worker rendah | Proses tertunda |
| Keluaran skema invalid | `backend-ai` | Transient/lokal | Retry skema (CV 1x, penilaian 2x, lainnya 1x); tetap gagal → `422 AI_OUTPUT_INVALID`; worker: pasangan `match` ditandai gagal (`match_failures`), job CV `parse_status='failed'` | CV gagal → diarahkan ke CV builder/manual (FR-CV-12); pasangan gagal "belum dinilai" |
| Bukti tidak ditemukan | `backend-ai` | Bisnis (bukan error) | `score = null`, `reason = "bukti tidak ditemukan"`; `backend-api` mengeluarkan dari perhitungan & mencatat `missing_info` | Ditampilkan sebagai informasi belum tersedia (AC-11) |
| Error validasi permanen (input tidak sah, akses ditolak) | `backend-api` | Unrecoverable | Lempar `UnrecoverableError`; tidak di-retry; catat log | Pesan galat jelas |
| Kuota pengguna habis | `backend-api` | Bisnis | Tolak `429 RATE_LIMITED` dengan `reset_at` (FR-AST-05) | Pesan batas & kapan reset |
| `backend-ai` mati total | infra | Transient | `apps/api`/`apps/worker` menangkap `ECONNREFUSED` → `AI_UNAVAILABLE`; tugas antre/retry; alert | Fitur AI tertunda; fitur non-AI normal |
| Pasangan match gagal di tengah batch | `backend-api` | Per-item | Catat `match_failures`, lanjut pasangan lain; tidak menggagalkan seluruh batch (FR-MAT-07) | Pasangan tampil "belum dinilai" |

Idempotensi (NFR-AND-03): `jobId` deterministik per aksi; upsert untuk `match_results`/`criterion_scores`; `agent_actions` dikunci atomik sebelum eksekusi; email memakai `idempotencyKey`.

---

## 8. Embedding & pra-seleksi vektor dalam orkestrasi

| Langkah | Pemilik | Detail |
|---|---|---|
| 1. Siapkan teks | `backend-api` | Ambil teks CV/lowongan; sanitasi atribut dilindungi; potong maks 20.000 karakter |
| 2. Buat vektor | `backend-ai` | `POST /internal/v1/embeddings` → memanggil model embedding → kembalikan `{ model_version, dimension, embedding }` (tidak disimpan) |
| 3. Simpan vektor | `backend-api` | Simpan `cvs.embedding` / `jobs.embedding` + `embedding_model_version` (pgvector) |
| 4. Pra-seleksi 5.1.4 | `backend-api` | Query HNSW `ORDER BY embedding <=> :jobEmbedding LIMIT N` (N=50), buang `similarity < threshold`, **pelamar selalu dipertahankan** (FR-MAT-05) |
| 5. Penilaian 5.2 | `backend-ai` | Hanya pasangan hasil pra-seleksi yang dinilai LLM (hemat biaya, NFR-AI-08) |
| 6. Re-embed | `backend-api` | Jika `embedding_model_version` berubah, tandai baris untuk backfill re-embedding |

Catatan: dimensi vektor harus konsisten antara CV, lowongan, dan model embedding (mis. `vector(1536)`); perubahan model/dimensi = migrasi kolom + backfill terkontrol.

---

## 9. Kuota, biaya, caching, dan reuse

- **Kuota asisten AI (FR-AST-05):** 20 permintaan/pengguna/hari (Lampiran B), dicek `backend-api` lewat Redis `ai_quota:{userId}:{YYYY-MM-DD}` sebelum memanggil AI (`cv-analysis`, `interview/*`, `chat`). `skill-gap` tidak dihitung (tanpa AI).
- **Pra-seleksi embedding (FR-MAT-05, NFR-AI-08):** membatasi jumlah pasangan ke LLM (N=50 + ambang).
- **Batas panjang teks:** 20.000 karakter CV ke LLM (Lampiran B).
- **Reuse/caching:** hash konten + `model_version` untuk embedding: jika teks & model sama, pakai vektor tersimpan (hindari panggil ulang). Hasil penilaian matching di-upsert berdasarkan `(job_id, seeker_id)` dan dapat dipakai ulang bila kriteria & input tidak berubah.
- **Concurrency worker:** worker `match` konkurensi rendah (mis. 2) agar laju LLM terkendali (NFR-SKL-02).
- **Biaya/token:** `backend-ai` mengembalikan header `X-AI-Model-Version`, `X-AI-Usage-Input-Tokens`, `X-AI-Usage-Output-Tokens`, `X-AI-Cost-USD`; `backend-api` mencatatnya ke log/metrik per `task_id`/`request_id` (NFR-OBS-02). Alert bila biaya/error melampaui ambang (NFR-OBS-03).
- **Tidak ada API key AI di `backend-api`/`frontend`** (NFR-SEC-07).

---

## 10. Observabilitas, evaluasi, dan pemantauan bias

- **Log terstruktur JSON (NFR-OBS-01):** `timestamp`, `service`, `request_id`, `task_id`, `task_name`, `model_version`, `duration_ms`, `status`, `error_code`, `input_tokens`, `output_tokens`, `cost_usd` — **tanpa isi CV/pesan pengguna** (NFR-SEC-11).
- **Metrik (NFR-OBS-02):** latensi & laju galat panggilan AI, kedalaman antrean & DLQ, durasi tugas, laju gagal parsing/matching, token & biaya LLM per tugas.
- **Alert (NFR-OBS-03):** laju galat tinggi, DLQ bertambah, biaya LLM melewati ambang.
- **Evaluasi (NFR-AI-07):** dataset berlabel CV & lowongan di `packages/ai/resources/ai/eval-dataset/`; `php artisan ai:eval` menghasilkan metrik kualitas; wajib lulus sebelum mengaktifkan versi prompt/model baru.
- **Bias (NFR-AI-09):** pantau distribusi skor antar kelompok anonim secara berkala dari hasil evaluasi/agregat; temuan ditinjau, bukan penalti otomatis.
- **Transparansi pengguna:** `model_version` tersimpan pada hasil; UI menampilkan label AI + penafian (FR-MAT-19, FR-AST-06).

---

## 11. Konfigurasi & environment variable

| Variabel | Service | Default usulan | Keterangan |
|---|---|---|---|
| `ORCHESTRATOR_URL` | backend-api | `http://localhost:8000` | Base URL `backend-ai` |
| `SERVICE_TOKEN` | backend-api & backend-ai | (wajib diisi) | Shared secret untuk `/internal/v1/*` (NFR-SEC-07) |
| `PRESELECT_N` | backend-api | `50` | FR-MAT-05 (Lampiran B) |
| `SIMILARITY_THRESHOLD` | backend-api | (kalibrasi) | FR-MAT-05 |
| `MANDATORY_SCORE_THRESHOLD` | backend-api | `50` | FR-MAT-11 |
| `AI_QUOTA_PER_DAY` | backend-api | `20` | FR-AST-05 |
| `MATCH_WORKER_CONCURRENCY` | backend-api | `2` | NFR-SKL-02 |
| `CV_TEXT_MAX_CHARS` | backend-api | `20000` | Lampiran B |
| `AI_PROVIDER` | backend-ai | (belum dipilih, O-09) | Driver provider (`openai`/`anthropic`/`azure`/`bedrock`/dll.) |
| `LLM_MODEL` / `EMBEDDING_MODEL` | backend-ai | (belum dipilih) | Model aktif; mengubah = pertimbangkan re-embed |
| `EMBEDDING_DIM` | backend-ai & backend-api | sesuai model | Validasi dimensi vektor |
| `LLM_TEMPERATURE` | backend-ai | `0.1` | Untuk ekstraksi/penilaian/klaim (NFR-AI-02) |
| `LLM_TIMEOUT_MS` | backend-ai | `25000` | Lebih kecil dari timeout job worker |
| `LLM_MAX_SCHEMA_RETRIES` | backend-ai | per tugas (`cv:1`, `scoring:2`) | FR-CV-07, FR-MAT-07 |

Semua rahasia di `.env`/secret manager, tidak di-commit (hanya `.env.example`).

---

## 12. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-ORC-01 | Kontrak orkestrasi: `orchestrator.openapi.yaml`, JSON Schema per tugas, contoh payload, review lintas sisi | backend-ai | backend-api, frontend | 1 | T-ARC-01 | Semua endpoint internal & schema disepakati dan direview; CI kontrak lolos |
| T-ORC-02 | Prompt & schema registry berversi + format `model_version` | backend-ai | backend-api | 3 | T-ARC-09, T-ORC-01 | Semua prompt/skema di repo; `model_version` konsisten dikembalikan |
| T-ORC-03 | Abstraksi provider LLM/embedding + konfigurasi model & timeout | backend-ai | - | 3 | T-AI-01 | Provider dapat diganti lewat config (NFR-POR-02); tanpa hardcode SDK di controller |
| T-ORC-04 | `AiClient` HTTP di `backend-api` (service token, X-Request-ID, timeout, klasifikasi error transient vs permanen) | backend-api | backend-ai | 3 | T-ORC-01, T-ARC-03 | Timeout & error mapping sesuai §7; request-id diteruskan |
| T-ORC-05 | Orkestrasi pipeline matching: pra-seleksi pgvector → `evaluate-indicators` → skor deterministik → persistensi | backend-api | backend-ai | 4 | TRD-05, T-ORC-04 | AC-10/AC-11/AC-12 lolos; bobot tidak pernah dikirim ke AI |
| T-ORC-06 | Orkestrasi embedding & pra-seleksi vektor (kirim teks tersanitasi, simpan vektor, HNSW query, re-embed) | backend-api | backend-ai | 4 | TRD-03, TRD-04, T-ORC-04 | FR-CV-11, FR-LOW-08, FR-MAT-05; NFR-SKL-03 |
| T-ORC-07 | Pipeline guardrail: sanitasi atribut dilindungi + wrap data + `EvidenceVerifier` + guard semantik | backend-ai | backend-api | 4 | T-ORC-02 | AC-07, AC-11, AC-16 lolos; tidak ada field skor akhir/status dari LLM |
| T-ORC-08 | Retry/backoff/DLQ lintas service + penanganan status "tertunda" & per-pair failure | backend-api | backend-ai | 4 | T-ARC-06, T-ORC-04 | NFR-AND-02/03/04; FR-MAT-07; satu pasangan gagal tidak menggagalkan batch |
| T-ORC-09 | Kuota asisten harian + cost/token logging via header `X-AI-*` + alert ambang biaya | backend-api | backend-ai | 5 | T-ORC-04, TRD-07 | FR-AST-05; NFR-OBS-02/03; token/biaya tercatat per tugas |
| T-ORC-10 | Evaluasi dataset berlabel (`php artisan ai:eval`) + hook pemantauan bias | backend-ai | backend-api | 4–5 | T-ORC-02 | Laporan evaluasi tersedia; gate sebelum ganti prompt/model (NFR-AI-07/09) |
| T-ORC-11 | Orkestrasi tool calling & HITL: allowlist, validasi argumen, state machine, enqueue `agent_action` idempoten | backend-api | backend-ai, frontend | 4 | TRD-12, T-ORC-04 | AC-25/AC-26; keputusan tidak dieksekusi dua kali |
| T-ORC-12 | Integrasi frontend untuk AI: `AsyncTaskStatus`, label AI & penafian, penanganan `AI_UNAVAILABLE`/429 | frontend | backend-api, backend-ai | 3–5 | TRD-15, T-ORC-04 | Status async/tertunda & disclaimer tampil di seluruh layar AI |

---

## 13. Matriks keterlacakan

| Kebutuhan | Tiket / dokumen |
|---|---|
| NFR-AI-01, 04, 05 | T-ORC-01, T-ORC-02, T-ORC-07, TRD-13 |
| NFR-AI-02, 03, 06 | T-ORC-07, TRD-13 |
| NFR-AI-07, 09 | T-ORC-10 |
| NFR-AI-08; NFR-OBS-02/03 | T-ORC-05, T-ORC-06, T-ORC-09 |
| NFR-AND-02..04; NFR-SKL-02 | T-ORC-08, T-ORC-09 |
| NFR-SEC-07, 08; NFR-POR-02 | T-ORC-03, T-ORC-04, T-ORC-07 |
| FR-CV-06..08, FR-CV-11 | T-ORC-02, T-ORC-06, T-ORC-07, TRD-03/13 |
| FR-LOW-02, 08 | T-ORC-06, TRD-04/13 |
| FR-MAT-05..09, 17 | T-ORC-05, T-ORC-06, T-ORC-07, T-ORC-08, TRD-05 |
| FR-LAM-01; FR-AST-01..07 | T-ORC-09, TRD-06/07/13 |
| FR-CLM-01, 02; FR-AGT-01..07 | T-ORC-11, TRD-11/12/13 |
| AC-07, AC-10, AC-11, AC-16, AC-25, AC-26 | T-ORC-05, T-ORC-07, T-ORC-11 |
| SRS §8.1 (16 tugas AI) | §3 dokumen ini; TRD-13 seluruh endpoint |
