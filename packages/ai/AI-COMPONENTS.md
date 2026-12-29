# Komponen AI Bridge (mengikuti TRD-13 dan TRD-16)

## Cara memasang
1. Pindahkan proyek Laravel dari `packages/ai/agent-orchestrator/` ke `packages/ai/`.
2. Ekstrak zip ini di akar repo.
3. Hapus folder lama `packages/ai/prompts`, `packages/ai/schemas`, `packages/ai/evals`, dan `agent-orchestrator`.
4. `cd packages/ai && php tests/check_ai.php`
5. Isi `.env` dengan `SERVICE_TOKEN` dan `LLM_CHAIN` (default `gemini:gemini-4-hydrogen`); jangan commit kunci API.
6. Dari akar repo (Node 22): `node --experimental-strip-types --test packages/core/risk/calculate-risk.test.ts`

## Tersedia
- Provider LLM Laravel AI dengan failover sesuai `LLM_CHAIN` dan pencatatan `model_version` dari provider yang menjawab.
- Endpoint embedding stateless dengan `laravel/ai`; provider, model, dan dimensi diatur lewat `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, dan `EMBEDDING_DIM` (default: Gemini `gemini-embedding-2`, 1536 dimensi).
- Middleware token layanan, health check internal, serta endpoint `POST /internal/v1/match/evaluate-indicators`.
- Prompt/schema `indicator_scoring` berversi, validasi skema, retry, timeout per tugas, sanitasi, pembungkus data, dan verifikasi bukti.

## Belum ada

- Endpoint internal use case selain matching, `CostLogger`, dan perintah `ai:eval`.
- Sisi TypeScript: registry alat agen, state machine HITL, status klaim, kuota, worker, Prisma.

## Perlu diputuskan tim
- **State HITL:** Charter memakai `EDIT_AND_APPROVED`; SRS v2 dan TRD-12 tidak (argumen berubah = aksi baru).
- **Demo ghost job:** Charter meminta agen memanggil alat inspeksi lowongan; registry TRD-12 belum punya. Usul: alat `read` `get_job_risk` yang membaca hasil `core/risk`.
- **Sinyal ghost job:** Charter menyebut konsistensi domain rekruter; TRD-10 tidak memuatnya.
- **Usia tayang:** TRD-10 menyebut 0-30 hari linear sekaligus maksimum setelah 60 hari. Kode memakai maksimum di hari ke-30.
- **Guideline monorepo** masih memakai struktur lama `services/`.
- **Cek bukti:** pencocokan harus persis; TRD-13 juga menyebut fallback kemiripan, belum dibuat.
