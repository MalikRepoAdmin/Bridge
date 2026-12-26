# TRD-12: Agent Orchestration dan HITL Console (Proses 11.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Agent dan HITL |
| Modul SRS | `core/agent` · Paket: `packages/core/agent` |
| Proses DFD | 11.0 Orkestrasi Agen (SRS §4.13, §6.4 — belum digambar di DFD, O-20) |
| Role utama | `backend-api` (registry alat, otorisasi, state machine, eksekusi) |
| Role pendukung | `backend-ai` (usulan pemanggilan alat via LLM/tool calling), `frontend` (HITL Console: antrean persetujuan & jejak aksi) |
| Tabel DB | `agent_runs`, `agent_actions` (milik `agent`) |
| Job antrean | `agent_action` |
| Kebutuhan | FR-AGT-01..07; NFR-SEC-08; NFR-AI-05; AC-25, AC-26 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

- Menyediakan orkestrasi agen AI dengan **tool calling terkendali**: hanya alat terdaftar, argumen tervalidasi skema, dan hak akses pengguna peminta.
- Mengklasifikasikan alat menjadi `read`, `draft`, dan `sensitive`; alat `sensitive` wajib melalui persetujuan manusia (HITL) sesuai state machine SRS §6.4.
- Menegakkan larangan keras: **keputusan seleksi dan perubahan status lamaran tidak boleh tersedia sebagai alat agen** (FR-AGT-03, AC-26); tindakan sensitif tidak boleh dieksekusi tanpa persetujuan (AC-25).
- Mempertahankan jejak audit lengkap tiap aksi (alat, argumen, hasil, status, penyetuju, waktu) dan menampilkan HITL Console.

**Keputusan terkait:**
- Alur approval umum hasil AI (ekstraksi CV, usul lowongan, surat lamaran, autofill) memakai alur tinjau/persetujuan **frontend–backend** (bukan HITL Console). HITL Console khusus untuk aksi agen sensitif (SRS v2.0).
- Keputusan `APPROVED` tidak boleh dieksekusi dua kali (idempotensi guideline); persetujuan berlaku 24 jam (Lampiran B); perubahan argumen membuat aksi baru.
- Antrean hanya di `backend-api`; `backend-ai` hanya mengusulkan langkah/tool call (stateless).

---

## 2. Daftar kebutuhan (SRS §4.13)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-AGT-01 | Agen hanya memanggil alat dalam daftar diizinkan, argumen divalidasi skema, sesuai hak akses pengguna | Wajib | 4 |
| FR-AGT-02 | Kelas alat: `read` (langsung), `draft` (langsung), `sensitive` (perlu persetujuan) | Wajib | 4 |
| FR-AGT-03 | Kirim lamaran & kirim permintaan bukti = `sensitive`; keputusan seleksi & ubah status lamaran tidak tersedia sebagai alat | Wajib | 4 |
| FR-AGT-04 | Aksi `sensitive` mengikuti state machine §6.4 SRS; hanya pemilik tindakan yang dapat menyetujui | Wajib | 4 |
| FR-AGT-05 | Catat jejak tiap aksi: alat, argumen, hasil, status, penyetuju, waktu | Wajib | 4 |
| FR-AGT-06 | Console menampilkan antrean persetujuan & jejak aksi; admin melihat jejak tetapi tidak menyetujui atas nama pengguna | Wajib | 4 |
| FR-AGT-07 | Batasi jumlah langkah per sesi agen (8); hentikan sesi bila batas tercapai | Wajib | 4 |

---

## 3. Registry alat (tool registry)

Registry didefinisikan di `packages/core/agent/tools/registry.ts`, didaftarkan ke `backend-ai` saat runtime (hanya metadata nama, deskripsi, skema argumen, kelas risiko) — `backend-ai` tidak dapat menambah atau memanggil alat di luar daftar ini.

| Nama alat | Kelas | Skema argumen ringkas | Otorisasi (backend-api) | Efek |
|---|---|---|---|---|
| `get_my_profile` | read | `{}` | pemilik sesi | Baca profil ringkas tersanitasi |
| `get_cv_summary` | read | `{cv_id}` | `cv.seeker_id === userId` | Baca ringkasan CV disetujui |
| `search_open_jobs` | read | `{query?, location?, job_type?}` | publik terautentikasi | Cari lowongan `open` |
| `get_job_detail` | read | `{job_id}` | publik terautentikasi | Detail lowongan `open` |
| `get_skill_gap` | read | `{job_id}` | pemilik sesi (seeker) | Panggil skill gap deterministik (TRD-07) |
| `get_my_applications` | read | `{}` | pemilik sesi | Daftar lamaran & status |
| `get_match_summary` | read | `{job_id}` | pemilik sesi | Ringkasan skor matching miliknya |
| `create_cover_letter_draft` | draft | `{job_id, cv_id}` | `cv` & `job open` milik pengguna | Buat draf surat (tidak mengirim) |
| `create_application_draft` | draft | `{job_id, cv_id}` | `cv` & `job open` milik pengguna | Buat draf autofill + diff (TRD-06) |
| `create_evidence_request_draft` | draft | `{claim_id, reference_name, reference_email, message?}` | `claim` milik CV pengguna | Buat draf permintaan bukti (belum kirim) |
| `send_application` | **sensitive** | `{job_id, cv_id, cover_letter?, draft_id?}` | seeker pemilik + validasi FR-LAM-04 | Mengirim lamaran setelah APPROVED |
| `send_evidence_request` | **sensitive** | `{evidence_request_id}` | seeker pemilik claim | Mengirim email ke referensi setelah APPROVED |
| ~~`change_application_status`~~ | **DILARANG** | — | — | Tidak terdaftar (FR-AGT-03) |
| ~~`decide_application`~~ | **DILARANG** | — | — | Tidak terdaftar (FR-AGT-03, FR-LAM-11) |
| ~~`update_match_score`~~ | **DILARANG** | — | — | Tidak terdaftar (FR-MAT-09, NFR-AI-05) |

Aturan:
- Daftar alat bersifat allowlist tertutup; nama alat tak dikenal dari `backend-ai` → tolak & catat pelanggaran.
- Setiap alat punya handler di `backend-api` yang memanggil antarmuka publik modul terkait (bukan akses DB langsung lintas modul).
- Semua alat memvalidasi ulang argumen dengan Zod di `backend-api` (defense in depth, FR-AGT-01).

---

## 4. Model data

```prisma
model AgentRun {
  id           String   @id @default(uuid()) @db.Uuid
  userId       String   @map("user_id") @db.Uuid
  purpose      String   // mis. job_search_assist, apply_flow, evidence_flow
  status       AgentRunStatus @default(RUNNING) // RUNNING|COMPLETED|STOPPED|FAILED
  modelVersion String   @map("model_version")
  startedAt    DateTime @default(now()) @map("started_at") @db.Timestamptz
  finishedAt   DateTime? @map("finished_at") @db.Timestamptz
  actions      AgentAction[]
  @@map("agent_runs")
}

enum AgentRunStatus { RUNNING COMPLETED STOPPED FAILED }

model AgentAction {
  id         String      @id @default(uuid()) @db.Uuid
  runId      String      @map("run_id") @db.Uuid
  toolName   String      @map("tool_name")
  riskClass  RiskClass   @map("risk_class") // read|draft|sensitive
  arguments  Json
  state      AgentActionState @default(PROPOSED)
  result     Json?
  decidedBy  String?     @map("decided_by") @db.Uuid
  decidedAt  DateTime?   @map("decided_at") @db.Timestamptz
  expiresAt  DateTime?   @map("expires_at") @db.Timestamptz
  createdAt  DateTime    @default(now()) @map("created_at") @db.Timestamptz
  @@index([runId])
  @@index([state, expiresAt])
  @@map("agent_actions")
}

enum RiskClass { read draft sensitive }
enum AgentActionState {
  PROPOSED PENDING_APPROVAL APPROVED REJECTED EXPIRED EXECUTING SUCCEEDED FAILED
}
```

---

## 5. State machine dan alur eksekusi

```mermaid
stateDiagram-v2
  [*] --> PROPOSED
  PROPOSED --> PENDING_APPROVAL: risk_class = sensitive
  PROPOSED --> EXECUTING: risk_class = read/draft
  PENDING_APPROVAL --> APPROVED: pemilik approve
  PENDING_APPROVAL --> REJECTED: pemilik reject
  PENDING_APPROVAL --> EXPIRED: lewat 24 jam
  APPROVED --> EXECUTING: enqueue agent_action
  EXECUTING --> SUCCEEDED
  EXECUTING --> FAILED
```

### 5.1 Alur sesi agen
1. `POST /api/v1/agent/runs` (pengguna terautentikasi) body `{ purpose, message }` → buat `agent_runs` (`RUNNING`), catat `started_at`.
2. `backend-api` memanggil `backend-ai` `POST /internal/v1/agent/propose` dengan `{ message, context: sanitized user context, tools: registry metadata, step_limit: 8 }`.
3. `backend-ai` mengembalikan maksimal 8 usulan langkah (`tool_name`, `arguments`, `reasoning?`) + `model_version` (NFR-AI-01). Bila melebihi 8 → `backend-api` memotong/hentikan sesi dan set `STOPPED` (FR-AGT-07).
4. Untuk tiap usulan, `backend-api`:
   - validasi `tool_name` ada di registry (bila tidak → tolak, catat);
   - validasi `arguments` terhadap JSON Schema + Zod (FR-AGT-01);
   - otorisasi hak akses pengguna peminta (FR-AGT-01, NFR-SEC-08);
   - buat baris `agent_actions` state `PROPOSED`, kelas risiko dari registry (bukan dari LLM!).
5. **Kelas `read` / `draft`:** langsung `PROPOSED → EXECUTING → SUCCEEDED/FAILED`; alat `draft` hanya membuat draf (tidak ada pengiriman keluar); hasil & jejak dicatat (FR-AGT-05).
6. **Kelas `sensitive`:** set `PENDING_APPROVAL`, `expires_at = now() + 24 jam` (Lampiran B); kirim notifikasi in-app ke pemilik tindakan.
   - Pemilik melihat detail aksi (nama alat, argumen, dampak) di **HITL Console** (frontend).
   - `POST /agent/actions/{id}/approve`: hanya `action.run.user_id === userId` (FR-AGT-04); bila `expires_at < now()` → set `EXPIRED` + tolak `410 APPROVAL_EXPIRED` (AC-25); bila state bukan `PENDING_APPROVAL` → tolak `409`.
   - Saat approve: state `APPROVED`, `decided_by=userId`, `decided_at=now()`; enqueue `agent_action` (jobId `agent_action_${actionId}` agar tidak dieksekusi dua kali).
   - `POST /agent/actions/{id}/reject`: hanya pemilik; state `REJECTED`, `decided_by`, `decided_at`; tidak ada eksekusi.
   - **Argumen tidak dapat diubah pada aksi yang sudah diproposalkan.** Bila pengguna ingin mengubah argumen, buat aksi baru (sesuai SRS §6.4: "Persetujuan berlaku untuk argumen yang ditampilkan. Bila argumen berubah, aksi baru harus dibuat").
7. Worker `agent_action`:
   - Ambil aksi dengan state `APPROVED`; kunci atomik (`UPDATE ... WHERE state='APPROVED'` → `EXECUTING`) untuk menjamin idempotensi (keputusan sama tidak dieksekusi dua kali — guideline HITL).
   - Jalankan handler alat `send_application` atau `send_evidence_request` (memanggil antarmuka modul `applications`/`claims`).
   - Berhasil → `SUCCEEDED`, simpan `result`; gagal permanen → `FAILED`, simpan error; catat audit `agent.action_executed`.
8. Akhir sesi: `agent_runs.status = COMPLETED/STOPPED/FAILED`, `finished_at=now()`.

### 5.2 Kedaluwarsa persetujuan
- Job/cron berkala (mis. tiap 5 menit) atau pemeriksaan lazy saat membaca/menyetujui: `PENDING_APPROVAL` dengan `expires_at < now()` → `EXPIRED`; tidak dapat di-approve setelahnya.

### 5.3 HITL Console & akses admin (FR-AGT-06)
- `GET /agent/actions?state=PENDING_APPROVAL` untuk pemilik tindakan (hanya aksinya); admin melihat seluruh jejak tetapi **tidak dapat** memanggil approve/reject atas nama pengguna (403 untuk admin pada endpoint approve/reject bila bukan pemilik).
- Jejak menampilkan: `run_id`, alat, kelas, argumen, state, hasil, `decided_by`, `decided_at`, `created_at`, `expires_at`.
- Audit log untuk semua transisi state penting (`agent.action_proposed`, `agent.action_approved`, `agent.action_rejected`, `agent.action_executed`).

---

## 6. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| POST | `/agent/runs` | Terautentikasi | Mulai sesi agen `{purpose, message}` → `200/201 {run_id, actions[]}` (usulan & hasil read/draft) atau `202` bila ada aksi menunggu | FR-AGT-01, 07 |
| GET | `/agent/actions` | Pemilik, admin (baca) | Antrean & jejak aksi; filter `state`, `run_id` | FR-AGT-05, 06 |
| GET | `/agent/actions/{id}` | Pemilik, admin (baca) | Detail argumen & hasil | FR-AGT-05, 06 |
| POST | `/agent/actions/{id}/approve` | Pemilik tindakan | Setujui aksi sensitive → `200 {state:'APPROVED'}`; `410` bila kedaluwarsa | FR-AGT-04, AC-25 |
| POST | `/agent/actions/{id}/reject` | Pemilik tindakan | Tolak aksi → `200 {state:'REJECTED'}` | FR-AGT-04 |

---

## 7. Keamanan, privasi, observabilitas

- Prompt injection: isi CV/pesan pengguna dibungkus sebagai data; LLM tidak punya akses DB/jaringan; semua eksekusi alat di `backend-api` (NFR-SEC-08).
- Allowlist alat di `backend-api` adalah kontrol utama; perubahan registry wajib review `backend-api` + `backend-ai` (kontrak).
- Tidak ada alat ubah status lamaran/keputusan seleksi/skor (FR-AGT-03, AC-26); keputusan tetap di tangan HR (FR-LAM-11).
- Argumen & hasil disimpan di `agent_actions` untuk audit (FR-AGT-05) tanpa PII berlebih; log tidak memuat rahasia.
- Batas langkah 8 per sesi agen (FR-AGT-07) + rate limit endpoint `/agent/runs`.
- Idempotensi eksekusi: transisi atomik `APPROVED → EXECUTING` + `jobId` deterministik; keputusan yang sama tidak dieksekusi dua kali (DoD HITL guideline).

---

## 8. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-AGT-01 | Schema Prisma `agent_runs`, `agent_actions` + enum state/risk_class + index | backend-api | - | 4 | T-ARC-04 | Migrasi; enum sesuai SRS §6.4 |
| T-AGT-02 | Registry alat (allowlist, JSON Schema, kelas risiko) + validasi argumen Zod + otorisasi | backend-api | backend-ai | 4 | T-AGT-01 | Alat terlarang tidak bisa dipanggil (AC-26); validasi schema ketat |
| T-AGT-03 | `backend-ai`: endpoint `POST /internal/v1/agent/propose` (tool calling terkendali, batas langkah 8) | backend-ai | backend-api | 4 | T-ARC-09, T-AI-01 | Mengembalikan usulan sesuai skema; menghormati allowlist |
| T-AGT-04 | Orkestrasi run agen: buat run/actions, eksekusi read/draft, penjadwalan expiry 24 jam | backend-api | - | 4 | T-AGT-02/03 | FR-AGT-01, 02, 07; state machine valid |
| T-AGT-05 | API HITL: list/detail aksi, approve/reject (hanya pemilik), transisi atomik + enqueue `agent_action` | backend-api | frontend | 4 | T-AGT-04, T-ARC-06 | AC-25 lolos; admin tidak bisa approve; expiry 410 |
| T-AGT-06 | Worker `agent_action`: eksekusi `send_application`/`send_evidence_request` idempoten + catat hasil/audit | backend-api | - | 4 | T-AGT-05, TRD-06, TRD-11 | Keputusan tidak dieksekusi dua kali; audit `agent.action_executed` |
| T-AGT-07 | UI Agent HITL Console (antrean persetujuan, detail argumen, approve/reject, jejak aksi, mode admin read-only) | frontend | backend-api | 4 | T-AGT-05 | Approval frontend–backend; admin hanya lihat |

---

## 9. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-AGT-01, 02 | T-AGT-02, T-AGT-04 |
| FR-AGT-03 | T-AGT-02 (allowlist tanpa alat status seleksi) |
| FR-AGT-04 | T-AGT-05, T-AGT-07 |
| FR-AGT-05 | T-AGT-01, T-AGT-04, T-AGT-06 |
| FR-AGT-06 | T-AGT-05, T-AGT-07 |
| FR-AGT-07 | T-AGT-03, T-AGT-04 |
| AC-25, AC-26 | T-AGT-02, T-AGT-05 |
| NFR-SEC-08; NFR-AI-05 | T-AGT-02, T-AGT-03, T-AGT-06 |
