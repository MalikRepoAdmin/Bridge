# `@bridge/core/agent`

Logika domain Agent Orchestration & HITL Bridge (TRD-12, TRD-16 §4.3). Modul
murni tanpa adapter luar: tidak mengimpor Prisma, BullMQ, atau layanan eksternal.

## Cakupan saat ini

- **T-AGT-01** — Model Prisma `agent_runs` / `agent_actions` beserta enum
  `AgentRunStatus`, `AgentRiskClass`, `AgentActionState`, FK, dan indeks
  (tersedia dari migrasi init T-ARC-04).
- **T-AGT-02** — Registry alat allowlist tertutup di `tools/registry.ts`:
  12 alat (7 `read`, 3 `draft`, 2 `sensitive`) dengan metadata JSON Schema +
  validasi argumen Zod ketat. Alat terlarang (`change_application_status`,
  `decide_application`, `update_match_score`) tidak pernah terdaftar (FR-AGT-03,
  AC-26).
- **T-AGT-04** — `createAgentService` membuat run, memanggil backend-ai
  `POST /internal/v1/agent/propose` (step limit 8), memvalidasi usulan,
  mengeksekusi alat `read`/`draft` langsung, dan membuat aksi `sensitive`
  `PENDING_APPROVAL` dengan masa berlaku 24 jam + notifikasi in-app.
- **T-AGT-05** — `GET /agent/actions`, `GET /agent/actions/{id}` (pemilik atau
  admin baca), `POST /agent/actions/{id}/approve` / `reject` khusus pemilik
  tindakan, expiry lazy 24 jam → `EXPIRED` / `410 APPROVAL_EXPIRED`, transisi
  atomik `APPROVED` lalu enqueue `agent_action` dengan `taskId`
  `agent_action_{actionId}`.
- **T-ORC-11** — Otorisasi ulang di backend-api, audit
  `agent.action_proposed/approved/rejected/executed`, riwayat argumen/hasil,
  serta idempotensi keputusan.

Worker `agent_action` (T-AGT-06) mengeksekusi `send_application` dan
`send_evidence_request` secara idempoten di `apps/worker`.
