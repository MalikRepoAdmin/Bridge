# TRD-13: Backend AI / Agent Orchestrator (`packages/ai`)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Layanan AI (`backend-ai`) |
| Paket/Folder | `packages/ai/` (aplikasi Laravel mandiri; padanan `services/agent-orchestrator` di repo saat ini) |
| Proses DFD / SRS | 3.2, 3.4, 4.2, 4.4, 5.2, 6.1, 7.1, 7.3, 7.4, 10.0, 11.0; SRS §8 |
| Role utama | `backend-ai` |
| Role pendukung | `backend-api` (kontrak, validasi input/output, penerusan `model_version`), `frontend` (label AI & disclaimer) |
| Bahasa / framework | PHP 8.3, Laravel 13, `laravel/ai` ^1.7 |
| Database | **Tidak memakai DB domain.** Tidak ada penyimpanan riwayat percakapan (`agent_conversations` tidak dipakai — O-05). |
| Kebutuhan | NFR-AI-01..09; NFR-POR-02; NFR-SEC-07, 08; NFR-OBS-01, 02; FR-CV-06/07/08; FR-CV-11; FR-LOW-02/08; FR-MAT-06/07/08; FR-LAM-01; FR-AST-01/03/04; FR-CLM-02; FR-AGT-01/03/07; AC-06, AC-07, AC-11, AC-21, AC-26 |
| Status | Draf 1.0 — 26 Desember 2026 |

> **Dokumen terkait:** untuk spesifikasi orkestrasi lintas service (`backend-api` ↔ `backend-ai`: pipeline guardrail, retry/DLQ, quota/biaya, tool calling & HITL, embedding/pra-seleksi) lihat [TRD-16-Orkestrasi-AI.md](TRD-16-Orkestrasi-AI.md). Dokumen ini fokus pada layanan internal `packages/ai`.

---

## 1. Tujuan dan batas tanggung jawab

`backend-ai` adalah satu-satunya pemilik panggilan ke penyedia LLM dan model embedding. Layanan ini **stateless** terhadap data domain, **tanpa antrean** (keputusan tim: antrean hanya di `backend-api`), dan hanya dapat dipanggil oleh `backend-api` melalui HTTP internal.

**Yang dikerjakan `backend-ai`:**
- Menyimpan dan memuat prompt berversi + JSON Schema keluaran (NFR-AI-01, NFR-PEM-05).
- Memanggil LLM/model embedding lewat abstraksi provider (NFR-POR-02), suhu rendah & timeout untuk ekstraksi/penilaian (NFR-AI-02).
- Validasi skema keluaran + retry sesuai batas (CV 1x, penilaian 2x — FR-CV-07, FR-MAT-07).
- Guardrail prompt injection (pembungkus data, NFR-AI-03) dan pemeriksaan bukti (FR-MAT-08).
- Menghasilkan `model_version`, metadata token & biaya untuk observabilitas (NFR-OBS-02).
- Menyediakan endpoint embedding stateless (vektor dikembalikan ke `backend-api`, tidak disimpan di sini).
- Menyediakan usulan tool calling untuk agen (FR-AGT-01/07) — eksekusi tetap di `backend-api`.
- Menyimpan/menjalankan himpunan data evaluasi berlabel (NFR-AI-07) dan dukungan pemantauan bias (NFR-AI-09).

**Yang TIDAK boleh dikerjakan `backend-ai`:**
- Mengakses DB domain atau jaringan internal selain penyedia LLM (NFR-SEC-08).
- Menyimpan riwayat percakapan/sesi latihan (FR-AST-07, O-05).
- Menghitung skor akhir (FR-MAT-09), cakupan (FR-MAT-10), status syarat wajib (FR-MAT-11), skill gap (FR-AST-02), Risk Score (FR-GJR-02), status klaim (FR-CLM-02), atau mengubah status lamaran (FR-LAM-11).
- Menyimpan vektor embedding atau melakukan pra-seleksi vektor (milik `backend-api`).
- Menjalankan antrean/worker sendiri (antrean hanya di `backend-api`).
- Menerima data kandidat tanpa sanitasi atribut dilindungi dari `backend-api` (namun tetap memvalidasi ulang secara defensif — FR-MAT-17).

---

## 2. Struktur internal `packages/ai/`

```text
packages/ai/
├── composer.json / composer.lock          # dependency PHP (mandiri, dikecualikan dari npm workspace)
├── artisan
├── bootstrap/
├── config/
│   └── ai.php                             # provider, model, timeout, batas retry, versi prompt
├── routes/
│   └── internal.php                       # /internal/v1/* dengan middleware service token
├── app/
│   ├── Http/
│   │   ├── Middleware/VerifyServiceToken.php
│   │   └── Controllers/Internal/
│   │       ├── CvController.php
│   │       ├── JobsController.php
│   │       ├── EmbeddingController.php
│   │       ├── MatchController.php
│   │       ├── ApplicationController.php
│   │       ├── AssistantController.php
│   │       ├── ClaimsController.php
│   │       └── AgentController.php
│   ├── Ai/
│   │   ├── Providers/                     # abstraksi LLM & embedding (provider TBD, O-09)
│   │   ├── Prompts/                       # pemuat prompt berversi
│   │   ├── Schemas/                       # validator JSON Schema keluaran
│   │   ├── Guardrails/
│   │   │   ├── WrapUserData.php           # penanda data, anti prompt injection
│   │   │   ├── EvidenceVerifier.php       # FR-MAT-08 cek kutipan ada di data kandidat
│   │   │   └── SanitizeInput.php          # buang atribut dilindungi (defense in depth)
│   │   └── Evaluations/                   # himpunan data & laporan evaluasi (NFR-AI-07)
│   ├── Services/
│   │   ├── LlmService.php                 # retry skema, timeout, temperature, token usage
│   │   ├── EmbeddingService.php
│   │   └── CostLogger.php                 # log token & biaya (tanpa konten pengguna)
│   └── Support/                           # helper, error mapping
├── resources/
│   ├── prompts/{task}/{version}.md        # mis. cv_parse/v1.md, indicator_scoring/v1.md
│   └── schemas/{task}/{version}.json      # JSON Schema berversi (source of truth)
├── tests/
├── .env.example                           # AI_PROVIDER, LLM/EMBEDDING creds, SERVICE_TOKEN, LOG_CHANNEL
└── Dockerfile
```

- **Migrasi `agent_conversations`** dari skeleton Laravel dihapus/tidak dipakai (O-05, FR-AST-07).
- Formatter & linter: `laravel/pint`, PHPUnit/Pest; workflow CI `ai.yml` hanya jalan saat `packages/ai/**` atau `packages/contracts/**` berubah (NFR-PEM-08).
- **Provider LLM & model**: belum dipilih (O-09). Konfigurasi `AI_PROVIDER` + model di `.env`; `config/ai.php` mendukung driver provider (mis. openai/anthropic/azure/bedrock lewat `laravel/ai`). Kode tidak boleh memanggil SDK provider langsung di controller; selalu lewat `Ai\Providers`.

---

## 3. Daftar endpoint internal (`orchestrator.openapi.yaml`)

Semua endpoint memerlukan header `Authorization: Bearer <SERVICE_TOKEN>`, `X-Request-ID`; respons JSON; timeout di bawah timeout job `backend-api`; tidak ada endpoint publik.

| Metode | Path | Dipanggil untuk | Request ringkas | Response ringkas | Retry skema |
|---|---|---|---|---|---|
| POST | `/internal/v1/cv/parse` | FR-CV-06/07/08 | `{ text, request_id }` | `{ model_version, data: {education[], experience[], skills[], certifications[]} }` | 1x |
| POST | `/internal/v1/cv/build` | FR-CV-02 | `{ profile }` | `{ model_version, cv: {...skema} }` | 1x |
| POST | `/internal/v1/jobs/analyze` | FR-LOW-02 | `{ title?, responsibilities?, qualifications? }` | `{ model_version, cleaned_description, suggested_indicators[] }` | 1x |
| POST | `/internal/v1/embeddings` | FR-CV-11, FR-LOW-08 | `{ purpose: 'cv'|'job', text }` | `{ model_version, dimension, embedding: number[] }` | 0 (retry HTTP di worker) |
| POST | `/internal/v1/match/evaluate-indicators` | FR-MAT-06/07/08 | `{ job_id, criteria[], candidate }` (tanpa bobot) | `{ model_version, indicators[{criterion_id, score, reason, evidence}] }` | 2x |
| POST | `/internal/v1/applications/cover-letter` | FR-LAM-01 | `{ cv_summary, job, seeker_profile? }` | `{ model_version, text }` | 1x |
| POST | `/internal/v1/assistant/cv-analysis` | FR-AST-01 | `{ cv_text }` | `{ model_version, analysis: {strengths[], gaps[], suggestions[]} }` | 1x |
| POST | `/internal/v1/assistant/interview/questions` | FR-AST-03 | `{ position, job_description? , count? }` | `{ model_version, questions[] }` | 1x |
| POST | `/internal/v1/assistant/interview/feedback` | FR-AST-03 | `{ position, question, answer }` | `{ model_version, feedback, strengths[], improvements[] }` | 1x |
| POST | `/internal/v1/assistant/chat` | FR-AST-04 | `{ message, profile_context }` | `{ model_version, answer }` | 1x |
| POST | `/internal/v1/claims/split` | FR-CLM-01/02 | `{ cv_text, parsed_data? }` | `{ model_version, claims[{claim_type, claim_text, source_quote}] }` | 1x |
| POST | `/internal/v1/agent/propose` | FR-AGT-01/07 | `{ message, context?, tools[], step_limit: 8 }` | `{ model_version, proposals[{tool_name, arguments}] }` | 1x |

**Format `model_version`:** `{provider}:{model}/{prompt_name}@v{n}` contoh `openai:gpt-x/indicator_scoring@v1`.
**Header respons opsional:** `X-AI-Model-Version`, `X-AI-Usage-Input-Tokens`, `X-AI-Usage-Output-Tokens`, `X-AI-Cost-USD` (diteruskan `backend-api` ke log/metrik — NFR-OBS-02).
**Kode galat internal:** `422 AI_OUTPUT_INVALID` (setelah retry gagal), `503 AI_UNAVAILABLE` (provider down/timeout setelah batas internal), `401 UNAUTHORIZED` (service token salah), `429` tidak dipakai (kuota milik `backend-api`).

---

## 4. Prompt, skema, dan guardrail

### 4.1 Versioning (NFR-AI-01, NFR-PEM-05)
- Setiap tugas punya folder prompt & schema berversi: `resources/prompts/{task}/v1.md`, `resources/schemas/{task}/v1.json`.
- Prompt memuat: peran sistem, aturan keluaran JSON ketat, skema, penanda bahwa isi `<user_data>...</user_data>` adalah data bukan instruksi.
- Perubahan prompt/skema wajib versi baru (`v2`), tidak menimpa versi lama di produksi; hasil menyimpan `model_version` agar audit dapat menelusuri versi.
- Prompt/skema di repo, bukan hardcode di controller (NFR-PEM-05).

### 4.2 Guardrail wajib
1. **Anti prompt injection (NFR-AI-03, FR-CV-08, AC-07):** bungkus teks CV/pesan dengan tag data; instruksi sistem melarang mengikuti perintah di dalam data; fungsi `WrapUserData` melakukan escaping pembatas.
2. **Validasi skema (NFR-AI-04):** setiap keluaran divalidasi JSON Schema + validator; retry sesuai tabel (CV 1x, penilaian 2x); bila tetap invalid → `422 AI_OUTPUT_INVALID` (worker menandai gagal tanpa menggagalkan batch untuk matching).
3. **Pemeriksaan bukti (FR-MAT-08, AC-11):** untuk tiap indikator berskor, `EvidenceVerifier` memeriksa apakah `evidence` benar-benar ada di data kandidat (normalisasi spasi, case-insensitive, fallback kesamaan token/substring dengan ambang tinggi). Tidak ditemukan → `score=null`, `reason="bukti tidak ditemukan"`, `evidence=null`.
4. **Sanitasi atribut dilindungi (FR-MAT-17):** `backend-api` membuang field terlarang sebelum kirim; `backend-ai` memvalidasi ulang request schema dan menolak/mengabaikan field terlarang (defense in depth).
5. **Tidak ada kewenangan keputusan (NFR-AI-05):** schema penilaian tidak memiliki field `total_score`/`weighted_score`/`coverage`; schema klaim tidak menerima `status` dari LLM; schema agen hanya mengusulkan `tool_name` + `arguments` (eksekusi di `backend-api`).
6. **Tanpa penyimpanan konten (FR-AST-07, NFR-SEC-11):** request/response tidak ditulis ke DB/file log konten; hanya metadata (tugas, durasi, token, biaya, `model_version`, `request_id`).
7. **Suhu & timeout (NFR-AI-02):** ekstraksi, penilaian indikator, klasifikasi klaim memakai temperature `0–0.2`; timeout panggilan provider lebih kecil dari timeout job worker (mis. 25 dtk untuk penilaian).

### 4.3 Provider abstraction & kegagalan (NFR-POR-02, SRS §8.4)
- `Ai\Providers\LlmProviderInterface` + `EmbeddingProviderInterface`: `complete(systemPrompt, userPrompt, schema, options)`, `embed(text)`.
- Error transient provider (5xx/timeout/rate limit) dikembalikan `503 AI_UNAVAILABLE` → `backend-api` worker melakukan retry exponential backoff 3x lalu DLQ (NFR-AND-02, NFR-AND-04).
- Error permanen (4xx konten tidak aman, schema output invalid setelah retry) → `422 AI_OUTPUT_INVALID` → job ditandai gagal permanen / `UnrecoverableError`.

---

## 5. Observabilitas, biaya, evaluasi (NFR-AI-07/08/09, NFR-OBS)

- **Cost & token:** `CostLogger` mencatat per request: `request_id`, `task`, `model_version`, `input_tokens`, `output_tokens`, `estimated_cost_usd`, `duration_ms`, `status` — tanpa isi CV/pesan. Metrik diteruskan ke `backend-api` lewat header/JSON metadata; alert biaya di `backend-api`/infra (NFR-OBS-02/03).
- **Evaluasi prompt/model (NFR-AI-07):** `resources/ai/eval-dataset/` berisi contoh CV & lowongan berlabel + skema penilaian; command `php artisan ai:eval --prompt=indicator_scoring@v1` menghasilkan laporan akurasi/konsistensi. Wajib dijalankan setiap perubahan prompt/model sebelum rilis.
- **Pemantauan bias (NFR-AI-09):** dukungan log distribusi skor per kelompok (dari data evaluasi / hasil anonim) untuk ditinjau berkala; tidak mengubah skor otomatis.
- **Log JSON (Monolog):** field `request_id`, `task`, `model_version`, `duration_ms`, `status`, `error_code`; redaksi konten wajib (NFR-SEC-11).

---

## 6. Keamanan

- Middleware `VerifyServiceToken`: bandingkan token constant-time; tolak 401 tanpa token valid; tidak ada endpoint publik.
- Kredensial penyedia LLM hanya di env `packages/ai` (NFR-SEC-07); tidak ada API key di `backend-api`/`frontend`.
- Outbound network hanya ke endpoint penyedia LLM/embedding; tidak ada akses DB/jaringan internal (NFR-SEC-08).
- Validasi ukuran input (teks CV maks 20.000 karakter; tolak payload berlebihan untuk mencegah abuse biaya).
- Perubahan `orchestrator.openapi.yaml`/schema wajib direview `backend-api` (kontrak).

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-AI-01 | Bootstrap `packages/ai`: Laravel 13 + `laravel/ai`, struktur folder, config provider, hapus pemakaian `agent_conversations` | backend-ai | backend-api | 3 | T-ARC-09 | Aplikasi jalan mandiri; `/health`; tidak ada migrasi conversation aktif |
| T-AI-02 | Infrastruktur prompt & schema berversi + `LlmService` (validasi skema, retry, temperature, timeout, anti injection) | backend-ai | backend-api | 3 | T-AI-01 | Prompt/skema di repo; `WrapUserData`; retry sesuai konfigurasi |
| T-AI-03 | Endpoint `POST /internal/v1/embeddings` + `EmbeddingService` + provider abstraction | backend-ai | backend-api | 4 | T-AI-01 | Mengembalikan vektor + `model_version`; tidak menyimpan data; dimensi konsisten |
| T-AI-04 | Endpoint `POST /internal/v1/cv/parse`, `cv/build`, `jobs/analyze` + schema validation | backend-ai | backend-api | 3–5 | T-AI-02 | AC-06 & AC-07 didukung; skema sesuai SRS §8.3 |
| T-AI-05 | Endpoint `POST /internal/v1/match/evaluate-indicators` + `EvidenceVerifier` (FR-MAT-08) + retry 2x | backend-ai | backend-api | 4 | T-AI-02 | AC-11 lolos; schema tanpa total score; suhu rendah |
| T-AI-06 | Endpoint `POST /internal/v1/applications/cover-letter`, `assistant/cv-analysis` | backend-ai | backend-api | 4–5 | T-AI-02 | Skema valid; tidak menyimpan konten |
| T-AI-07 | Endpoint `POST /internal/v1/assistant/interview/questions`, `interview/feedback`, `assistant/chat` (stateless) | backend-ai | backend-api | 5 | T-AI-02 | Tidak ada penyimpanan riwayat (O-05); disclaimer diteruskan |
| T-AI-08 | Endpoint `POST /internal/v1/claims/split` (tanpa field status) | backend-ai | backend-api | 3 | T-AI-02 | Skema klaim hanya tipe/teks/kutipan; tidak menentukan status |
| T-AI-09 | Endpoint `POST /internal/v1/agent/propose` (tool calling terkendali, maks 8 langkah, validasi argumen) | backend-ai | backend-api | 4 | T-AI-02 | Hanya mengusulkan alat dari allowlist; AC-26 didukung |
| T-AI-10 | Observabilitas biaya/token + evaluasi dataset (`php artisan ai:eval`) + CI `ai.yml` | backend-ai | backend-api | 4–5 | T-AI-02, T-ARC-10 | Laporan biaya/token dan evaluasi tersedia; CI PHP lolos |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| NFR-AI-01..04, NFR-PEM-05 | T-AI-02, T-AI-03, T-AI-04, T-AI-05 |
| NFR-AI-05 | T-AI-05, T-AI-08, T-AI-09 |
| NFR-AI-06 | T-AI-05, T-AI-06 |
| NFR-AI-07, 09 | T-AI-10 |
| NFR-AI-08; NFR-OBS-02 | T-AI-10, TRD-07 |
| NFR-POR-02; NFR-SEC-07, 08 | T-AI-01, T-AI-03 |
| FR-CV-06..08, FR-LOW-02, FR-MAT-06..08, FR-LAM-01, FR-AST-01/03/04, FR-CLM-02, FR-AGT-01/07 | T-AI-04..T-AI-09 |
