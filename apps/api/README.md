# `@bridge/api`

HTTP API `backend-api` (Express + TypeScript) untuk Bridge: autentikasi JWT cookie,
status tugas async, dan observabilitas dasar (T-ARC-03, T-ARC-05, T-ARC-06, T-ARC-11).

## Perintah

```bash
pnpm --filter @bridge/api dev        # tsx watch src/index.ts
pnpm --filter @bridge/api build      # tsc -p tsconfig.json
pnpm --filter @bridge/api start      # node dist/index.js
pnpm --filter @bridge/api typecheck
pnpm --filter @bridge/api test
```

## Endpoint observabilitas

| Metode & Path | Keterangan |
|---|---|
| `GET /health` | Liveness; mengembalikan `status`, `service`, `timestamp`, `request_id` |
| `GET /metrics` | Metrik Prometheus text format (`text/plain; version=0.0.4`) |
| `GET /metrics?format=json` | Snapshot JSON metrik (counter, gauge, histogram) |

Metrik utama API:

- `bridge_api_requests_total{method,route,status_code}` — jumlah request per pola route.
- `bridge_api_errors_total{method,route,status_code}` — request dengan status 5xx.
- `bridge_api_request_duration_seconds{method,route}` — histogram latensi request (detik).
- `bridge_api_error_rate` — laju galat 5xx pada jendela pengamatan berjalan.
- `bridge_alerts_total{alert_type,severity}` — jumlah alert yang dipicu.

Request ke `/metrics` sendiri tidak dihitung dalam metrik request API.

## Log JSON terstruktur (NFR-OBS-01)

Setiap baris log berupa JSON satu baris (pino) dengan `timestamp` ISO 8601 UTC,
`level` label, `service`, `request_id`, `user_id` (bila terautentikasi, tanpa PII),
`duration_ms`, `error_code` (bila galat), serta `status`. Header sensitif
(`authorization`, `cookie`, `set-cookie`) diredaksi dan body/query string tidak
dicatat.

## Alert (NFR-OBS-03)

Alert laju galat API dievaluasi pada setiap respons selesai menggunakan jendela
berjalan. Alert selalu ditulis ke log terstruktur (`event: "alert_triggered"`) dan
dikirim ke webhook kanal tim bila `ALERT_WEBHOOK_URL` diisi (payload JSON `AlertEvent`
dengan header `X-Bridge-Alert-Type` dan `X-Bridge-Alert-Severity`). Cooldown per jenis
alert mencegah banjir notifikasi.

## Endpoint notifikasi in-app (T-NOT-05)

Semua endpoint memerlukan cookie autentikasi `bridge_access` (dan CSRF `X-CSRF-Token` untuk request yang mengubah state).

| Metode & Path | Keterangan |
|---|---|
| `GET /api/v1/me/notifications` | Daftar notifikasi `channel='in_app'` milik pengguna (`?unread_only=true`, `?page=1`, `?limit=20`, maks 100). Respons `{ data, meta, unread_count }`. |
| `PATCH /api/v1/me/notifications/{id}/read` | Tandai satu notifikasi milik pengguna sebagai dibaca (`read_at` terisi; `403` bila bukan pemilik, `404` bila tidak ditemukan / bukan notifikasi in-app). |
| `POST /api/v1/me/notifications/read-all` | Tandai semua notifikasi in-app belum dibaca milik pengguna sebagai dibaca. Respons `{ updated }`. |

Notifikasi email (`channel='email'`) tidak diekspos ke frontend. Pemicu in-app untuk lamaran (`application.submitted`), perubahan status lamaran (`application.status_changed`), dan verifikasi perusahaan (`company.verification_decided`) disediakan oleh `@bridge/notifications` (`createNotificationTriggers`).

## Email transaksional (T-NOT-02, TRD-14 §2 & §4)

- `POST /api/v1/auth/register` mengirim email konfirmasi registrasi (`template: registration_confirmation`, tautan `${FRONTEND_URL}/login`) sesuai FR-AUT-06; kegagalan email tidak menggagalkan registrasi dan tercatat sebagai baris `notifications` `failed`.
- Pengiriman email pada aplikasi berjalan asinkron melalui outbox Redis/BullMQ `bridge-email` (`createLazyEmailDeliveryOutbox`) dan diproses worker `apps/worker`. `sendEmail()` menyimpan baris `notifications(channel='email', status='pending')` lalu enqueue job dan langsung kembali; worker memperbarui `sent`/`failed` dengan retry singkat (`EMAIL_OUTBOX_RETRY_ATTEMPTS`, exponential backoff `EMAIL_OUTBOX_RETRY_BACKOFF_MS`).
- Dedupe berbasis `idempotencyKey` memakai Redis `SET NX EX` (`createRedisEmailDedupeStore`, jendela `EMAIL_DEDUPE_WINDOW_SECONDS`, default 60 dtk) sehingga event yang sama tidak mengirim email ganda; bila Redis bermasalah dedupe bersifat fail-open.

## Rate limit endpoint lowongan publik (TRD-04 §5.7)

- `GET /api/v1/public/jobs` (scope `search`) dan `GET /api/v1/public/jobs/{id}` (scope `detail`) memakai fixed-window per IP pada kunci Redis `public_jobs_rl:{scope}:{ip}` dengan default **60 permintaan / 60 detik** (`PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS`, `PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS`). Melebihi batas → `429 RATE_LIMITED` (`details[0]`: `code=PUBLIC_JOBS_RATE_LIMITED`, `reset_at`) + header `Retry-After`. Di `NODE_ENV=test` default memakai limiter in-memory; runtime memakai adapter Redis.
- `POST /api/v1/jobs/{id}/analyze` memakai fixed-window per pengguna pada kunci Redis `job_analyze_rl:{userId}` dengan default **10 permintaan / 900 detik** (`JOB_ANALYZE_RATE_LIMIT_MAX_REQUESTS`, `JOB_ANALYZE_RATE_LIMIT_WINDOW_SECONDS`). Melebihi batas → `429 RATE_LIMITED` (`details[0]`: `field=analyze`, `code=JOB_ANALYZE_RATE_LIMITED`, `reset_at`) + header `Retry-After`.

## Rate limit endpoint auth publik (T-AUT-06 / TRD-01 §6)

- Rate limit login gagal (`POST /api/v1/auth/login`): 5 kegagalan per 15 menit per akun+IP (`login_fail:{emailLower}:{ip}`) → 429 `RATE_LIMITED` dengan `Retry-After` & `details.reset_at`.
- Rate limit umum (`POST /api/v1/auth/register`, `/auth/password/forgot`, `/auth/password/reset`): fixed-window per endpoint dan IP pada kunci Redis `auth_rl:{scope}:{ip}` dengan default **5 permintaan / 15 menit** (`AUTH_RATE_LIMIT_MAX_REQUESTS`, `AUTH_RATE_LIMIT_WINDOW_SECONDS`). Scope terpisah per endpoint sehingga limit `/register` tidak memblokir `/password/forgot`. Permintaan melebihi batas → `429 RATE_LIMITED` (`details[0]`: `field=scope`, `code=AUTH_RATE_LIMITED`, `reset_at`) + header `Retry-After` sesuai OpenAPI `RateLimited`. Permintaan dihitung sebelum validasi Zod (termasuk respons 422) untuk mencegah abuse.
- Di lingkungan `NODE_ENV=test`, default memakai limiter in-memory agar pengujian tidak bergantung Redis; runtime (`development`/`production`) dan `apps/api/src/index.ts` memakai adapter Redis (`createRedisAuthRateLimiter`).

## Tampilan log audit admin (T-ANA-03, TRD-08 §4 & §5.3)

- `GET /api/v1/admin/audit-logs` hanya untuk role `admin` (`401` tanpa sesi, `403` untuk non-admin) dan bersifat baca saja; tidak ada endpoint mutasi untuk `audit_logs` (FR-ANA-07).
- Filter query: `user_id` (UUID), `action` (prefix/persis, mis. `auth.login`), `entity`, `entity_id` (UUID), `from`/`to` (ISO 8601, inklusif), `page` (≥1), `limit` (1–100, default 20). Urutan `created_at DESC`; respons `{ data: AuditLog[], meta: { page, limit, total } }` dengan field `id`, `user_id`, `action`, `entity`, `entity_id`, `metadata`, `created_at`.
- Logika baca berada di `@bridge/core/audit` (`ListAuditLogsQuerySchema`, `createAuditLogQueryService`); adapter Prisma `createPrismaAuditRepository` menyediakan `create` + `list` (tanpa update/delete) dan route berada di `apps/api/src/modules/audit/audit.routes.ts`.

## Profil, katalog skill, visibilitas & verifikasi perusahaan (T-PRF-01..05, TRD-02)

Modul bisnis `@bridge/core/profiles` (`packages/core/profiles`) menangani logika profil dan verifikasi; adapter Prisma berada di `apps/api/src/modules/profiles/prisma-repository.ts`. Semua endpoint `/me/*` memakai `user_id` dari token dan memerlukan peran `seeker`; endpoint `/company*` memerlukan `employer`; endpoint `/admin/*` memerlukan `admin`; `/skills` terbuka untuk pengguna terautentikasi.

| Metode & Path | Keterangan |
|---|---|
| `GET, PUT /api/v1/me/profile` | Lihat/ubah profil pencari kerja; `PUT` membuat profil bila belum ada dan tidak pernah mengubah `is_searchable`. |
| `GET, POST /api/v1/me/educations`, `PUT, DELETE /api/v1/me/educations/{id}` | CRUD pendidikan dengan otorisasi pemilik (`403`) dan validasi rentang tanggal (`422`). |
| `GET, POST /api/v1/me/experiences`, `PUT, DELETE /api/v1/me/experiences/{id}` | CRUD pengalaman; `end_date: null` berarti masih bekerja. |
| `GET, POST /api/v1/me/certifications`, `PUT, DELETE /api/v1/me/certifications/{id}` | CRUD sertifikasi dengan tanggal terbit/kedaluwarsa opsional. |
| `PUT /api/v1/me/skills` | Ganti seluruh keterampilan secara transaksional (`{ skills: [{ skill_id, level?, years? }] }`), `level` 1–5, `years >= 0`, tanpa duplikat. |
| `PATCH /api/v1/me/visibility` | Atur `{ is_searchable: boolean }` (default `false`); perubahan dicatat ke audit `profile.visibility_changed` dengan nilai lama & baru. |
| `GET /api/v1/skills?q=&page=&limit=` | Cari katalog skill (nama/kategori, case-insensitive) dengan paginasi; default limit 20. |
| `POST /api/v1/admin/skills`, `PATCH /api/v1/admin/skills/{id}`, `DELETE /api/v1/admin/skills/{id}` | Kelola katalog skill admin; nama unik case-insensitive (`409`), hapus ditolak `409` bila dipakai `seeker_skills`/`job_skills`. |
| `GET, PUT /api/v1/company`, `POST /api/v1/company/verification` | Profil perusahaan (satu per employer) dan pengajuan verifikasi (`pending`; `409` bila sudah `verified`; `422` bila nama perusahaan kosong). |
| `GET /api/v1/admin/verifications?status=&page=&limit=`, `PATCH /api/v1/admin/verifications/{companyId}` | Antrean verifikasi dan keputusan `verified`/`rejected` (`reason?`); setiap keputusan mencatat audit `company.verification_decided` serta mengirim notifikasi in-app + email `company_verification` ke pemilik perusahaan. |
| `GET /api/v1/seekers/{id}` | Akses HR (employer) hanya untuk kandidat yang melamar ke lowongan perusahaannya atau profil `is_searchable=true` (FR-PRF-13, AC-04). |

Saat registrasi berhasil, `authService.register()` memanggil `initializeProfileForUser()` untuk membuat profil kosong (`seeker_profiles` atau `companies`) sesuai TRD-01 §5.1 langkah 4; kegagalan inisialisasi tidak menggagalkan registrasi.

## Lowongan, publikasi & pencarian publik (T-LOW-01..03, T-LOW-06, TRD-04)

Modul bisnis `@bridge/core/jobs` (`packages/core/jobs`) menangani draf lowongan, skill/criteria, publikasi, dan pencarian publik; adapter Prisma berada di `apps/api/src/modules/jobs/prisma-repository.ts`. Semua endpoint manajemen lowongan memerlukan cookie autentikasi + peran `employer` (CSRF `X-CSRF-Token` untuk request yang mengubah state) dan memakai `company_id` dari profil perusahaan milik sesi, bukan dari body.

| Metode & Path | Keterangan |
|---|---|
| `POST, GET /api/v1/jobs` | Buat draf lowongan (`201`, status `draft`); daftar lowongan milik perusahaan sendiri (`?status=draft|open|closed`, `?page=1`, `?limit=20` maks 100). |
| `GET /api/v1/jobs/criteria-template` | Templat bobot awal indikator seleksi FR-LOW-05 (`weights` 30/25/20/10/10/5 + `criteria` siap dikirim ke `PUT /jobs/{id}/criteria`). Memerlukan peran `employer`. |
| `GET, PUT /api/v1/jobs/{id}` | Lihat/ubah lowongan milik sendiri (`403` bila milik employer lain, `404` bila tidak ada). Validasi rentang gaji `salary_min <= salary_max`. |
| `PUT /api/v1/jobs/{id}/skills` | Ganti daftar skill lowongan secara transaksional (`skill_id`, `is_required`, `min_level` nullable 1–5). Respons berupa `Job` lengkap. |
| `PUT /api/v1/jobs/{id}/criteria` | Ganti indikator & bobot (`type`, `description`, `weight` 0–100 desimal 2 angka, `is_mandatory`). Respons `{ criteria, total_weight, is_valid }`; draf boleh tersimpan walau total != 100. Bobot awal FR-LOW-05 tersedia sebagai `DEFAULT_CRITERIA_WEIGHTS` (`skill 30, experience 25, technical 20, education 10, special 10, certification 5`). Pada lowongan `open`, total wajib 100 (`422 WEIGHT_TOTAL_NOT_100`), perubahan dicatat audit `job.criteria_changed` dan memicu task `match` (`trigger: hr_request`). |
| `POST /api/v1/jobs/{id}/analyze` | Minta AI merapikan deskripsi & mengusulkan indikator (`202 { task_id }`), enqueue task `analyze_job`. Hasil usulan tersedia via `GET /api/v1/tasks/{task_id}` dan tidak menimpa lowongan otomatis. Dikenai rate limit per pengguna (`429 JOB_ANALYZE_RATE_LIMITED`). |
| `POST /api/v1/jobs/{id}/publish` | Validasi lengkap FR-LOW-06/07 (perusahaan `verified`, total bobot 100, judul/tanggung jawab/kualifikasi/lokasi atau remote/jenis pekerjaan terisi, minimal 1 indikator, minimal 1 skill wajib). Gagal → `422` dengan seluruh alasan dan lowongan tetap `draft`; sudah `open`/`closed` → `409`. Sukses → `200 { id, status: 'open', embedding_status: 'processing' }`, audit `job.published`, serta enqueue task `embed_job`, `assess_job_risk` (`trigger: publish`), dan `match` (`trigger: job_published`). |
| `POST /api/v1/jobs/{id}/close` | Tutup lowongan `open` → `closed` (`200 Job`), mencatat audit `job.closed` (`status_from: open`, `status_to: closed`). Lowongan `draft` atau sudah `closed` → `409`. Lowongan tertutup tidak muncul di `/public/jobs` dan tidak dinilai matching. |
| `GET /api/v1/public/jobs` | Publik tanpa login. Hanya lowongan `status='open'`. Filter `q` (full-text PostgreSQL `search_vector @@ plainto_tsquery('simple', q)` + fallback ILIKE judul/kualifikasi), `location` (ILIKE), `job_type`, `salary_min`/`salary_max` (overlap rentang; lowongan tanpa gaji tersaring bila filter gaji dipakai), `is_remote`, paginasi `page`/`limit` (default 20, maks 50). Dikenai rate limit per IP. |
| `GET /api/v1/public/jobs/{id}` | Publik tanpa login. Detail lowongan `open` lengkap dengan skills & criteria; draf/closed → `404`; `embedding` tidak pernah dikirim. Dikenai rate limit per IP. |

Skema database `jobs` dilengkapi pada migrasi `20261229183000_jobs_search_and_columns`: kolom `embedding_model_version`, `updated_at`, generated column `search_vector` (`tsvector`) + index GIN `idx_jobs_search_vector`, index katalog `jobs_status_created_at_idx`, verifikasi `is_remote`, index HNSW `idx_jobs_embedding`, serta CHECK gaji/level/bobot.

## Matching & ranking (T-MAT-01..03, T-MAT-05/06/08, T-ORC-05/06/08, TRD-05)

Skema database matching dilengkapi pada migrasi `20261229210000_matching_schema`: tabel `match_failures` (unik per `job_id`+`seeker_id`, CHECK `attempts >= 1`), verifikasi index ranking `match_results_seeker_id_total_score_idx` dan `match_results_job_id_total_score_idx`, serta index kegagalan matching. Kolom `match_results.coverage` dan `mandatory_status` serta tabel `match_criterion_scores` sudah tersedia.

Modul domain `@bridge/core/matching` (`packages/core/matching`) bebas adapter; adapter Prisma berada di `apps/api/src/modules/matching/prisma-repository.ts`.

- **Seleksi scope 5.1 (T-MAT-02)**: `resolveMatchScope()` memetakan kelima trigger: `cv_ready`/`seeker_request` → kandidat × semua lowongan `open`; `job_published`/`hr_request` → satu lowongan × semua kandidat eligible; `application_created` → pasangan pelamar–lowongan tunggal. Kandidat eligible adalah pelamar lowongan tersebut atau (`is_searchable = true` dan memiliki CV `parse_status='success'` dengan `deleted_at IS NULL`) (FR-MAT-03, FR-MAT-04).
- **Pra-seleksi vektor 5.1.4 (T-MAT-03, FR-MAT-05, NFR-SKL-03)**: `preselectCandidates()` memakai pgvector cosine distance langsung pada `cvs.embedding` dengan `ORDER BY ... <=> job_embedding LIMIT PRESELECT_N` (default 50) agar planner dapat memakai index HNSW `idx_cvs_embedding`, membuang non-pelamar dengan similarity di bawah `SIMILARITY_THRESHOLD` (default 0.35), mengambil CV sukses terbaru per seeker, dan **selalu mempertahankan pelamar** walau tanpa embedding/di bawah ambang. Bila `jobs.embedding` belum siap, scope lowongan/pasangan mengembalikan `skipped_reason=job_embedding_not_ready` (dipicu ulang oleh `embed_job`).
- **Sanitasi atribut dilindungi (T-MAT-05, FR-MAT-17, AC-16)**: `packages/shared/src/protected-attributes.ts` menghapus kategori dilindungi (`gender`, `religion`, `ethnicity`, `birthDate`, `age`, `maritalStatus`, `photo`, `disability`) dari payload kandidat sebelum dikirim ke AI dan memotong teks CV (`DEFAULT_CV_TEXT_MAX_CHARS`). `PUT /jobs/{id}/criteria` menolak deskripsi indikator yang memuat atribut dilindungi (`422 VALIDATION_ERROR`, `code=protected_attribute_not_allowed`).
- **Skor berbobot (T-MAT-06, FR-MAT-09..12, AC-10/AC-12)**: `computeWeightedScore()` menghitung `total_score` 0–100 dua desimal dari indikator terisi (`score = 0` dihitung, hanya `null` yang dikecualikan), `coverage` (% bobot terisi), `mandatory_status` (`all_met`/`not_met`/`unknown` dengan ambang `MANDATORY_SCORE_THRESHOLD`, default 50), dan ringkasan deterministik backend. Persistensi melakukan upsert transaksional `match_results` per `(job_id, seeker_id)`, upsert `match_criterion_scores`, menghapus skor indikator yang sudah tidak ada, dan menghapus baris `match_failures` setelah penilaian ulang berhasil.
- **API ranking & rekomendasi 5.4 (T-MAT-08, FR-MAT-13..16/19)**: semua respons penilaian menyertakan `ai_disclaimer` dan tidak pernah mengembalikan `embedding`.

| Metode & Path | Akses | Keterangan |
|---|---|---|
| `GET /api/v1/me/recommendations?page=&limit=` | seeker | Rekomendasi lowongan `open` milik kandidat, urut `total_score DESC` lalu preferensi lokasi/jenis pekerjaan, dengan `summary`, `coverage`, `mandatory_status`, `computed_at`, `ai_disclaimer` |
| `POST /api/v1/me/recommendations/refresh` | seeker (CSRF) | Enqueue `match` (`trigger: seeker_request`) → `202 { task_id }` |
| `GET /api/v1/jobs/{id}/candidates?mandatory_status=&page=&limit=` | employer pemilik | Peringkat kandidat (`total_score`, `coverage`, `mandatory_status`, `summary`, `computed_at`); pasangan gagal ditampilkan `scored=false` + `failure_reason` ("belum dinilai") di bawah kandidat terurut, tanpa duplikasi pasangan yang sudah punya hasil; filter status wajib |
| `GET /api/v1/jobs/{id}/candidates/{seekerId}` | employer pemilik | Detail skor/alasan/bukti per indikator, `seeker_profile`, `missing_info`, `coverage`, `mandatory_status`, `model_version`, `ai_disclaimer`; `404` bila belum dinilai |
| `GET /api/v1/jobs/{id}/compare?seekers=a,b` | employer pemilik | Perbandingan 2–4 kandidat unik (ID UUID); `422` untuk jumlah/duplikat/format tidak valid, `404` bila hasil kandidat tidak ditemukan |
| `POST /api/v1/jobs/{id}/rematch` | employer pemilik (CSRF) | Enqueue `match` (`trigger: hr_request`, `jobId`) → `202 { task_id }` |

Otorisasi objek: HR hanya dapat mengakses lowongan milik perusahaannya (`403` untuk non-pemilik, `404` bila lowongan tidak ada); seeker hanya rekomendasi miliknya (`403` untuk peran lain). Worker `match` (`T-MAT-07`, `T-ORC-05/06/08`) melakukan pra-seleksi vektor → `evaluate-indicators` → skor deterministik → persistensi, dengan kegagalan per pasangan dicatat ke `match_failures`, error transient dilempar untuk retry/backoff/DLQ, konkurensi dibatasi `MATCH_WORKER_CONCURRENCY`, serta re-embed menimpa vektor + `embedding_model_version` lalu memicu match ulang.

## Lamaran, autofill diff review, dan seleksi pelamar (T-LAM-01..06, TRD-06)

Modul domain `@bridge/core/applications` (`packages/core/applications`) bebas adapter; adapter Prisma berada di `apps/api/src/modules/applications/prisma-repository.ts`, adapter notifikasi di `notification-adapter.ts`, dan router di `applications.routes.ts`. Skema `applications` (unik `(job_id, seeker_id)`), `application_status_history`, dan `application_drafts` (JSONB `content`/`diff`) sudah tersedia pada migrasi `20261227153000_init` dan tercakup tes `packages/database/tests/application-schema.test.ts`.

| Metode & Path | Akses | Keterangan |
|---|---|---|
| `POST /api/v1/jobs/{id}/cover-letter` | seeker (CSRF) | Validasi lowongan `open` + seeker punya CV (opsional `cv_id` milik sendiri) → enqueue `draft_cover_letter` → `202 { task_id }`; tidak pernah mengirim lamaran otomatis. Dikenai rate limit per pengguna (default 10/900 dtk → `429 RATE_LIMITED`). |
| `POST /api/v1/jobs/{id}/application-drafts` | seeker (CSRF) | Autofill sinkron dari profil + `parsed_data` CV (`parse_status=success`, milik pengguna) tanpa AI/fakta tambahan. Klaim `UNVERIFIED_CLAIM` ditahan otomatis pada `content`/`diff` (`held_claim_ids`, `held:true`, `held_claims` pada response) dan tidak masuk nilai `after` final (AC-23). Menolak lowongan tertutup/lamaran duplikat (`409`) dan CV tidak siap (`422 CV_NOT_READY`). |
| `PATCH /api/v1/application-drafts/{id}` | seeker pemilik (CSRF) | `field_actions` (`accept`/`edit`/`reject`), `content`, `release_claim_ids` (maksimal satu klaim per permintaan; klaim yang dilepas tetap berstatus `UNVERIFIED_CLAIM` + label `belum terverifikasi`), `status_action` (`approve`/`discard`). Setiap perubahan isi setelah `approved` mereset `status='pending_review'` dan `approved_at=null` (AC-24). |
| `POST /api/v1/jobs/{id}/applications` | seeker (CSRF) | Validasi `cv_id` milik pengguna & `parse_status=success` tidak terhapus, lowongan `open`, belum pernah melamar (`409 CONFLICT`, AC-13), `confirmed=true`, dan bila `draft_id` diberikan wajib `approved` + tidak ada klaim ditahan (`422 DRAFT_NOT_APPROVED` / `HELD_CLAIMS_PRESENT`) serta job/CV cocok. Menyimpan `applications` status `submitted` + riwayat awal dalam transaksi, mencatat audit `application.submitted`, mengirim notifikasi in-app + email (`application_submitted`), dan meng-enqueue `match` (`trigger='application_created'`). `201` mengembalikan `Application`. Rate limit default 10/900 dtk. |
| `GET /api/v1/me/applications` | seeker | Daftar lamaran milik sendiri (`ApplicationList`) terurut `applied_at DESC`, paginasi `page`/`limit`. |
| `GET /api/v1/me/applications/{id}` | seeker pemilik | `ApplicationDetail`: status, riwayat status terurut waktu, dan `follow_up_suggestions` deterministik sesuai status (`submitted` → "Pantau notifikasi", `interview` → "Siapkan latihan wawancara", `rejected` → "Tingkatkan skill gap", dst.). Non-pemilik → `403`. |
| `GET /api/v1/jobs/{id}/applications` | employer pemilik | Daftar pelamar (`ApplicantList`) berisi `application` (termasuk `cover_letter`), `seeker_summary`, `match_result` (`null` bila "belum dinilai"), `claims` CV, serta `cv_signed_url`/`cv_url_expires_at` (TTL `SIGNED_URL_TTL_SECONDS`); non-pemilik → `403`. |
| `PATCH /api/v1/applications/{id}/status` | employer pemilik lowongan (CSRF) | Transisi sah `submitted → screening → interview → accepted` dan `rejected` dari `submitted`/`screening`/`interview`; transisi lain (termasuk `accepted → rejected`) → `422 INVALID_STATUS_TRANSITION` tanpa mengubah data (AC-14). Transaksi memperbarui status + menambah tepat satu baris riwayat (termasuk `changed_by`, `note`, `changed_at`), mencatat audit `application.status_changed`, dan mengirim notifikasi in-app + email `application_status_changed` (AC-15, FR-LAM-14). |

## Unggah CV & berkas privat (T-CV-01, T-CV-02, TRD-03)

Skema `cvs` dilengkapi pada migrasi `20261229200000_cv_schema`: kolom `embedding_model_version VARCHAR(255)`, kolom `deleted_at`, verifikasi index HNSW `idx_cvs_embedding` (`vector_cosine_ops`), serta index komposit `cvs_seeker_id_deleted_at_idx` (pengganti `cvs_seeker_id_idx`). Modul domain `@bridge/core/cv` (`packages/core/cv`) bebas adapter; penyimpanan privat memakai `packages/storage` dan antrean memakai `TaskQueuePort`.

| Metode & Path | Keterangan |
|---|---|
| `POST /api/v1/cvs` | Seeker terautentikasi (cookie + CSRF) mengunggah multipart field `file` berupa PDF/DOCX maks 5 MB. Validasi ekstensi/MIME (`415 UNSUPPORTED_MEDIA_TYPE`), ukuran (`413 PAYLOAD_TOO_LARGE`), dan magic bytes `%PDF-`/`PK\x03\x04` (`422 VALIDATION_ERROR`). Membuat baris `cvs` (`source='upload'`, `parse_status='pending'`, `file_url=null`), mengunggah ke Cloudinary privat (`bridge/cvs/{cvId}/{randomName}`), menyimpan key opaque di `file_url` (tidak pernah dikirim ke frontend), lalu enqueue `parse_cv` dengan `idempotencyKey` deterministik `parse_cv_{cvId}_{sha256(file)}` dan payload `{ cvId, fileKey, uploadHash }`. Respons `202 { task_id, cv_id }`. Bila storage/antrean gagal → `503 INTERNAL_ERROR` dan baris/berkas dibersihkan. Dikenai rate limit per pengguna `cv_upload_rl:{userId}` (`10` permintaan/`900` detik secara default). |
| `GET /api/v1/cvs/{id}/file` | Signed URL berumur pendek (`{ url, expires_at }`, TTL `SIGNED_URL_TTL_SECONDS`) untuk pemilik CV atau HR pelamar pada lowongan perusahaan terkait; pengguna lain → `403`. |
| `GET /api/v1/tasks/{taskId}` | Status tugas `parse_cv` (`pending/processing/success/failed`) hanya untuk pemilik tugas (atau admin). |

## Klien HTTP backend-ai (T-ORC-04, TRD-16 §3/§7/§11)

`AiClient` HTTP tersedia di `@bridge/shared` (`packages/shared/src/ai-client.ts`) agar dapat dipakai `apps/api` maupun `apps/worker`:

- Mengirim header wajib `Authorization: Bearer <SERVICE_TOKEN>`, `X-Request-ID` (diteruskan dari request/task atau dibuat UUID baru bila kosong/tidak aman), `Content-Type: application/json`, dan `Accept: application/json`.
- Base URL dari `ORCHESTRATOR_URL` (default `http://localhost:8000`); `SERVICE_TOKEN` wajib diisi saat klien dibuat (tanpa token → `AiClientConfigError` permanen). Token tidak pernah ditulis ke pesan galat/log.
- Timeout per tugas (`AI_TASK_TIMEOUTS_MS`: `cv_parse` 60 dtk, `cv_build` 120 dtk, `embeddings` 30 dtk, `job_analysis` 60 dtk, `indicator_scoring` 30 dtk, `cover_letter` 60 dtk, `cv_analysis` 60 dtk, `interview_*`/`career_chat` 20 dtk, `claims_split` 60 dtk, `agent_propose` 20 dtk) memakai `AbortController`, mendukung override `timeoutMs`/`taskTimeoutsMs` dan `AbortSignal` eksternal.
- Mapping galat sesuai TRD-16 §7:
  - `5xx`, `408`, `429`, timeout, `ECONNREFUSED`/network error → `AiUnavailableError` (`AI_UNAVAILABLE`, HTTP 503, klasifikasi `transient`, `retryable=true`) sehingga worker mengulang dengan backoff.
  - `422 AI_OUTPUT_INVALID` atau respons 2xx bukan JSON valid → `AiOutputInvalidError` (`AI_OUTPUT_INVALID`, HTTP 422, `permanent`, tidak di-retry); `422 VALIDATION_ERROR` → `VALIDATION_ERROR` 422 `permanent`.
  - `401`/`403` (service token ditolak) dan 4xx lain → galat `permanent` (`INTERNAL_ERROR` 500) agar tidak di-retry sebagai gangguan transport.
- Respons sukses mengembalikan `{ status, data, requestId, responseRequestId, usage, durationMs, headers }`; metadata header `X-AI-*` diurai ke `usage` untuk log/metrik biaya tanpa mencatat isi payload.

## Modul Risk, Claims & Notifikasi Bukti (T-GJR-03/04, T-CLM-01..05, T-NOT-04)

- **Risiko lowongan (TRD-10):** `GET /api/v1/public/jobs/{id}/risk` (hanya lowongan `open`; `draft`/`closed` → 404; `insufficient_data` dengan `risk_score: null`), `GET /api/v1/admin/risk-assessments?level=&page=&limit=` (antrean admin, assessment terbaru per lowongan), `POST /api/v1/jobs/{id}/risk-clarifications` (employer pemilik), dan `POST /api/v1/admin/jobs/{id}/risk-review` (catatan tinjauan admin di `audit_logs`, tanpa menutup lowongan otomatis). Disclaimer selalu menyatakan indikator, bukan tuduhan.
- **Claim Guard (TRD-11):** `GET /api/v1/cvs/{id}/claims` (pemilik CV atau HR pelamar), `PUT /api/v1/claims/{id}/proof` (URL https tanpa kredensial → `PROOF_LINK`, audit `claim.proof_added`), `POST /api/v1/claims/{id}/evidence-requests` (draft, belum mengirim email), `POST /api/v1/evidence-requests/{id}/approve` (token acak 32 byte, hanya hash SHA-256 disimpan, berlaku 7 hari, status `sent`, enqueue `send_evidence_request`, audit `claim.evidence_requested`, notifikasi in-app), dan `GET/POST /api/v1/evidence/{token}` publik tanpa akun (rate-limited, sekali pakai, 410 `GONE` untuk tautan terpakai/kedaluwarsa; jawaban referensi tidak pernah otomatis menjadi `VERIFIED_CREDENTIAL`).
- **Email (TRD-14):** template `evidence_request` (tautan `${FRONTEND_URL}/evidence/{token}`) dan `account_deletion`; email referensi hanya dikirim worker setelah approval.

## Modul Agent & HITL (T-AGT-01..06, T-ORC-11)

- **Tool calling terkendali (`@bridge/core/agent/tools/registry.ts`):** allowlist tertutup 12 alat (7 `read`, 3 `draft`, 2 `sensitive`) dengan JSON Schema + validasi argumen Zod ketat. Alat `change_application_status`, `decide_application`, `update_match_score` tidak pernah terdaftar (FR-AGT-03, AC-26).
- **Sesi agen:** `POST /api/v1/agent/runs` (rate-limited, body `{purpose, message}`) memanggil `backend-ai POST /internal/v1/agent/propose` (`step_limit: 8`), memvalidasi usulan, menjalankan alat `read`/`draft` langsung, dan menahan aksi `sensitive` pada `PENDING_APPROVAL` (24 jam) + notifikasi in-app `agent.action_pending_approval`.
- **HITL:** `GET /api/v1/agent/actions` (pemilik: aksi sendiri; admin: seluruh jejak baca saja; filter `state`, `run_id`, paginasi), `GET /api/v1/agent/actions/{id}`, `POST /api/v1/agent/actions/{id}/approve` dan `/reject` khusus pemilik tindakan (admin ditolak 403). Approval kedaluwarsa → `410 APPROVAL_EXPIRED`, state ditandai `EXPIRED` (pemeriksaan lazy saat baca/approve/reject). Approve melakukan transisi atomik `PENDING_APPROVAL → APPROVED` lalu enqueue `agent_action` dengan `taskId` deterministik `agent_action_{actionId}`; argumen tidak dapat diubah.
- **Audit & worker:** `agent.action_proposed`, `agent.action_approved`, `agent.action_rejected`, `agent.action_executed`. Worker `agent_action` mengeksekusi `send_application`/`send_evidence_request` secara idempoten dengan kunci atomik `APPROVED → EXECUTING`.

## Gelombang 5 — Akun, Profil, Asisten AI, Analitik & Administrasi (T-AUT-08, T-PRF-06, T-AST-01..05, T-ANA-04/05, T-ADM-01..03, T-ORC-09)

- **Hapus akun & ekspor data (`T-AUT-08`, TRD-01 §5.5):** `DELETE /api/v1/me` (body wajib `{ password }` sebagai konfirmasi) memverifikasi kata sandi, mengirim notifikasi `account_deletion` (email + in-app), meng-anonimkan `users`/profil/perusahaan, menghapus data pribadi terkait (pendidikan, pengalaman, sertifikasi, skill, draft lamaran, klaim CV/evidence, notifikasi, `cover_letter`), menghapus file CV dari storage dengan retry (3 percobaan) (`FileStorage.delete`), menutup lowongan `open` milik employer dan memberi tahu pelamar aktif via in-app, mencabut refresh token, mengisi `deleted_at`, dan meng-NULL-kan `audit_logs.user_id` lalu mencatat audit `auth.account_delete` (user_id null). Respons `202 DeletionResponse`. `GET /api/v1/me/data-export` mengembalikan JSON profil, pendidikan/pengalaman/sertifikasi/skill, CV (`parsed_data`), lamaran + riwayat (termasuk lamaran masuk untuk employer + `applicant_name`), consent, serta profil/lowongan milik perusahaan tanpa hash sandi/token; audit `auth.data_export`.
- **Kelengkapan profil (`T-PRF-06`, FR-PRF-06):** `GET /api/v1/me/profile/completeness` (seeker) menghitung 4 bagian wajib (`personal_data`, `education`, `experience`, `skills`) → `{ percentage, missing_sections }`; bersifat informasi, tidak memblokir. `POST /api/v1/me/profile/summary` (seeker, CSRF) memanggil AI melalui `backend-ai /assistant/chat` dengan konteks profil+CV tersanitasi dan mengembalikan `202 { task_id, summary, model_version, disclaimer }` (opsional fase 5; tidak memakai kuota asisten).
- **Asisten karier (`T-AST-01..05`, `T-ORC-09`, TRD-07):**
  - `POST /api/v1/assistant/skill-gap` (`{ job_id }`) deterministik dari `seeker_skills` vs `job_skills` (`computeSkillGap`), saran belajar dari `skills.learning_resources` + fallback, tanpa LLM dan **tanpa kuota**.
  - `POST /api/v1/assistant/cv-analysis` (`{ cv_id }`) memvalidasi kepemilikan & `parse_status='success'`, memakai kuota, enqueue `analyze_cv` → `202 { task_id }`; hasil worker menyertakan `model_version`, `disclaimer`, dan `score` opsional bila dikembalikan AI, tidak disimpan permanen.
  - `POST /api/v1/assistant/interview/questions`, `/assistant/interview/feedback`, dan `/assistant/chat` (body `{ message, context? }`, `context` disanitasi ke `profile_context.user_context`) memanggil `backend-ai` sinkron (timeout 20 dtk), menyaring atribut dilindungi dengan `sanitizeCandidateForAi`, selalu menyertakan `disclaimer`, dan tidak menyimpan riwayat percakapan/jawaban (stateless). Chat mengembalikan `quota { limit, remaining, reset_at }`.
  - **Kuota harian:** 20 permintaan AI/pengguna/hari UTC+7 pada kunci Redis `ai_quota:{userId}:{YYYY-MM-DD}` (`EXPIREAT` tengah malam UTC+7); habis → `429 RATE_LIMITED` dengan `details[0].reset_at` + `Retry-After`. Di `NODE_ENV=test` default in-memory quota.
  - **Observabilitas AI (`T-ORC-09`):** header `X-AI-*` dari `AiClient` dicatat ke log terstruktur `ai_usage_recorded` (token, biaya, `model_version`, durasi, tanpa isi CV/pesan), metrik `bridge_ai_*`, dan `AlertManager.recordLlmCost` untuk panggilan API sinkron (asisten, ringkasan profil, & agen).
- **Analitik (`T-ANA-04/05`, TRD-08 §5):**
  - `GET /api/v1/analytics/recruitment` (employer, cakupan `company_id` sesi; `from`/`to`/`job_id` opsional) mengembalikan `jobs_by_status` (job dibuat dalam rentang `from`/`to`), `applications_per_job`, `applications_by_status` (lamaran dengan `applied_at` dalam rentang), `average_applicant_score` (`null` bila belum ada), dan `avg_days_per_stage` (hari desimal 1 tempat dari transisi `application_status_history` yang `changed_at` tujuannya dalam rentang `from`/`to`).
  - `GET /api/v1/analytics/market-skills` (employer, admin) mengagregasi `job_skills` lowongan `open` dengan ambang minimum 5 lowongan unik (`{ skills, min_group_threshold: 5 }`), tanpa PII.
- **Administrasi (`T-ADM-01..03`, TRD-09):** kolom `users.disabled_at` (migrasi `20261230030000_admin_disabled_at`); login/refresh/middleware menolak akun nonaktif dengan `403 ACCOUNT_DISABLED`; `POST /api/v1/admin/users/{id}/disable` (`{ reason }`, tidak boleh diri sendiri → `400`, akun sudah nonaktif → `409`, mencabut refresh token, audit `admin.user_disabled`, notifikasi in-app), `POST /api/v1/admin/users/{id}/enable`, `POST /api/v1/admin/jobs/{id}/close` (`{ reason }`, status `closed`, audit `admin.job_closed`, notifikasi in-app perusahaan + pelamar aktif tanpa mengubah status lamaran, plus email `admin_job_closed` ke perusahaan), dan `GET /api/v1/admin/jobs/reported` (antrean lowongan `open` berisiko tinggi terbaru yang belum ditinjau, paginasi; assessment dengan audit `risk.assessment_reviewed` disembunyikan dari antrean).

## Environment

| Variabel | Default | Keterangan |
|---|---|---|
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `PORT` | `3000` | Port HTTP API |
| `CORS_ORIGINS` | `http://localhost:5173` | Daftar origin dipisah koma |
| `FRONTEND_URL` | `http://localhost:5173` | Base URL frontend untuk tautan email (mis. `/reset-password?token=...`) |
| `LOG_LEVEL` | `info` | Level pino (`fatal`..`silent`) |
| `APP_NAME` | `bridge-api` | Nilai field `service` pada log |
| `DATABASE_URL` | (wajib) | URL PostgreSQL |
| `JWT_SECRET` | (wajib, ≥32 karakter) | Rahasia penandatanganan JWT |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | Umur access token |
| `REFRESH_TOKEN_TTL_SECONDS` | `604800` | Umur refresh token |
| `PASSWORD_RESET_TOKEN_TTL_SECONDS` | `1800` | Umur token reset kata sandi (maks 86400) |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | `5` | Batas permintaan per endpoint auth publik per IP (`register`, `password_forgot`, `password_reset`) |
| `AUTH_RATE_LIMIT_WINDOW_SECONDS` | `900` | Jendela fixed-window rate limit endpoint auth publik (detik) |
| `PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS` | `60` | Batas permintaan per IP untuk `GET /public/jobs` dan `/public/jobs/{id}` |
| `PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS` | `60` | Jendela fixed-window rate limit lowongan publik (detik) |
| `JOB_ANALYZE_RATE_LIMIT_MAX_REQUESTS` | `10` | Batas permintaan analisis lowongan `POST /jobs/{id}/analyze` per pengguna |
| `JOB_ANALYZE_RATE_LIMIT_WINDOW_SECONDS` | `900` | Jendela fixed-window rate limit analisis lowongan (detik) |
| `CV_UPLOAD_RATE_LIMIT_MAX_REQUESTS` | `10` | Batas unggah CV `POST /cvs` per pengguna |
| `CV_UPLOAD_RATE_LIMIT_WINDOW_SECONDS` | `900` | Jendela fixed-window rate limit unggah CV (detik) |
| `BREVO_API_KEY` / `EMAIL_FROM_ADDRESS` / `EMAIL_FROM_NAME` | (opsional) / - / `Bridge` | Kredensial & identitas pengirim Brevo (`packages/notifications`) |
| `BREVO_API_URL` / `EMAIL_SEND_TIMEOUT_MS` | `https://api.brevo.com/v3/smtp/email` / `10000` | Endpoint & timeout HTTP API Brevo |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASSWORD` | (opsional) | Alternatif SMTP Brevo; bila `SMTP_HOST` diisi menggantikan HTTP API |
| `EMAIL_DEDUPE_WINDOW_SECONDS` | `60` | Jendela dedupe email per `idempotencyKey` (detik) |
| `EMAIL_OUTBOX_RETRY_ATTEMPTS` | `4` | Total percobaan job email `bridge-email` (1 awal + 3 ulang) |
| `EMAIL_OUTBOX_RETRY_BACKOFF_MS` | `500` | Jeda awal backoff eksponensial job email (ms) |
| `REDIS_URL` | `redis://localhost:6379` | Koneksi Redis/BullMQ |
| `WORKER_CONCURRENCY` | `5` | Konkurensi worker umum |
| `MATCH_WORKER_CONCURRENCY` | `2` | Konkurensi pool `match` (semaphore handler worker) |
| `PRESELECT_N` | `50` | Jumlah kandidat non-pelamar terdekat pra-seleksi pgvector (FR-MAT-05) |
| `SIMILARITY_THRESHOLD` | `0.35` | Ambang minimum cosine similarity pra-seleksi CV–lowongan (0..1) |
| `MANDATORY_SCORE_THRESHOLD` | `50` | Ambang skor indikator wajib untuk status wajib (FR-MAT-11) |
| `CLOUDINARY_*` | (opsional) | Konfigurasi Cloudinary (`packages/storage`) |
| `SIGNED_URL_TTL_SECONDS` | `300` | TTL signed URL (maks 3600) |
| `ORCHESTRATOR_URL` | `http://localhost:8000` | Base URL internal `backend-ai` untuk `AiClient` (`/internal/v1/*`) |
| `SERVICE_TOKEN` | (wajib saat memanggil AI) | Shared secret `Authorization: Bearer` ke `backend-ai` (NFR-SEC-07; jangan di-commit) |
| `ALERT_WEBHOOK_URL` | (opsional) | URL webhook kanal tim untuk alert |
| `ALERT_COOLDOWN_SECONDS` | `300` | Cooldown alert per jenis (detik) |
| `ALERT_ERROR_RATE_THRESHOLD` | `0.05` | Ambang laju galat 5xx (0..1) |
| `ALERT_ERROR_RATE_MIN_REQUESTS` | `20` | Minimal request dalam jendela sebelum dievaluasi |
| `ALERT_ERROR_RATE_WINDOW_SECONDS` | `60` | Panjang jendela pengamatan laju galat (detik) |
| `ALERT_DLQ_THRESHOLD` | `1` | Ambang kedalaman DLQ (dipakai worker) |
| `ALERT_LLM_COST_THRESHOLD_USD` | `5` | Ambang biaya LLM per jendela (USD) |
| `ALERT_LLM_COST_WINDOW_SECONDS` | `3600` | Jendela akumulasi biaya LLM (detik) |
| `QUEUE_METRICS_INTERVAL_MS` | `5000` | Interval polling kedalaman antrean (worker) |

Lihat [`.env.example`](.env.example).
