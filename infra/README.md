# Docker dan CI (T-ARC-10)

## Prasyarat

- Docker Engine/Desktop dengan Docker Compose v2.24+ (Compose Watch dipakai untuk sinkronisasi source).
- pnpm 10.26.0 untuk menjalankan command workspace dari root repo. Node lokal tidak diperlukan untuk stack Docker.
- PHP lokal tidak dibutuhkan untuk environment Docker. Image backend AI memakai PHP 8.4 + PHP-FPM.

Semua command di bawah dijalankan dari root repository. Script memeriksa Docker/Compose sebelum menjalankan operasi. Secret tidak ditampilkan oleh preflight.

## Development seluruh stack

```bash
pnpm setup:dev
pnpm dev:status
```

`setup:dev` membangun dan menyalakan web (5173), API (3000), worker health (3001), backend AI lewat Nginx (8001), PostgreSQL 16 + pgvector, dan Redis. Perintah selesai setelah healthcheck yang tersedia lulus atau timeout 120 detik. Volume database lokal dibuat persisten. Nginx AI dipetakan ke host `127.0.0.1:8001` agar tidak bentrok dengan proses yang sudah memakai port `8000`; antarservice Compose tetap menggunakan `ai-nginx:8080`. PostgreSQL container dipetakan ke host `127.0.0.1:5433` agar tidak bentrok dengan PostgreSQL lokal yang biasanya memakai port `5432`; antarservice Compose tetap menggunakan `postgres:5432`. Menjalankannya ulang aman: Compose merekonsiliasi service yang sudah ada, bukan membuat stack duplikat.

Perintah operasional development:

| Kebutuhan | Perintah |
|---|---|
| Menyalakan/membangun stack | `pnpm dev:up` (alias `pnpm setup:dev`) |
| Sinkronisasi source dengan Compose Watch | `pnpm dev:watch` |
| Status container | `pnpm dev:status` |
| Log live semua service | `pnpm dev:logs` |
| Log live service tertentu | `pnpm dev:logs -- api ai-php` |
| Restart semua/layanan tertentu | `pnpm dev:restart` / `pnpm dev:restart -- api` |
| Jalankan migrasi Prisma lokal | `pnpm dev:migrate` |
| Hentikan container, pertahankan data | `pnpm dev:down` (alias `pnpm stop:dev`) |

`dev:logs` berjalan di foreground; hentikan tampilan log dengan Ctrl+C (container tetap hidup). Untuk menghapus volume PostgreSQL/Redis lokal, jalankan `pnpm dev:down -- --volumes` dan ketik `DELETE` saat diminta. Tanpa konfirmasi interaktif, penghapusan volume ditolak. Nilai JWT/service token default Compose dev hanya untuk mesin lokal. Atur provider chain dan key provider di `packages/ai/.env`; file tersebut diteruskan ke container AI tanpa menimpa key dengan nilai kosong.

### Catatan sinkronisasi backend AI

Compose Watch menyinkronkan `packages/ai` ke container `ai-php`, tetapi container `ai-nginx` memiliki salinan terpisah dari `packages/ai/public` dan tidak ikut menerima perubahan source tersebut. Karena itu, perubahan route/controller/prompt Laravel bisa terlihat setelah source tersinkron di `ai-php`, sedangkan perubahan file statis di `packages/ai/public` atau konfigurasi `infra/nginx/ai.conf` dapat tetap terlihat lama di Nginx. Untuk memastikan keduanya dibangun ulang dari root repo:

```bash
docker compose -f infra/compose/dev.yml up -d --build ai-php ai-nginx
```

Di production tidak ada source mount: perubahan kode Laravel memerlukan build dan rollout image `ai-php`; perubahan `packages/ai/public` atau `infra/nginx/ai.conf` memerlukan build dan rollout image `ai-nginx`. Jika endpoint dinamis sudah terbarui tetapi file statis masih lama, periksa apakah image `ai-nginx` ikut dibangun dan diganti. Kedua image memakai build context root repository, tetapi hanya menyalin file AI/Nginx yang diperlukan; aplikasi AI tidak membaca folder API, worker, atau package workspace saat runtime.

## Persiapan production (belum deploy)

Target platform/registry production belum dipilih. Compose menyiapkan beberapa project/container di satu Docker host; ini belum membuktikan deploy di platform tertentu. Banyak platform berbasis Docker Compose menerima beberapa service/container dalam satu project/stack, tetapi aturan networking, storage, ingress, secret, dan scaling berbeda-beda. Jangan anggap konfigurasi ini siap untuk host production sebelum memilih platform dan mengatur TLS/reverse proxy, firewall, backup, monitoring, serta secret manager.

Setiap unit aplikasi punya Compose project terpisah: `web`, `api` (dua container: API dan worker), dan `ai` (PHP-FPM dan Nginx). Semuanya menggunakan external network `bridge-prod` agar API/worker dapat mengakses Redis, PostgreSQL, dan backend-AI berdasarkan alamat yang dikonfigurasi. Untuk platform yang tidak menyediakan satu network privat bersama, ganti alamat dependency dengan endpoint privat platform tersebut.

1. Buat file environment lokal (tidak ditimpa jika sudah ada):

   ```bash
   pnpm setup:prod:env
   ```

   Script menyalin `.env.production.example` ke `.env.production`, memastikan field `LLM_CHAIN` serta key provider Groq/OpenRouter/Gemini/DeepSeek tersedia, lalu membatasi permission file ke `600`. File `.env.production` tidak boleh di-commit. Isi semua nilai wajib dan rahasia, termasuk chain provider/model dan key untuk **setiap provider yang ada di chain**.
2. Periksa input production tanpa menjalankan container:

   ```bash
   pnpm prod:preflight
   ```

   Preflight menolak nilai wajib kosong/placeholder, memeriksa key provider pada `LLM_CHAIN`, serta memvalidasi seluruh Compose file. Pesan hanya menyebut nama variable/provider yang bermasalah, bukan nilainya. Preflight tidak menghubungi database/provider dan tidak membuktikan key/model masih valid. Provider chain yang diteruskan ke container AI saat ini adalah `groq`, `openrouter`, `gemini`, dan `deepseek`; menambah provider lain perlu meneruskan env-nya pada `infra/compose/prod-ai.yml` dan menambahkan pemetaan di preflight.
3. Nyalakan database dan Redis secara terpisah:

   ```bash
   pnpm setup:prod:data
   pnpm prod:status:data
   ```

   Layanan data memakai named volume persisten dan dapat disiapkan terpisah dari aplikasi.
4. Jalankan migrasi secara eksplisit setelah database tersedia dan sebelum aplikasi menerima traffic:

   ```bash
   pnpm migrate:prod
   ```

   Startup container tidak menjalankan migrasi otomatis.
5. Nyalakan tiap project aplikasi sesuai kebutuhan:

   ```bash
   pnpm setup:prod:web
   pnpm setup:prod:api
   pnpm setup:prod:ai
   ```

   `pnpm setup:prod:api` menjalankan **dua service/container terpisah** dalam project `bridge-prod-api`: `api` dan `worker`. Masing-masing dapat diperiksa atau di-restart sendiri. `pnpm setup:prod:apps` tetap tersedia sebagai shortcut yang menyalakan web, API+worker, lalu AI secara berurutan; Compose project-nya tetap terpisah.

Perintah operasional production:

| Kebutuhan | Perintah |
|---|---|
| Status | `pnpm prod:status:web` / `api` / `ai` / `data` |
| Log live | `pnpm prod:logs:web` / `api` / `ai` / `data` |
| Restart project | `pnpm prod:restart:web` / `api` / `ai` / `data` |
| Hentikan unit | `pnpm prod:down:web` / `api` / `ai` / `data` |
| Hentikan semua aplikasi (tidak termasuk data) | `pnpm prod:down:apps` |
| Hentikan semuanya (alias) | `pnpm prod:down` / `pnpm stop:prod` |

Untuk operasi service individual, tambahkan nama service setelah perintah, misalnya `pnpm prod:restart:api -- worker` atau `pnpm prod:logs:api -- api`. Perintah down normal mempertahankan volume. Untuk menghapus volume data production secara eksplisit, gunakan `pnpm prod:down:data -- --volumes` dan ketik `DELETE`; tindakan ini menghapus PostgreSQL/Redis permanen dan tidak disarankan untuk operasi rutin. External network `bridge-prod` sengaja tetap ada setelah stop agar project dapat dinyalakan kembali secara terpisah.

Compose production mengikat port web/API/database/Redis ke `127.0.0.1`; pasang reverse proxy/TLS dan atur firewall sebelum penggunaan nyata. `VITE_API_BASE_URL` dimasukkan saat image frontend dibangun dan harus mengarah ke URL API publik. TRD-00 menetapkan Cloudinary sebagai object storage, sehingga tidak ada storage container lokal; kredensial Cloudinary diteruskan ke API/worker. Jika storage berubah menjadi self-hosted, itu memerlukan keputusan arsitektur terpisah.

Image Node menjalankan TypeScript workspace dengan `tsx` dan membawa dependency workspace pnpm agar package source TypeScript dapat dijalankan. Ini memudahkan bootstrap, tetapi belum merupakan image production yang diperkecil/hardening final; validasi runtime dan target deployment perlu dilakukan sebelum rilis.

## GitHub Actions dan tes AI

- `frontend.yml`: lint/build React, audit pnpm, build image web.
- `backend.yml`: test/build API, worker, database, audit pnpm, build image Node.
- `ai.yml`: test PHP AI, audit Composer, build PHP-FPM dan Nginx images.
- `contracts.yml`: lint OpenAPI.

Seluruh workflow menjalankan pemeriksaan aturan dependensi SRS §2.7.4 (NFR-PEM-07) melalui `node scripts/ci/check-dependency-rules.mjs` (lokal: `pnpm run check:deps`). Workflow hanya memvalidasi dan membangun image; tidak mendorong image ke registry atau deploy. Audit dependency akan menggagalkan workflow bila menemukan advisory sesuai ambang yang ditetapkan.

Unit/feature test AI tidak membutuhkan key provider dan tidak mengirim request ke model sungguhan: test memakai provider fake/`LlmAgent::fake()`/`Embeddings::fake()`, dan base test mencegah stray request melalui Laravel HTTP client. Workflow AI tidak menyetel API key dan hanya menjalankan `php tests/check_ai.php`, validasi dataset `ai:eval --validate-only`, serta PHPUnit—bukan evaluasi model live. Pengujian model sungguhan tetap harus dijalankan manual dan terpisah dari CI.

## Backup dan restore PostgreSQL

Script backup/restore yang berada di `scripts/backend/` adalah alat operasional data yang terpisah dari up/down container. Tujuan, konfirmasi restore, enkripsi, dan contoh penggunaannya dijelaskan di [`scripts/backend/README.md`](../scripts/backend/README.md) serta runbook [`docs/operations/backup-restore.md`](../docs/operations/backup-restore.md).
