# Audit endpoint Bridge: implementasi, frontend, dan kontrak

## Ruang lingkup dan cara membaca

Audit ini membandingkan deklarasi route di source saat branch diperiksa, pemanggilan endpoint dari source frontend/worker, serta SRS v2.0 dan TRD. Ini **bukan** bukti bahwa semua endpoint bisnis lulus runtime: sebagian besar memerlukan cookie/role, data, file, dan perubahan state.

Status:

- **Ada di kode**: route dideklarasikan pada service yang disebut.
- **Cocok kontrak**: method/path dan penggunaan yang terlihat sejalan dengan kontrak final OpenAPI/TRD.
- **Mismatch**: source frontend mengirim path atau body yang berbeda dari implementasi/kontrak.
- **Mock/fallback**: frontend mengembalikan atau mengubah store lokal saat integrasi gagal/tidak dipanggil; tampilan bukan bukti backend sukses.
- **Belum dipanggil dari UI**: pencarian pemanggilan API di `apps/web/src` tidak menemukan pemanggilan langsung. Ini status source, bukan bukti bahwa browser tidak pernah memanggilnya.
- **Belum dites runtime**: tidak ada request bisnis terkontrol yang dijalankan dalam audit ini.

`backend.openapi.yaml` adalah kontrak publik final yang menurut TRD-00 harus menjadi rujukan implementasi. Lampiran A SRS sendiri menyebut daftarnya usulan awal, bukan kontrak final. Detail use case ada di TRD modul.

## Ringkasan hasil

1. Route publik API yang ditemukan mencakup seluruh kelompok pada `backend.openapi.yaml`: auth/akun, profil, CV, jobs, matching, aplikasi, assistant, analytics/audit, risk, claims/evidence, agent, notifikasi, dan status task. Route ada secara statis; perilaku bisnis tiap route belum semuanya diuji runtime.
2. Route AI internal yang dipakai worker/API cocok dengan daftar endpoint TRD-13 dan kontrak `orchestrator.openapi.yaml`. Request langsung ke endpoint itu wajib membawa bearer `SERVICE_TOKEN` dan `X-Request-ID` sesuai TRD-00/TRD-13. Belum ada tes runtime per endpoint di audit ini.
3. **Frontend memanggil `POST /admin/audit-logs` untuk eskalasi dan membatalkan sesi agen, tetapi route tersebut tidak ada dan dilarang oleh TRD-08 yang mensyaratkan audit append-only tanpa endpoint tulis.** Ini perlu dipangkas/diganti di frontend; jangan menambah endpoint write audit ke API.
4. **Frontend mengirim field keputusan verifikasi yang salah.** Ia mengirim `{ verification_status, note }`; TRD-02, OpenAPI, dan API mengharapkan `{ decision, reason? }`. Tanggung jawab pembetulan ada di frontend.
5. Sejumlah fungsi frontend menangkap error atau membuang response API lalu menggunakan mock store. Ini menyamarkan 404/401/403/422/5xx sebagai aksi yang terlihat berhasil. Saat mode real, fungsi tersebut perlu mengonsumsi response backend atau menampilkan error; fallback mock tidak boleh dianggap keberhasilan integrasi.
6. Admin UI memiliki data/tombol yang tidak punya kontrak yang dibutuhkan: daftar akun admin hanya dari mock, aktivasi skill `active` hanya disimpan lokal, dan sebagian tabel admin menggunakan mock walau request read dilakukan. TRD-09/02 tidak mendefinisikan semua operasi/query yang diperlukan UI tersebut. Perlu pangkas UI yang tidak disepakati atau ajukan kontrak baru lewat proses contract-first sebelum meminta API menambah route.
7. `packages/ai/routes/web.php` masih menyediakan `GET /` halaman Laravel welcome tanpa token. Itu bukan endpoint bisnis dan tidak ada di OpenAPI, tetapi berlawanan dengan pernyataan packages/ai bahwa layanan tidak menyediakan endpoint publik. Pemilik backend-ai perlu menghapusnya atau menjelaskan pengecualian sebelum production.

## Inventaris endpoint backend-api

Semua path tabel ini relatif ke prefiks publik `/api/v1`, kecuali `/health` dan `/metrics`. `Ada di kode` hanya berarti route terdaftar; status akses, validasi body, dan hasil bisnis tetap perlu diuji dengan test case yang sesuai.

| Modul | Route lengkap | Frontend / kesesuaian kontrak | Status runtime |
|---|---|---|---|
| Operasional API | `GET /health`; `GET /metrics` | Tidak perlu dipanggil UI; health dipakai Compose. TRD-00 §9 mengharuskan health. | Belum dites HTTP dalam audit |
| Auth | `POST /auth/register`; `POST /auth/login`; `POST /auth/password/forgot`; `POST /auth/password/reset`; `POST /auth/refresh`; `POST /auth/logout`; `GET /auth/me` | Register/login/forgot/reset/logout/refresh digunakan oleh web (refresh dari `client.ts`). Tidak ditemukan pemanggilan langsung `GET /auth/me` dalam pencarian source. Path sesuai TRD-01/SRS. | Belum dites runtime |
| Akun | `DELETE /me`; `GET /me/data-export` | Dipanggil `seeker-api.ts`; path sesuai SRS A.1/TRD-01. Perlu uji cookie, CSRF, dan payload penghapusan/ekspor. | Belum dites runtime |
| Profil seeker | `GET /me/profile`; `PUT /me/profile`; `GET /me/profile/completeness`; `POST /me/profile/summary`; `GET/POST /me/educations`; `PUT/DELETE /me/educations/{id}`; `GET/POST /me/experiences`; `PUT/DELETE /me/experiences/{id}`; `GET/POST /me/certifications`; `PUT/DELETE /me/certifications/{id}`; `PUT /me/skills`; `PATCH /me/visibility`; `GET /skills` | `PUT /me/profile` dan `PATCH /me/visibility` ditemukan di client. Route lain tidak ditemukan sebagai pemanggilan API langsung pada pencarian source; layar terkait mungkin masih memakai mock atau belum terhubung. Path sesuai TRD-02/SRS/OpenAPI. `POST /me/profile/summary` bersifat opsional fase 5 menurut TRD-02. | Belum dites runtime |
| Profil perusahaan/admin profil | `GET/PUT /company`; `POST /company/verification`; `GET /admin/verifications`; `PATCH /admin/verifications/{companyId}`; `GET /seekers/{id}`; `POST /admin/skills`; `PATCH/DELETE /admin/skills/{id}` | `GET/PUT /company`, `POST /company/verification`, `GET/PATCH /admin/verifications`, `POST /admin/skills`, dan `PATCH /admin/skills/{id}` dipanggil web. Verifikasi keputusan mismatch payload (detail di bagian temuan). Data daftar verifikasi dan skill yang dibaca UI belum sepenuhnya memakai response API. `active` tidak ada pada `SkillInputSchema`/TRD-02 Skill. | Belum dites runtime |
| CV | `POST /cvs`; `GET /cvs`; `POST /cvs/builder`; `GET /cvs/{id}`; `DELETE /cvs/{id}`; `GET/PUT /cvs/{id}/review`; `POST /cvs/{id}/approve`; `POST /cvs/{id}/export-pdf`; `GET /cvs/{id}/file` | Web memanggil `POST /cvs`, `POST /cvs/{id}/approve`, dan `DELETE /cvs/{id}`. Route list/detail/review/builder/export/file tidak ditemukan sebagai pemanggilan API langsung pada pencarian source. `POST /cvs` harus diuji sebagai 202 lalu `GET /tasks/{id}`; status parse/worker/AI adalah bagian alur. Path sesuai SRS A.3/TRD-03/OpenAPI. | Belum dites runtime |
| Lowongan | `POST/GET /jobs`; `GET /jobs/criteria-template`; `GET/PUT /jobs/{id}`; `PUT /jobs/{id}/skills`; `PUT /jobs/{id}/criteria`; `POST /jobs/{id}/analyze`; `POST /jobs/{id}/publish`; `POST /jobs/{id}/close`; `GET /public/jobs`; `GET /public/jobs/{id}` | Web memanggil `POST /jobs`, `PUT /jobs/{id}/criteria`, `POST /jobs/{id}/publish`. Route lain tidak ditemukan sebagai request API langsung pada pencarian source. Penggunaan path yang ditemukan cocok dengan TRD-04/OpenAPI. `publish` harus diuji bersama worker untuk embedding/risk. | Belum dites runtime |
| Matching/risk lowongan | `GET /me/recommendations`; `POST /me/recommendations/refresh`; `GET /jobs/{id}/candidates`; `GET /jobs/{id}/candidates/{seekerId}`; `GET /jobs/{id}/compare`; `POST /jobs/{id}/rematch`; `GET /public/jobs/{id}/risk`; `GET /admin/risk-assessments`; `POST /jobs/{id}/risk-clarifications`; `POST /admin/jobs/{id}/risk-review` | Web memanggil recommendations, public risk, candidates, rematch, admin risk assessments, risk-review. Path sesuai TRD-05/TRD-10/OpenAPI. `GET /jobs/{id}/candidates` dipanggil tetapi response dibuang dan UI mengembalikan daftar mock. Risk-review menerima body opsional di schema API; pemanggilan tanpa body tidak otomatis mismatch. | Belum dites runtime |
| Lamaran | `POST /jobs/{id}/cover-letter`; `POST /jobs/{id}/application-drafts`; `PATCH /application-drafts/{id}`; `POST /jobs/{id}/applications`; `GET /me/applications`; `GET /me/applications/{id}`; `GET /jobs/{id}/applications`; `PATCH /applications/{id}/status` | Web memanggil submit lamaran, daftar lamaran seeker, dan update status employer. Submit/update memakai response lokal/mock untuk sebagian tampilan; cek Network untuk memastikan status backend. Cover letter/draft/detail/list employer tidak ditemukan sebagai pemanggilan API langsung pada pencarian source. Path sesuai SRS A.6/TRD-06/OpenAPI. | Belum dites runtime |
| Assistant | `POST /assistant/cv-analysis`; `POST /assistant/skill-gap`; `POST /assistant/interview/questions`; `POST /assistant/interview/feedback`; `POST /assistant/chat` | Semua path ditemukan dalam `assistant-api.ts`; skill-gap menangkap semua error dan menghitung hasil lokal, jadi kegagalan API tersembunyi. Path sesuai TRD-07; skill-gap memang deterministik di backend-api, bukan endpoint AI. Analisis CV async perlu polling `GET /tasks/{id}`. | Belum dites runtime |
| Analytics/audit | `GET /analytics/recruitment`; `GET /analytics/market-skills`; `GET /admin/audit-logs` | Web memanggil ketiganya. Response audit admin dan analytics sebagian dibuang lalu UI memakai mock. TRD-08 menetapkan hanya GET untuk `/admin/audit-logs`; append-only, tanpa POST/PATCH/DELETE. | Belum dites runtime |
| Admin account/moderasi | `POST /admin/users/{id}/disable`; `POST /admin/users/{id}/enable`; `POST /admin/jobs/{id}/close`; `GET /admin/jobs/reported` | Disable/enable/close dipanggil UI; fungsi admin tertentu menelan error dan mengubah mock. `GET /admin/jobs/reported` tidak ditemukan sebagai request langsung; UI risk memakai `/admin/risk-assessments`. TRD-09 menetapkan tiga action dan antrean reported jobs; tidak menetapkan `GET /admin/users` untuk populasi daftar akun. | Belum dites runtime |
| Claims/evidence | `GET /cvs/{id}/claims`; `PUT /claims/{id}/proof`; `POST /claims/{id}/evidence-requests`; `POST /evidence-requests/{id}/approve`; `GET/POST /evidence/{token}` | Web memanggil proof, create/approve evidence request, dan GET/POST public evidence. `fetchPublicEvidence` mengubah semua error menjadi `null`, sehingga 401/429/500 dapat terlihat seperti token tidak ditemukan. Path sesuai SRS A.8/TRD-11/OpenAPI. | Belum dites runtime |
| Agent/HITL | `POST /agent/runs`; `GET /agent/actions`; `GET /agent/actions/{id}`; `POST /agent/actions/{id}/approve`; `POST /agent/actions/{id}/reject` | Path kontrak sesuai TRD-12/SRS A.8/OpenAPI. Tidak ditemukan pemanggilan langsung dari frontend pada source API client yang diaudit; UI agen/HITL yang ada perlu diperiksa terhadap pemanggilan route ini. Frontend memiliki aksi escalate/cancel yang bukan bagian route/kontrak ini. | Belum dites runtime |
| Notifikasi | `GET /me/notifications`; `POST /me/notifications/read-all`; `PATCH /me/notifications/{id}/read` | Route sesuai TRD-14/OpenAPI. Tidak ditemukan `apiClient` call dari web dalam pencarian source; komponen notifikasi mungkin masih membaca mock store. | Belum dites runtime |
| Task status | `GET /tasks/{id}` | Dipanggil `use-task-status.ts`; mengikuti pola polling terminal `success/failed`, sesuai TRD-00/TRD-16. | Belum dites runtime |

## Inventaris frontend dan hasil pencocokan request

| Pemanggilan frontend | Hasil statis | Pemilik tindak lanjut |
|---|---|---|
| `POST /auth/register`, `POST /auth/login`, `POST /auth/password/forgot`, `POST /auth/password/reset`, `POST /auth/refresh`, `POST /auth/logout` | Route ada; path sesuai TRD-01/OpenAPI. | Validasi runtime per role/cookie/CSRF |
| `PUT /me/profile`, `PATCH /me/visibility`, `DELETE /me`, `GET /me/data-export` | Route ada; path sesuai TRD-02/TRD-01. | Validasi payload dan ownership runtime |
| CV `POST /cvs`, `/cvs/{id}/approve`, `DELETE /cvs/{id}`, `GET /tasks/{id}` | Route ada; alur async perlu diuji sampai task terminal, bukan hanya 202. | Integrasi API + worker + AI |
| Employer `POST /jobs`, `PUT /jobs/{id}/criteria`, `POST /jobs/{id}/publish`, `GET/PUT /company`, `POST /company/verification`, candidates, application status, rematch, analytics | Path utama ada; sebagian response yang diminta tidak digunakan UI dan store lokal tetap jadi sumber tampilan. `POST /company/verification` menerima data form dari web, tetapi route API tidak membaca body dan spesifikasi TRD-02 mengajukan verifikasi dari profil perusahaan yang tersimpan. | Frontend: pakai hasil API dan jangan menjanjikan field form yang tidak dikirim/disimpan; review alur domain/NIB/note terhadap keputusan bisnis bila memang wajib |
| `PATCH /admin/verifications/{id}` dengan `{verification_status, note}` | Route ada, tetapi body tidak sesuai. API/OpenAPI/TRD-02 mengharuskan `{decision: "verified"|"rejected", reason?}`. Zod membutuhkan `decision`. | **Frontend** mengubah mapping field. API dipertahankan sesuai kontrak |
| `POST /admin/audit-logs` (eskalasi/batalkan sesi agen) | **Route tidak ada**. TRD-08 §3 secara eksplisit melarang endpoint tulis audit. TRD-12 menetapkan approve/reject aksi HITL, bukan mutate audit log. | **Frontend** pangkas aksi yang tidak disepakati atau gunakan flow HITL yang benar. Jangan menambah POST audit-log di API |
| `GET /admin/audit-logs`, `/admin/verifications`, `/admin/risk-assessments` | Route ada, tapi beberapa fungsi fetch hanya melakukan request lalu membuang response dan mengembalikan mock store. | **Frontend** gunakan response backend; error real harus terlihat |
| Admin list akun / skill | `fetchModeratedAccountsApi` dan `fetchCatalogSkillsApi` hanya mengembalikan mock store. Tidak ditemukan route GET daftar akun admin; `GET /skills` adalah pencarian katalog umum dan tersedia di API tetapi tidak dipanggil fungsi ini. | Kontrak belum menetapkan sumber data daftar akun pada TRD-09; jika list memang tidak dibutuhkan requirement, pangkas UI. Jika dibutuhkan, **backend-api** usulkan endpoint + OpenAPI melalui contract-first; frontend review. Daftar skills sebaiknya memakai `GET /skills` sesuai TRD-02 |
| Admin create/update skill | Route `POST /admin/skills` dan `PATCH /admin/skills/{id}` ada. Body nama/kategori selaras. Argumen `active` tidak dikirim dan schema API/TRD-02 tidak memiliki `active`. | **Frontend** hilangkan toggle aktif dari integrasi / UI atau ajukan perubahan model + kontrak ke backend-api bila requirement disepakati |
| Skill-gap `/assistant/skill-gap` | Path/body `{job_id}` sesuai TRD-07, namun error API ditelan dan hasil lokal dipakai. | **Frontend** hilangkan catch-all fallback saat mode real; backend-api tetap pemilik endpoint deterministik |
| Public evidence GET | Route ada; frontend mengubah seluruh error ke `null`. | **Frontend** bedakan 404 token invalid/expired dengan network, 429, dan 5xx agar pesan tidak menyesatkan |
| Risk review POST | Route ada, path sesuai TRD-10; body note opsional di schema. | Tidak ada mismatch method/path/body yang ditemukan; verifikasi role/data runtime |

## Endpoint backend-AI internal

Path lengkap di bawah memakai prefiks `/internal/v1`. Semua route pada grup ini memakai `VerifyServiceToken`; kecuali health check framework `/health` yang dipakai Compose. Kontrak OpenAPI/TRD-13 mendefinisikan request/response skema, bukan hanya keberadaan path.

| Method/path | Pemanggil yang ditemukan | Kesesuaian SRS/TRD/OpenAPI | Runtime |
|---|---|---|---|
| `GET /internal/v1/health` | Operasional internal; route tetap mensyaratkan token karena berada di grup middleware | Route tambahan health sesuai kebutuhan operasional TRD-00/13. | Belum dites |
| `POST /internal/v1/cv/parse` | Worker `parse_cv` | Sesuai TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/cv/build` | Worker `build_cv` | Sesuai TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/jobs/analyze` | Worker `analyze_job` | Sesuai TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/applications/cover-letter` | Worker `draft_cover_letter` | Sesuai TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/assistant/cv-analysis` | Worker `analyze_cv` | Sesuai TRD-07/TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/assistant/interview/questions` | API assistant route | Sesuai TRD-07/TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/assistant/interview/feedback` | API assistant route | Sesuai TRD-07/TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/assistant/chat` | API assistant route | Sesuai TRD-07/TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/agent/propose` | API agent adapter | Sesuai TRD-12/TRD-13/TRD-16; AI hanya mengusulkan tool, API memvalidasi/memutuskan | Belum dites |
| `POST /internal/v1/match/evaluate-indicators` | Worker matching | Sesuai TRD-05/TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/claims/split` | Worker `classify_claims` | Sesuai TRD-11/TRD-13/TRD-16 | Belum dites |
| `POST /internal/v1/embeddings` | Worker embed CV/job | Sesuai TRD-13/TRD-16; AI mengembalikan vektor, penyimpanan di API | Belum dites |
| `GET /` | Tidak ditemukan pemanggil service | Laravel welcome route default, tidak ada di kontrak internal. Bertentangan dengan pernyataan `packages/ai/AGENTS.md` bahwa tidak ada endpoint publik. | Belum dites; route publik source ada |
| `GET /health` | Health check Nginx/Compose | Health operasional TRD-00. Di luar grup token internal; tidak menjalankan LLM. | Probe HTTP dari shell agent timeout; status Docker terakhir yang dikirim pengguna menunjukkan Nginx AI healthy |

Tidak ada endpoint `/internal/v1/agent/execute` pada route AI saat ini dan tidak ada kebutuhan untuk menambahkannya hanya karena disebut sebagai kemungkinan di TRD-00 §5.1. TRD-12/TRD-13 yang lebih spesifik menetapkan proposal AI di `/agent/propose`, sedangkan eksekusi aksi milik `backend-api`/worker.

## Worker, web, dan layanan data

| Service | Endpoint/protokol | Status |
|---|---|---|
| Worker | `GET /health`, `GET /health/ready`, `GET /metrics` di port container 3001; host dev `127.0.0.1:3001` | Health/ready/metrics terdaftar; health check Compose memakai `/health/ready`. Tidak ada endpoint bisnis HTTP worker. Belum dites HTTP dalam audit ini. |
| Web dev (Vite) | SPA melalui port host `127.0.0.1:5173` | Bukan service API. Environment Compose memberi `VITE_API_BASE_URL=http://localhost:3000/api/v1` dan `VITE_USE_MOCK=false`. |
| Web production (Nginx) | `GET /health`, route SPA lainnya mengembalikan `index.html` | `GET /health` terdaftar di `infra/nginx/web.conf`; bukan endpoint API bisnis. |
| PostgreSQL/pgvector | PostgreSQL, internal Compose port 5432; host dev `127.0.0.1:5433` | Protokol database, tidak ada HTTP endpoint. |
| Redis | Redis, internal Compose port 6379; host dev `127.0.0.1:6379` | Protokol Redis, tidak ada HTTP endpoint. |
| Cloudinary, Brevo, provider LLM/embedding | Outbound HTTP eksternal dari API/worker/AI sesuai fungsi | Bukan route Bridge. Perlu diuji per integrasi; jangan mengirim key atau payload sensitif ke koleksi publik. |

## Hasil runtime yang dapat dipastikan

- Pengguna terakhir mengirim output `pnpm dev:status` yang menunjukkan container PostgreSQL, Redis, API, worker, web, dan Nginx AI `healthy`; PHP-FPM berjalan tanpa healthcheck sendiri. Itu adalah snapshot Docker, bukan tes seluruh endpoint.
- Dalam audit ini, percobaan HTTP lokal dari shell agent ke `/health`, `/health/ready`, dan `/metrics` timeout. Akses shell agent tidak dapat dipakai untuk menyatakan service lokal gagal atau sehat. Karena itu hasil HTTP endpoint tersebut dicatat belum terverifikasi di sesi ini.
- Tidak ada endpoint bisnis yang dipanggil, tidak ada data dibuat/diubah/dihapus, dan tidak ada API key yang digunakan.

## Strategi tes runtime yang disarankan

1. Di browser DevTools → Network, aktifkan **Preserve log**, lakukan satu aksi per test case, dan catat method, URL, status, request body, response body, `X-Request-ID`, serta apakah response UI benar-benar memakai body itu. Jangan bagikan cookie, bearer token, atau API key.
2. Untuk request gagal, cari `request_id` yang sama pada log API, worker, atau AI. Jangan mengandalkan toast saja: `apiFetch` menyimpan `requestId`, sementara wrapper fallback tertentu menelan error setelahnya.
3. Gunakan Bruno untuk request terpilih dengan environment lokal dan cookie/session yang dibuat melalui alur login. Jangan menaruh secret ke collection yang akan di-commit. Utamakan GET dan skenario data disposable untuk POST/PATCH/DELETE.
4. Untuk async: cek pemicu API → `202 task_id` → `GET /tasks/{id}` sampai `success/failed` → log worker → request AI internal. Jangan mengetes endpoint AI secara langsung dari browser.
5. Checklist urutan aman: health/status; auth; baca/update profil; baca/tulis company verification; CV upload hingga task selesai; job create/criteria/publish; matching; assistant; claims/evidence dengan data disposable; admin/HITL. Tandai setiap case dengan role, request, status HTTP, `request_id`, dan hasil UI.

## Status tindak lanjut untuk working tree saat ini

Bagian di atas merekam kondisi yang ditemukan saat audit awal. Perubahan lokal berikut menangani sebagian temuan; statusnya tetap statis dan belum menggantikan tes runtime.

| Area | Tindak lanjut di working tree | Status saat ini |
|---|---|---|
| Verifikasi perusahaan admin | Frontend membaca daftar dari API dan mengirim `{decision, reason}`; field pemeriksaan/domain/email yang tidak disediakan kontrak tidak dipakai sebagai data nyata. | Diperbaiki secara statis; belum dites HTTP dengan sesi admin. |
| Audit log dan aksi agen | UI memakai GET audit, menghapus aksi tulis audit yang tidak ada di kontrak, dan memangkas moderasi akun dari console bila tidak tersedia. | Diperbaiki secara statis; audit tetap append-only sesuai TRD-08. |
| Katalog skill | UI membaca katalog dari `GET /skills`; kontrol `active` yang tidak ada pada schema dihapus. | Diperbaiki secara statis; belum dites HTTP. |
| Moderasi risiko | UI membaca daftar reported jobs dan data risk; aksi review/close memanggil route API terkait. | Path dipetakan ke kontrak, tetapi company name dan review status tidak disediakan response daftar; UI tidak boleh menganggap kedua nilai itu sebagai data terverifikasi. Belum dites HTTP. |
| Kandidat employer | `GET /jobs` dan `GET /jobs/{id}/candidates` dipakai untuk memilih lowongan dan menampilkan ranking response API. | Skor, cakupan, status syarat wajib, ringkasan, dan waktu evaluasi dapat ditampilkan. `application_id`, status lamaran, CV, detail kriteria, riwayat, dan catatan HR tidak ada pada `CandidateRankItem`; aksi HR dan konten mock disembunyikan pada mode integrasi. Belum dites HTTP. |
| Profil perusahaan dan lowongan | Alur simpan/publish tidak lagi menyatakan sukses lewat store lokal setelah API gagal; payload kriteria memakai `description` sesuai kontrak. | Diperbaiki secara statis; alur multi-request create → criteria → publish belum dites end-to-end. |
| Lamaran dan CV | Mutasi store lokal hanya dijalankan pada mock mode; error evidence hanya diperlakukan sebagai tidak ditemukan untuk HTTP 404. | Diperbaiki secara statis. Daftar lamaran seeker masih memiliki field yang kontrak tidak kirim (mis. nama perusahaan, skor, dan riwayat status) sehingga tidak boleh dipakai sebagai bukti data nyata tanpa pemangkasan UI/pemetaan null yang sesuai. |
| Analytics | Recruitment dan market skills memakai response API di real mode; field yang tidak disediakan kontrak dipisahkan sebagai tidak tersedia. | Diperbaiki secara statis; belum dites dengan data database. |
| Seed demo | `seed:demo` menyiapkan 30 seeker, 8 employer, 2 admin, 8 lowongan, dan 30 lamaran dengan guard eksplisit. | Lolos typecheck pada sesi sebelumnya; belum dijalankan terhadap database. |

### Temuan yang masih menghalangi klaim “layak tes seluruh fitur”

- Halaman discovery lowongan kini menampilkan identitas perusahaan sebagai tidak tersedia dan tidak lagi menyatakan perusahaan terverifikasi; endpoint rekomendasi hanya memuat `company_id`, bukan nama/status verifikasi. UI masih belum menggabungkan data perusahaan dari sumber kontrak lain.
- UI detail profil/lamaran seeker masih membentuk nilai default untuk beberapa field yang tidak dikirim `GET /me/applications` (perusahaan, lokasi, nama file CV, fit score, mode approval, dan riwayat). Itu perlu diubah menjadi tampilan “tidak tersedia” atau dihilangkan sebelum pengujian UI dianggap truthful.
- Candidate ranking belum memiliki application ID/status; karena itu keputusan HR tidak dapat diuji dari halaman ranking tanpa mengambil detail/application list lewat kontrak yang sudah ada dan menghubungkan seeker ID ke application ID secara deterministik.
- Pemetaan moderasi reported jobs tidak memperoleh nama perusahaan/status review dari data yang saat ini diminta UI. Cocokkan model response endpoint admin dengan OpenAPI/API sebelum menyebut seluruh tabel valid.
- Validasi frontend terbaru belum selesai: perintah typecheck yang dicoba timeout tanpa output. Tidak ada test suite maupun request bisnis runtime yang dijalankan pada tindak lanjut ini.

## Referensi source/kontrak

- API route registration: `apps/api/src/app.ts`, `apps/api/src/modules/**/**.routes.ts`
- Frontend requests: `apps/web/src/lib/api/**`, `apps/web/src/pages/**`, `apps/web/src/features/jobs/use-jobs-discovery.ts`
- Worker health: `apps/worker/src/health.ts`; service-to-AI call sites: `apps/worker/src/task-handlers/**`
- AI routes/auth: `packages/ai/routes/internal.php`, `packages/ai/routes/web.php`, `packages/ai/app/Http/Middleware/VerifyServiceToken.php`
- Final contracts: `packages/contracts/backend.openapi.yaml`, `packages/contracts/orchestrator.openapi.yaml`
- Product/design sources: `docs/srs/SRS-Bridge-v2.0.md` Lampiran A; `docs/trd/TRD-00-Arsitektur.md` §4–5; TRD-02, TRD-03, TRD-04, TRD-05, TRD-06, TRD-07, TRD-08, TRD-09, TRD-10, TRD-11, TRD-12, TRD-13, TRD-14, TRD-16.
