# Indeks Technical Requirements Document (TRD) — Bridge

Folder ini berisi **satu TRD per modul** yang diturunkan dari [SRS-Bridge-v2.0.md](../srs/SRS-Bridge-v2.0.md) (versi 2.1), [PRD-Bridge.md](../prd/PRD-Bridge.md), DFD (`docs/dfd/`), dan ERD (`docs/erd/`). Setiap modul memuat kebutuhan, model data, kontrak API, aturan bisnis, integrasi AI, keamanan, serta **daftar tiket dengan role pengembang yang mengerjakan**.

| Keterangan | Isi |
|---|---|
| Versi | 1.0 (Draf untuk ditinjau) |
| Tanggal | 26 Desember 2026 |
| Bahasa | Indonesia |
| Status | Draf |

---

## 1. Legenda role developer

Tim terdiri dari **3 role developer**:

| Kode role | Nama | Tanggung jawab utama | Folder yang dipegang | Bahasa / stack |
|---|---|---|---|---|
| `frontend` | Frontend Developer | UI 3 peran (pencari kerja, HR, admin), layar tinjau/koreksi AI, Diff Review, HITL Console, status async, aksesibilitas WCAG 2.1 AA, uji E2E | `apps/web/`, `packages/ui/`, `tests/e2e/` | TypeScript, React + Vite |
| `backend-api` | Backend REST API Developer | REST API Express, auth/RBAC, seluruh modul `core/*`, DB utama PostgreSQL + pgvector (Prisma), antrean Redis/BullMQ, `apps/worker`, storage Cloudinary, notifikasi Brevo, perhitungan deterministik (skor akhir FR-MAT-09, skill gap FR-AST-02, Risk Score FR-GJR-02), audit, kontrak `backend.openapi.yaml`, infrastruktur/CI/backup/seed admin/PDP | `apps/api/`, `apps/worker/`, `packages/core/*`, `packages/database/`, `packages/queue/`, `packages/storage/`, `packages/notifications/`, `packages/config/`, `packages/shared/`, `infra/` | Node.js + TypeScript, ExpressJS, Prisma, Zod, PostgreSQL + pgvector, Redis + BullMQ |
| `backend-ai` | Backend AI / Automation Developer | `packages/ai` (agent-orchestrator): prompt & skema keluaran berversi, panggilan LLM & embedding, guardrail (prompt injection, validasi skema, cek bukti, retry), tool calling terkendali + dukungan HITL, evaluasi kualitas AI, observabilitas token/biaya AI | `packages/ai/` (mandiri, dikecualikan dari npm workspace) | PHP 8.3 + Laravel 13 + Laravel AI SDK (`laravel/ai`) |

**Aturan penetapan role tiket:**
- Setiap tiket memiliki **1 Role utama** (penanggung jawab selesai) dan **Role pendukung** (opsional; review/integrasi/pair). Bila kolom pendukung berisi `-`, tiket dikerjakan sendiri oleh role utama.
- Tidak ada tiket tanpa role; perubahan `packages/contracts/` wajib direview pemilik sisi pemanggil (lihat [TRD-00](TRD-00-Arsitektur.md)).
- Tidak ada kode lintas bahasa: `backend-api` (Node/TS) dan `backend-ai` (PHP/Laravel) hanya berkomunikasi via HTTP + `SERVICE_TOKEN` + `X-Request-ID`.

**Distribusi kepemilikan TRD per role:**
- TRD-01 sampai TRD-14 adalah **TRD per modul bisnis** yang mayoritas logika bisnisnya memang berada di `backend-api` (Express/Prisma), sehingga Role utamanya `backend-api`; `frontend` dan `backend-ai` tercatat sebagai role pendukung pada tiket spesifik.
- Kebutuhan lintas modul untuk sisi tampilan diuraikan terpisah di **[TRD-15 Frontend & UI/UX](TRD-15-Frontend-UI.md)** (Role utama `frontend`, 17 tiket layar/komponen).
- Kebutuhan lintas modul untuk AI diuraikan di **[TRD-16 Orkestrasi AI](TRD-16-Orkestrasi-AI.md)** (Role utama `backend-ai` & `backend-api`) dan **[TRD-13 Backend AI](TRD-13-Backend-AI.md)** (Role utama `backend-ai`, 10 tiket layanan AI).
- TRD-00 Arsitektur memuat kontrak, antrean, storage, keamanan, observabilitas, dan non-fitur; 12 tiketnya mencakup ketiga role.

---

## 2. Daftar TRD

| No | TRD | Modul / Proses | Role utama | Role pendukung | File |
|---|---|---|---|---|---|
| 0 | Arsitektur, Kontrak, Queue, Storage, Observabilitas | Lintas modul (SRS §2.7, §3, §7) | `backend-api` (platform), `backend-ai` (AI), `frontend` (kontrak) | Semua role | [TRD-00-Arsitektur.md](TRD-00-Arsitektur.md) |
| 1 | Autentikasi Akun | 1.0 · FR-AUT-01..15 | `backend-api` | `frontend` | [TRD-01-Autentikasi.md](TRD-01-Autentikasi.md) |
| 2 | Profil dan Verifikasi | 2.0 · FR-PRF-01..14 | `backend-api` | `frontend`, `backend-ai` | [TRD-02-Profil-dan-Verifikasi.md](TRD-02-Profil-dan-Verifikasi.md) |
| 3 | Kelola CV dan CV Builder | 3.0 · FR-CV-01..14 | `backend-api` | `backend-ai`, `frontend` | [TRD-03-CV.md](TRD-03-CV.md) |
| 4 | Kelola Lowongan | 4.0 · FR-LOW-01..13 | `backend-api` | `backend-ai`, `frontend` | [TRD-04-Lowongan.md](TRD-04-Lowongan.md) |
| 5 | Matching dan Ranking | 5.0 · FR-MAT-01..19 | `backend-api` | `backend-ai`, `frontend` | [TRD-05-Matching-dan-Ranking.md](TRD-05-Matching-dan-Ranking.md) |
| 6 | Lamaran, Seleksi, dan Autofill Diff Review | 6.0 & §4.12 · FR-LAM-01..15, FR-AFL-01..05 | `backend-api` | `backend-ai`, `frontend` | [TRD-06-Lamaran-dan-Autofill.md](TRD-06-Lamaran-dan-Autofill.md) |
| 7 | Asisten Karier | 7.0 · FR-AST-01..07 | `backend-api` | `backend-ai`, `frontend` | [TRD-07-Asisten-Karier.md](TRD-07-Asisten-Karier.md) |
| 8 | Analitik dan Audit | 8.0 · FR-ANA-01..07 | `backend-api` | `frontend` | [TRD-08-Analitik-dan-Audit.md](TRD-08-Analitik-dan-Audit.md) |
| 9 | Administrasi | 4.9 · FR-ADM-01..02 | `backend-api` | `frontend` | [TRD-09-Administrasi.md](TRD-09-Administrasi.md) |
| 10 | Ghost-Job Risk Auditor | 9.0 · FR-GJR-01..05 | `backend-api` | `frontend` | [TRD-10-Ghost-Job-Risk.md](TRD-10-Ghost-Job-Risk.md) |
| 11 | CV Claim Guard dan Evidence Request | 10.0 · FR-CLM-01..06 | `backend-api` | `backend-ai`, `frontend` | [TRD-11-Claim-Guard.md](TRD-11-Claim-Guard.md) |
| 12 | Agent Orchestration dan HITL Console | 11.0 · FR-AGT-01..07 | `backend-api` | `backend-ai`, `frontend` | [TRD-12-Agent-dan-HITL.md](TRD-12-Agent-dan-HITL.md) |
| 13 | Backend AI / Agent Orchestrator | SRS §8 · SEMUA tugas AI | `backend-ai` | `backend-api` | [TRD-13-Backend-AI.md](TRD-13-Backend-AI.md) |
| 14 | Notifikasi dan Email Transaksional | O-04 · notifikasi lintas modul | `backend-api` | `frontend` | [TRD-14-Notifikasi.md](TRD-14-Notifikasi.md) |
| 15 | Frontend dan Spesifikasi UI/UX | Seluruh layar 1.0–11.0 · SRS §3.1 | `frontend` | `backend-api`, `backend-ai` | [TRD-15-Frontend-UI.md](TRD-15-Frontend-UI.md) |
| 16 | Spesifikasi Orkestrasi AI Lintas Service | SRS §8 · proses AI 3.2–11.0 | `backend-ai` & `backend-api` | `frontend` | [TRD-16-Orkestrasi-AI.md](TRD-16-Orkestrasi-AI.md) |

---

## 3. Ringkasan keputusan teknis

| Topik | Keputusan |
|---|---|
| Sumber kebenaran | SRS v2.1 + struktur folder SRS §2.7.2 (`apps/` + `packages/`) |
| Bahasa & pemisahan | `backend-api` & `frontend` Node/TS; `backend-ai` PHP/Laravel di `packages/ai`; tidak ada kode tercampur; komunikasi HTTP + `SERVICE_TOKEN` + `X-Request-ID` |
| Backend API | ExpressJS + Prisma + Zod; JWT access 15 menit + refresh 7 hari rotasi di cookie `HttpOnly`; argon2id |
| Database | PostgreSQL 16 + pgvector (HNSW) milik `backend-api`; `cvs.embedding`, `jobs.embedding`; tambahan v2.1 `match_results.coverage`, `match_results.mandatory_status`, `cvs.deleted_at`; `is_remote`; tabel `notifications` |
| Antrean | Redis + BullMQ **hanya di `backend-api`** (`packages/queue` + `apps/worker`); 12 jenis tugas (SRS §2.7.5); retry 3x backoff eksponensial + DLQ |
| Embedding | Pembuatan vektor oleh `backend-ai` (`/internal/v1/embeddings`); penyimpanan vektor + pra-seleksi pgvector oleh `backend-api` |
| Provider LLM | Belum dipilih (O-09); abstraksi provider di `packages/ai` |
| Storage CV | Cloudinary (privat + signed URL berumur pendek) via `packages/storage` |
| Email & notifikasi | Brevo (email transaksional) + tabel `notifications` (in-app) — keputusan O-04 |
| Perhitungan deterministik | Skor akhir (FR-MAT-09), cakupan & syarat wajib (FR-MAT-10/11), skill gap (FR-AST-02), Risk Score (FR-GJR-02), status klaim (FR-CLM-02) semua di kode `backend-api` |
| Approval AI | Hasil AI biasa direview/disetujui di alur frontend–backend; aksi agen sensitif lewat HITL Console (state machine SRS §6.4) |
| Riwayat percakapan asisten | Tidak disimpan (O-05, FR-AST-07) |
| Isu ditunda | O-07 (`withdrawn`), O-08 (multi-HR), O-13 (finalisasi enum), O-16 (pencarian vektor) |
| Non-fitur | `backend-api` (platform/CI/backup/seed/audit/PDP), `backend-ai` (observabilitas AI/biaya/evaluasi), `frontend` (E2E/aksesibilitas), review silang kontrak |

---

## 4. Konvensi format tiket

Setiap tabel tiket pada TRD memakai kolom:

```text
| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
```

- **ID tiket:** `T-<KODE>-<NN>` (mis. `T-MAT-06`); prefix kode modul: `ARC`, `AUT`, `PRF`, `CV`, `LOW`, `MAT`, `LAM`, `AST`, `ANA`, `ADM`, `GJR`, `CLM`, `AGT`, `AI`, `NOT`.
- **Role utama:** salah satu dari `frontend`, `backend-api`, `backend-ai`.
- **Role pendukung:** daftar role pendukung/reviewer dipisah koma, atau `-` bila tidak ada.
- **Fase:** mengikuti fase SRS v2.1 (1–5; Fase 1–4 MVP, Fase 5 Post-MVP). Semua fase tercakup dalam dokumen ini.
- **Dependensi:** ID tiket/TRD yang harus selesai lebih dulu (untuk lintas service, kontrak di `T-ARC-02` menjadi prasyarat).
- **Kriteria selesai:** mengacu ke ID FR/NFR/AC SRS.

---

## 5. Matriks ringkasan SRS → TRD → tiket

| Kebutuhan FR | TRD | Tiket utama (role utama) |
|---|---|---|
| FR-AUT-01..15 | TRD-01 | T-AUT-01..09 (`backend-api`, `frontend`) |
| FR-PRF-01..14 | TRD-02 | T-PRF-01..07 (`backend-api`, `frontend`) |
| FR-CV-01..14 | TRD-03 | T-CV-01..08 (`backend-api`, `backend-ai`, `frontend`) |
| FR-LOW-01..13 | TRD-04 | T-LOW-01..08 (`backend-api`, `backend-ai`, `frontend`) |
| FR-MAT-01..19 | TRD-05 | T-MAT-01..09 (`backend-api`, `backend-ai`, `frontend`) |
| FR-LAM-01..15, FR-AFL-01..05 | TRD-06 | T-LAM-01..08 (`backend-api`, `backend-ai`, `frontend`) |
| FR-AST-01..07 | TRD-07 | T-AST-01..06 (`backend-api`, `backend-ai`, `frontend`) |
| FR-ANA-01..07 | TRD-08 | T-ANA-01..06 (`backend-api`, `frontend`) |
| FR-ADM-01..02 | TRD-09 | T-ADM-01..04 (`backend-api`, `frontend`) |
| FR-GJR-01..05 | TRD-10 | T-GJR-01..05 (`backend-api`, `frontend`) |
| FR-CLM-01..06 | TRD-11 | T-CLM-01..06 (`backend-api`, `backend-ai`, `frontend`) |
| FR-AGT-01..07 | TRD-12 | T-AGT-01..07 (`backend-api`, `backend-ai`, `frontend`) |
| NFR-AI-01..09, §8 SRS | TRD-13 | T-AI-01..10 (`backend-ai`, `backend-api`) |
| O-04 / notifikasi | TRD-14 | T-NOT-01..06 (`backend-api`, `frontend`) |
| Frontend & seluruh layar UI | TRD-15 | T-UI-01..17 (`frontend`, `backend-api`, `backend-ai`) |
| SRS §8 · orkestrasi AI lintas service | TRD-16 | T-ORC-01..12 (`backend-ai`, `backend-api`, `frontend`) |
| NFR-PEM, NFR-AND, NFR-OBS, NFR-SKL, NFR-SEC, §2.7 SRS | TRD-00 | T-ARC-01..12 (`backend-api`, `backend-ai`, `frontend`) |

---

## 6. Status dokumen dan isu terbuka

- **SRS v2.1** disinkronkan dengan keputusan: tambah `match_results.coverage`, `match_results.mandatory_status` (O-06), `cvs.deleted_at` (O-18), `jobs.is_remote` (O-17), catatan keputusan O-04 (notifikasi tabel + email) & O-05 (riwayat tidak disimpan), serta penundaan O-07/O-08/O-13/O-16.
- **Project Charter belum tersedia** — item yang bergantung padanya (mis. bobot sinyal Risk Score O-21) ditandai di TRD-10 dan dapat dikalibrasi lewat konfigurasi.
- **Penyedia/model LLM** belum dipilih (O-09); seluruh panggilan LLM lewat abstraksi `packages/ai` sehingga dapat diganti tanpa mengubah modul bisnis.
- **ERD visual** tersedia di `docs/erd/ERD Bridge-Relations.png` dan `docs/erd/ERD Bridge-Tables Relations.png`; tambahan kolom v2.1 dan tabel `notifications` (O-04) perlu ditambahkan ke diagram ERD berikutnya.
- **DFD** belum memuat proses 9.0–11.0 dan autofill (O-20) — TRD-10, TRD-11, TRD-12, dan TRD-06 menguraikan prosesnya berdasarkan SRS §4.10–§4.13.
