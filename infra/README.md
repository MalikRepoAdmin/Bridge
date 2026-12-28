# Docker dan CI (T-ARC-10)

## Prasyarat

- Docker Engine dengan Docker Compose v2.24+ (`env_file.required` dan mode `--watch` dipakai untuk dev).
- pnpm 10.26.0 untuk menjalankan perintah workspace dari host; image Node memakai Node 22.
- PHP lokal tidak dibutuhkan untuk environment Docker. Image backend AI memakai PHP 8.4 + PHP-FPM.

## Environment development seluruh stack

```bash
pnpm setup:dev
```

Compose menjalankan web (5173), API (3000), worker health (3001), backend AI lewat Nginx (8000), PostgreSQL 16 + pgvector, dan Redis. Perubahan source disinkronkan dengan Compose Watch; perubahan dependency membangun ulang image. Data lokal memakai named volumes. Untuk menghentikan stack:

```bash
pnpm stop:dev
```

Perintah itu mempertahankan volume. Gunakan `pnpm stop:dev -- -v` jika memang ingin menghapus data lokal. Nilai JWT/service token default di Compose dev hanya untuk mesin lokal; jangan gunakan di staging/production. Isi `LLM_CHAIN` dan kunci provider yang dipakai (`GEMINI_API_KEY`, `DEEPSEEK_API_KEY`) di `packages/ai/.env` untuk dev; berkas ini diteruskan ke container tanpa menimpa nilainya dengan default kosong.

## Production preparation

Belum ada target platform/registry yang dipilih. Compose berikut hanya membangun image lokal dan menjalankan layanan di host; ini bukan deploy ke provider production dan belum diuji sebagai konfigurasi production.

1. Salin `.env.production.example` menjadi `.env.production`, lalu isi semua placeholder dan rahasia. Untuk beralih provider, atur `LLM_CHAIN` dan tambahkan kunci provider terkait (saat ini `GEMINI_API_KEY` atau `DEEPSEEK_API_KEY`) ke `.env.production`.
2. Siapkan data secara terpisah: `pnpm setup:prod:data` (PostgreSQL 16 + pgvector dan Redis dengan volume persisten).
3. Siapkan aplikasi: `pnpm setup:prod:apps` (web, API, worker, AI PHP-FPM + Nginx).
4. Setelah database production tersedia dan telah ditinjau, jalankan migrasi eksplisit dengan `pnpm migrate:prod`.
5. Hentikan container: `pnpm stop:prod`. Penghapusan volume tidak dilakukan otomatis.

Compose production mengikat port web/API/database/Redis ke `127.0.0.1`; pasang reverse proxy/TLS dan atur firewall sebelum penggunaan nyata. `VITE_API_BASE_URL` dimasukkan saat image frontend dibangun dan harus mengarah ke URL API publik. Jalankan migrasi Prisma secara terencana sebelum mengalihkan traffic; startup aplikasi tidak menjalankan migrasi otomatis.

TRD-00 menetapkan Cloudinary sebagai object storage, sehingga tidak ada storage container lokal maupun script untuk membuat akun/bucket Cloudinary. Atur kredensial Cloudinary di `.env.production`/secret manager; kredensial hanya diteruskan ke API dan worker. Jika keputusan storage berubah menjadi self-hosted, itu memerlukan keputusan arsitektur terpisah.

Image Node saat ini menjalankan TypeScript workspace dengan `tsx` dan membawa dependency workspace dari pnpm untuk menjaga package source yang diekspor sebagai TypeScript tetap dapat dijalankan. Ini memudahkan bootstrap, tetapi belum merupakan image production yang diperkecil/hardening final; validasi runtime dan target deployment perlu dilakukan sebelum rilis.

## GitHub Actions

- `frontend.yml`: lint/build React, audit pnpm, build image web.
- `backend.yml`: test/build API, worker, database, audit pnpm, build image Node.
- `ai.yml`: test PHP AI, audit Composer, build PHP-FPM dan Nginx images.
- `contracts.yml`: lint OpenAPI.

Seluruh workflow menjalankan pemeriksaan aturan dependensi SRS §2.7.4 (NFR-PEM-07)
melalui `node scripts/ci/check-dependency-rules.mjs` (lokal: `pnpm run check:deps`):
tidak ada dependensi melingkar, `packages` tidak mengimpor `apps`, `apps` tidak saling
mengimpor, modul `core` tidak mengimpor internal modul `core` lain atau adapter
layanan luar, `packages/contracts` bebas kode, dan `packages/ai` tetap terpisah dari
workspace Node.

Workflow hanya memvalidasi/build image; tidak mendorong image ke registry atau deploy. Audit dependency akan menggagalkan workflow bila menemukan advisory sesuai ambang yang ditetapkan. Workflow butuh izin akses standar GitHub-hosted runner dan akses registry tidak dibutuhkan.
