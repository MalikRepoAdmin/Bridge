# TRD-00: Arsitektur, Kontrak, Antrean, Storage, dan Observabilitas

| Keterangan | Isi |
|---|---|
| Dokumen | Technical Requirements Document (TRD) lintas modul |
| Acuan | [PRD-Bridge.md](../prd/PRD-Bridge.md) · [SRS-Bridge-v2.0.md](../srs/SRS-Bridge-v2.0.md) §2.7, §3, §7 |
| Role utama | `backend-api` (platform/fondasi), `backend-ai` (kontrak AI), `frontend` (kontrak web) |
| Role pendukung | Semua role (review kontrak lintas sisi) |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

TRD ini menjadi **standar teknis bersama** yang mengikat seluruh TRD modul:

- Struktur monorepo berdasarkan SRS §2.7.2 dengan **pemisahan bahasa** yang jelas (`Node/TS` vs `PHP/Laravel`).
- Kontrak API (`packages/contracts/`), format galat, autentikasi JWT cookie, dan komunikasi antar-service.
- Pondasi antrean (`packages/queue` + `apps/worker`), storage (Cloudinary), notifikasi (Brevo), database (PostgreSQL + pgvector, Prisma).
- Kepemilikan kerja non-fitur, CI/CD, observabilitas, keamanan, dan operasional.

**Di luar ruang lingkup:** detail logika bisnis tiap modul (TRD-01 sampai TRD-14). Spesifikasi tampilan UI/UX lintas layar ada di [TRD-15-Frontend-UI.md](TRD-15-Frontend-UI.md); spesifikasi orkestrasi AI lintas `backend-api`–`backend-ai` ada di [TRD-16-Orkestrasi-AI.md](TRD-16-Orkestrasi-AI.md).

---

## 2. Struktur repositori dan pemisahan bahasa

```text
/
├── apps/
│   ├── web/                 # frontend (TS, React+Vite) — UI 3 peran, diff review, HITL console
│   ├── api/                 # backend-api (Node/TS, Express) — HTTP API
│   └── worker/              # backend-api (Node/TS, BullMQ) — pemroses 12 tugas async
├── packages/
│   ├── core/
│   │   ├── auth/            # backend-api
│   │   ├── profiles/        # backend-api
│   │   ├── cv/              # backend-api
│   │   ├── jobs/            # backend-api
│   │   ├── matching/        # backend-api
│   │   ├── applications/    # backend-api
│   │   ├── assistant/       # backend-api
│   │   ├── analytics/       # backend-api
│   │   ├── audit/           # backend-api
│   │   ├── risk/            # backend-api
│   │   ├── claims/          # backend-api
│   │   └── agent/           # backend-api
│   ├── database/            # backend-api (Prisma schema, migrasi, seed, pgvector)
│   ├── ai/                  # backend-ai (PHP 8.3 + Laravel 13 + laravel/ai) — MANDIRI
│   ├── queue/               # backend-api (BullMQ: job types, policies, producer, worker glue)
│   ├── storage/             # backend-api (adapter Cloudinary + signed URL)
│   ├── notifications/       # backend-api (adapter Brevo + tabel notifications)
│   ├── contracts/           # BERSAMA, NETRAL BAHASA (OpenAPI YAML, JSON Schema, examples)
│   ├── config/              # backend-api (TS)
│   ├── shared/              # backend-api (TS)
│   └── ui/                  # frontend (TS)
├── docs/{srs,dfd,erd,guideline,prd,trd}/
├── infra/                   # Docker Compose, Dockerfile, workflow CI/CD
├── scripts/{backend,ai,frontend}/
└── tests/e2e/               # frontend (owner) + backend reviews
```

### 2.1 Aturan pemisahan bahasa (wajib)

1. **`packages/ai/` adalah aplikasi Laravel mandiri** (punya `composer.json`, `artisan`, `app/`, `bootstrap/`, `config/`, `routes/`, `vendor/` sendiri). Folder ini **dikecualikan dari npm/pnpm workspace Node**.
2. **Tidak ada import kode lintas bahasa.** `apps/api`, `apps/worker`, `packages/core/*` (TS) tidak boleh meng-import file PHP; `packages/ai` tidak meng-import file TS.
3. **Komunikasi hanya via HTTP** mengikuti `packages/contracts/orchestrator.openapi.yaml`, memakai `SERVICE_TOKEN` + `X-Request-ID`.
4. **`packages/contracts/` hanya berisi spesifikasi netral bahasa** (`.yaml`, `.json`, contoh payload). Tipe TS hasil kode-generate hanya dipakai sisi TS; Laravel memvalidasi JSON Schema secara langsung.
5. **`packages/config`, `packages/shared`, `packages/queue` khusus TS.** `packages/ai` memakai config/helper/antrean Laravel internalnya sendiri — tetapi karena keputusan arsitektur **antrean hanya di backend-api**, `packages/ai` tidak memiliki queue worker dan bersifat sinkron per request.
6. **`packages/ai` tidak mengakses DB domain** (`users`, `jobs`, `cvs`, `match_results`, dll.) dan tidak memiliki API key di service lain — hanya `backend-ai` yang memegang kredensial LLM/embedding.
7. Migrasi dari kondisi repo saat ini: `apps/frontend/` → `apps/web/`; `services/backend/` → `apps/api/` + `apps/worker/` + `packages/*` (TS); `services/agent-orchestrator/` → `packages/ai/` (PHP).

### 2.2 Pemetaan role dev

| Role | Folder yang dipegang | Bahasa |
|---|---|---|
| `frontend` | `apps/web/`, `packages/ui/`, `tests/e2e/` (E2E) | TS |
| `backend-api` | `apps/api/`, `apps/worker/`, `packages/core/*`, `database/`, `queue/`, `storage/`, `notifications/`, `config/`, `shared/`, `infra/` (platform), `scripts/backend/`, seed admin, audit | Node/TS |
| `backend-ai` | `packages/ai/` (agents, prompts, schemas, guardrails, embeddings, tool calling, evaluasi, observabilitas AI/biaya), `scripts/ai/` | PHP/Laravel |
| Bersama | `packages/contracts/`, `docs/`, `docs/trd/`, `scripts/` (struktur), `infra/` (kontribusi Docker/CI per service) | Netral |

---

## 3. Stack teknis dan keputusan

| Komponen | Pilihan | Catatan |
|---|---|---|
| Runtime backend-api | Node.js 22 LTS, TypeScript | sesuai kesepakatan tim |
| Framework API | ExpressJS 4/5 | middleware validasi, autentikasi, rate limit |
| Validasi | Zod | DFD 5.2.3 menyebut `validasi_zod`; skema juga dipakai validasi output AI |
| ORM/migrasi | Prisma + `prisma migrate` | migrasi berversi (NFR-PEM-02) |
| DB | PostgreSQL 16 + ekstensi `pgvector` | tipe `vector`, indeks HNSW; semua data domain |
| Antrean | Redis + BullMQ | **hanya di `backend-api`**; retry exponential backoff + DLQ |
| Storage CV | Cloudinary | folder privat, signed URL berumur pendek; adapter di `packages/storage` |
| Email transaksional | Brevo (API/SMTP) | adapter di `packages/notifications` |
| Backend AI | PHP 8.3 + Laravel 13 + `laravel/ai` (`^1.7`) | `packages/ai`, tanpa queue |
| Provider LLM | Belum dipilih (O-09) | abstraksi provider di `packages/ai` (NFR-POR-02) |
| Frontend | TypeScript, React + Vite | `VITE_API_URL`, port dev 5173 |
| Auth | JWT access 15 menit + refresh 7 hari rotasi | disimpan di cookie `HttpOnly`, `Secure`, `SameSite`; CSRF |
| Hash sandi | `argon2id` | FR-AUT-05, NFR-SEC-02 |

---

## 4. Kontrak API (`packages/contracts/`)

```text
packages/contracts/
├── backend.openapi.yaml        # REST API apps/api untuk apps/web (OpenAPI 3.1)
├── orchestrator.openapi.yaml   # endpoint internal packages/ai untuk apps/api & apps/worker
├── schemas/
│   ├── cv-extraction.schema.json
│   ├── indicator-scoring.schema.json
│   ├── indicator-scoring-request.schema.json
│   ├── claim-split.schema.json
│   ├── agent-tool-proposal.schema.json
│   └── error.schema.json
└── examples/
    ├── register.json
    ├── evaluate-indicators.request.json
    ├── evaluate-indicators.response.json
    └── error.json
```

Aturan:

- **Contract-first:** usulkan perubahan kontrak → review pemilik sisi pemanggil → baru implementasi. `backend.openapi.yaml` diusulkan `backend-api`, wajib direview `frontend`. `orchestrator.openapi.yaml` dan `schemas/*` diusulkan `backend-ai`, wajib direview `backend-api`.
- **Versi endpoint:** `/api/v1/...` (publik), `/internal/v1/...` (orchestrator). Menambah field opsional boleh; menghapus/mengganti arti field wajib naik versi.
- **Format galat seragam** (SRS §3.4):

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Total bobot harus 100%",
    "details": [],
    "request_id": "req_123"
  }
}
```

- Kode error standar: `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `TASK_FAILED`, `AI_UNAVAILABLE`, `INTERNAL_ERROR`.
- Semua request membawa/menghasilkan `X-Request-ID`; diteruskan ke log, job envelope, dan HTTP internal ke `backend-ai`.
- Operasi async mengembalikan `202 Accepted` + `{ "task_id": "<uuid>" }`; status dipantau lewat `GET /api/v1/tasks/{id}` (hanya pemilik tugas/admin).

### 4.1 Autentikasi dan sesi

- `POST /auth/login` menerbitkan:
  - `bridge_access` (JWT, 15 menit, `HttpOnly; Secure; SameSite=Lax; Path=/`) — klaim `sub`, `role`, `jti`, `iat`, `exp`.
  - `bridge_refresh` (opaque/JWT 7 hari, `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`) — dirotasi setiap refresh, reuse detection mencabut seluruh keluarga token.
  - `bridge_csrf` (token CSRF non-HttpOnly atau double-submit header `X-CSRF-Token`) untuk request yang mengubah state (NFR-SEC-09).
- `POST /auth/refresh` memutar refresh token; `POST /auth/logout` mencabut refresh token dan menghapus cookie.
- Frontend tidak pernah menyimpan token di `localStorage`.
- Semua endpoint dilindungi guard peran + otorisasi objek (FR-AUT-09, NFR-SEC-03).

### 4.2 Komunikasi service-to-service

- Header wajib ke `packages/ai`: `Authorization: Bearer <SERVICE_TOKEN>`, `X-Request-ID`, `Content-Type: application/json`.
- `SERVICE_TOKEN` di `.env`, tidak di-commit (NFR-SEC-07); rotasi token tanpa downtime (dukung dua token aktif sementara).
- Timeout per panggilan AI: mengikuti kebijakan job (mis. embedding 10 dtk, penilaian indikator 30 dtk, parsing CV 45 dtk); bila timeout/5xx dikembalikan ke worker untuk retry.
- Satu service mati tidak boleh membuat service lain crash: `apps/api`/`apps/worker` menangani `ECONNREFUSED`/timeout dengan pesan `AI_UNAVAILABLE` dan menandai tugas tertunda (NFR-AND-04).

---

## 5. Antrean dan worker (`packages/queue` + `apps/worker`)

### 5.1 Daftar 12 jenis tugas (SRS §2.7.5)

| Job | Modul `core/*` | Pemanggil backend-ai | Timeout usulan |
|---|---|---|---|
| `parse_cv` | `cv` | `POST /internal/v1/cv/parse` | 60 dtk (NFR-KIN-03) |
| `build_cv` | `cv` | `POST /internal/v1/cv/build` | 120 dtk |
| `embed_cv` | `cv` | `POST /internal/v1/embeddings` | 30 dtk |
| `analyze_job` | `jobs` | `POST /internal/v1/jobs/analyze` | 60 dtk |
| `embed_job` | `jobs` | `POST /internal/v1/embeddings` | 30 dtk |
| `match` | `matching` | `POST /internal/v1/match/evaluate-indicators` | 300 dtk (NFR-KIN-04) |
| `draft_cover_letter` | `applications` | `POST /internal/v1/applications/cover-letter` | 60 dtk |
| `analyze_cv` | `assistant` | `POST /internal/v1/assistant/cv-analysis` | 60 dtk |
| `assess_job_risk` | `risk` | — (kode backend) | 30 dtk |
| `classify_claims` | `claims` | `POST /internal/v1/claims/split` | 60 dtk |
| `send_evidence_request` | `claims` | — (notifikasi Brevo) | 30 dtk |
| `agent_action` | `agent` | `POST /internal/v1/agent/execute` (bila perlu) | 60 dtk |

### 5.2 Kebijakan antrean

- Redis + BullMQ; 1 antrean utama `bridge-tasks`, 1 antrean gagal `bridge-tasks-dlq`.
- Retry: `attempts = 4` (1 percobaan awal + 3 ulang, NFR-AND-02), backoff eksponensial mulai 5 dtk (5/10/20 dtk), `removeOnFail: false`.
- Setelah percobaan terakhir gagal → salin ke `bridge-tasks-dlq` + log/metric + status entitas ditandai tertunda/gagal.
- Error permanen (validasi 4xx, file rusak, akses ditolak) dilempar `UnrecoverableError` agar tidak di-retry.
- Idempotensi (NFR-AND-03): `jobId` deterministik per aksi (hindari karakter `:`), handler wajib upsert/guard status.
- Worker konkurensi dapat disetel lewat env; `match` sebaiknya di worker pool terpisah dengan concurrency lebih rendah agar kuota LLM terkendali (NFR-SKL-02).
- `core/*` tidak meng-import BullMQ/ioredis: port `TaskQueue` didefinisikan di `packages/shared` (atau antarmuka modul), adapter `packages/queue` mengimplementasikannya, `apps` menyambungkan (SRS §2.7.4 #3).
- `packages/ai` tidak memiliki queue worker; seluruh pekerjaan asinkron berasal dari `backend-api`.

### 5.3 Status tugas

- `GET /api/v1/tasks/{id}` membaca status dari BullMQ (`waiting/delayed → pending`, `active → processing`, `completed → success`, `failed → failed`), memverifikasi kepemilikan (`userId` tersimpan di envelope job).
- Bila dibutuhkan riwayat lebih panjang dari retensi Redis (`removeOnComplete` 24 jam/1000 job), simpan ringkasan di tabel `async_tasks` (tambahan `backend-api`, opsional).

---

## 6. Database dan Prisma

- Satu PostgreSQL 16 + pgvector milik `backend-api`; `packages/ai` tidak terhubung ke DB ini.
- Semua tabel memakai `uuid` PK (`gen_random_uuid()`), waktu `timestamptz` UTC.
- Prisma schema di `packages/database/prisma/schema.prisma`; migrasi SQL manual ditambahkan untuk ekstensi/indeks khusus:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE INDEX idx_cvs_embedding  ON cvs  USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_jobs_embedding ON jobs USING hnsw (embedding vector_cosine_ops);
```

- Perubahan skema dari SRS v2.1 wajib ada di migrasi awal:
  - `cvs.deleted_at TIMESTAMPTZ NULL`
  - `match_results.coverage NUMERIC NOT NULL CHECK (coverage >= 0 AND coverage <= 100)`
  - `match_results.mandatory_status TEXT NOT NULL` (enum `all_met|not_met|unknown`)
  - `jobs.is_remote BOOLEAN NOT NULL DEFAULT false`
  - `users.deleted_at TIMESTAMPTZ NULL`
  - Tabel tambahan `notifications` (keputusan O-04; detail TRD-14).
- Aturan kepemilikan tabel: hanya modul pemilik yang menulis (SRS §2.7.3, NFR-PEM-10); modul lain memanggil antarmuka publik modul pemilik.
- Seed admin awal (`FR-AUT-12`) dijalankan lewat perintah internal `npm run seed:admin`, bukan API publik.
- Backup harian, RPO 24 jam, RTO 4 jam (NFR-AND-05), diuji berkala; enkripsi at-rest untuk volume DB dan file CV (NFR-PRV-05).

---

## 7. Storage (Cloudinary) — `packages/storage`

- Antarmuka port: `FileStorage { uploadPrivate(buffer, meta): Promise<{key,url}>; getSignedUrl(key, ttlSec): Promise<string>; delete(key): Promise<void> }`.
- Implementasi: Cloudinary SDK (`cloudinary`), upload `resource_type: raw/image`, `type: private`/authenticated delivery, folder `bridge/cvs/{uuid}`, nama file acak (NFR-SEC-06).
- Validasi upload di API: ekstensi `.pdf`/`.docx`, MIME + magic bytes (`%PDF`, `PK\x03\x04`), maks 5 MB (Lampiran B), tolak selain itu (`415`/`413`).
- Signed URL berumur pendek (mis. 5 menit) untuk `GET /cvs/{id}/file`; hanya pemilik CV atau HR pelamar lowongan terkait.
- Enkripsi at-rest (NFR-PRV-05): Cloudinary dikonfigurasi private/encrypted delivery; jika perlu enkripsi sisi aplikasi, gunakan AES-256-GCM dengan kunci di secret manager.
- Penghapusan: saat CV dihapus permanen atau akun dihapus (NFR-PRV-04), panggil `delete(key)`; CV yang masih dipakai lamaran memakai soft delete (O-18).
- Pemindaian malware disarankan (NFR-SEC-06): hook opsional sebelum parsing (ClamAV/service scan) dengan fallback manual.

---

## 8. Notifikasi dan email (ringkas)

Detail di [TRD-14-Notifikasi.md](TRD-14-Notifikasi.md).

- Email transaksional lewat **Brevo** (`BREVO_API_KEY`, `EMAIL_FROM`), adapter di `packages/notifications`.
- Notifikasi in-app disimpan di tabel `notifications` (`user_id`, `type`, `title`, `body`, `data`, `read_at`, `created_at`) dan ditampilkan frontend.
- Pengiriman email dilakukan sebagai job async/outbox agar tidak memblokir request; retry singkat + log kegagalan.
- Tidak ada PII sensitif di subjek/body email selain yang diperlukan.

---

## 9. Keamanan, privasi, dan observabilitas

- **Keamanan dasar:** helmet (header keamanan), CORS allowlist domain frontend, rate limit (login 5/15 menit/akun+IP, AI 20/hari/user, upload), validasi Zod semua input, kueri Prisma berparameter, CSRF proteksi cookie, `argon2id`, pemindaian dependensi di CI (NFR-SEC-01..11).
- **Privasi:** minimisasi data, `consent_at`, tidak meminta atribut agama/suku/status pernikahan/foto (NFR-PRV-03), sanitasi atribut dilindungi sebelum kirim ke AI/embedding (FR-MAT-17, NFR-PRV-08), log tidak memuat kata sandi/token/isi CV (NFR-SEC-11), prosedur insiden dan kontrak penyedia LLM (NFR-PRV-06/07).
- **Observabilitas:** log JSON (`pino` di Node, Monolog JSON di Laravel) wajib berisi `timestamp`, `level`, `service`, `request_id`, `task_id` (bila ada), `user_id` (tanpa PII), `duration_ms`, `error_code`. Metrik: latensi/galat API, kedalaman antrean, durasi tugas, laju gagal parsing/matching, token & biaya LLM per tugas (NFR-OBS-01..03). Alert ke kanal tim saat DLQ/error rate/biaya melewati ambang.
- **Endpoint `/health`** di `apps/api`, `apps/worker` (liveness/readiness), dan `packages/ai` (cek konfigurasi provider tanpa memanggil LLM).

---

## 10. CI/CD, Docker, dan kepemilikan non-fitur

- Satu workflow per project sesuai guideline: `frontend.yml`, `backend.yml` (mencakup `packages/ai` bila path `packages/ai/**` berubah — atau `ai.yml` terpisah untuk PHP lint/test), `contracts.yml`.
- Build context Docker tiap unit: `apps/web` (static/nginx), `apps/api`, `apps/worker`, `packages/ai` (PHP-FPM/artisan serve). Node workspace root untuk paket TS; Composer hanya di `packages/ai`.
- Definition of Done (guideline): test & build lolos, kontrak + `.env.example` diperbarui, endpoint `/health`, bisa deploy tanpa men-deploy project lain, alur approve & reject dites (HITL), README/docs diperbarui, aturan dependensi SRS §2.7.4 ditegakkan di CI (NFR-PEM-07/08/09).
- Kepemilikan non-fitur (disepakati): `backend-api` = DB/migrasi, seed admin, audit, Docker/CI/backup/observability dasar, ekspor/hapus data PDP; `backend-ai` = observabilitas AI, biaya/token, evaluasi prompt, prompt versioning; `frontend` = E2E, aksesibilitas WCAG; review silang untuk `contracts/`.

---

## 11. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-ARC-01 | Siapkan struktur monorepo SRS + pemisahan workspace TS/PHP (`packages/ai` dikecualikan dari npm workspace) | backend-api | backend-ai, frontend | 1 | - | Struktur folder sesuai §2; `npm ci` & `composer install` terpisah berhasil |
| T-ARC-02 | Kontrak awal: `backend.openapi.yaml`, `orchestrator.openapi.yaml`, `schemas/`, `examples/` | backend-api | backend-ai, frontend | 1 | T-ARC-01 | Kontrak memuat endpoint Lampiran A + endpoint internal AI; direview 3 role |
| T-ARC-03 | Bootstrap Express + middleware (helmet, CORS, request-id, error handler, Zod) | backend-api | frontend | 1 | T-ARC-01 | `/health` OK; format galat seragam; request-id di respons |
| T-ARC-04 | Prisma schema awal 23 tabel + tambahan v2.1 (`coverage`, `mandatory_status`, `cvs.deleted_at`, `notifications`) + pgvector | backend-api | - | 1 | T-ARC-01 | Migrasi dari nol berhasil di PostgreSQL + pgvector; seed admin |
| T-ARC-05 | Autentikasi JWT cookie + refresh rotasi + CSRF + RBAC guard | backend-api | frontend | 1 | T-ARC-03, T-ARC-04 | Cookie HttpOnly; refresh rotasi; 403 untuk peran salah (AC-03) |
| T-ARC-06 | `packages/queue`: tipe 12 job, policy retry/backoff/DLQ, producer, worker glue | backend-api | - | 3 | T-ARC-04 | Job idempoten, retry 3x → DLQ, `GET /tasks/{id}` pemilik |
| T-ARC-07 | Bootstrap `apps/worker` + graceful shutdown + log terstruktur | backend-api | - | 3 | T-ARC-06 | Worker start/stop bersih; log JSON dengan task_id/request_id |
| T-ARC-08 | `packages/storage` adapter Cloudinary (private + signed URL + delete) | backend-api | frontend | 3 | T-ARC-03 | Upload/ambil signed URL/hapus teruji; validasi MIME/ukuran |
| T-ARC-09 | `packages/ai` bootstrap Laravel 13 + laravel/ai + auth `SERVICE_TOKEN` + `/health` | backend-ai | backend-api | 3 | T-ARC-02 | Endpoint internal menolak tanpa token; health OK |
| T-ARC-10 | Docker + CI/CD per project + aturan dependensi CI + pemindaian dependensi | backend-api | backend-ai, frontend | 1 | T-ARC-01 | Workflow `frontend.yml`, `backend.yml`, `ai.yml`/`contracts.yml` jalan |
| T-ARC-11 | Observabilitas: log JSON + metrik dasar + alert DLQ/error/biaya | backend-api | backend-ai | 3 | T-ARC-07 | Metrik antrean/latensi tampil; alert DLQ teruji |
| T-ARC-12 | Prosedur backup DB harian + uji restore (RPO 24j, RTO 4j) + seed admin | backend-api | - | 1 | T-ARC-04 | Skrip backup & restore terdokumentasi; seed admin idempoten |

---

## 12. Matriks keterlacakan

| Kebutuhan | Tiket terkait |
|---|---|
| NFR-PEM-01, 06, 07, 08 | T-ARC-01, T-ARC-10 |
| NFR-PEM-02, 04, 05, 09 | T-ARC-02, T-ARC-04, T-ARC-10 |
| NFR-KIN-01, 02; NFR-SKL-01, 02 | T-ARC-03, T-ARC-06, T-ARC-07 |
| NFR-AND-01..05 | T-ARC-06, T-ARC-11, T-ARC-12 |
| NFR-SEC-01..11 | T-ARC-03, T-ARC-05, T-ARC-08, T-ARC-10 |
| NFR-OBS-01..03 | T-ARC-03, T-ARC-07, T-ARC-11 |
| NFR-POR-01, 02 | T-ARC-01, T-ARC-09, T-ARC-10 |
| FR-AUT-12 (seed admin) | T-ARC-04, T-ARC-12 |
| FR-MAT-18 (matching di worker) | T-ARC-06, T-ARC-07, TRD-05 |
| SRS §2.7.5 (12 job) | T-ARC-06, T-ARC-07 |
