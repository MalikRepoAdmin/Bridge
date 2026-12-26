# Guideline Pengerjaan Monorepo

**Prinsip utama: satu repository, tiga unit deployment.** Setiap project harus bisa di-install, dites, di-build, dan di-deploy sendiri.

## 1. Struktur

```text
root/
├── .gitignore
├── .github/workflows/          # satu workflow per project
├── README.md
├── docker-compose.yml          # opsional, hanya untuk development lokal
├── contracts/                  # OpenAPI, JSON Schema, contoh payload
├── docs/                       # Project Charter, SRS, diagram HITL
├── apps/
│   └── frontend/
└── services/
    ├── backend/                # JS/TS
    └── agent-orchestrator/     # Laravel AI SDK
```

## 2. Aturan Kemandirian

1. Tiap project punya dependency, lockfile, `.env.example`, `Dockerfile`, dan `README.md` sendiri.
2. Dilarang meng-import source code project lain (misalnya `../../services/backend`).
3. Komunikasi antar-project hanya lewat HTTP sesuai `contracts/`.
4. Build context Docker adalah folder project masing-masing.
5. Tiap service hanya mengakses database atau skema miliknya.
6. Satu service mati tidak boleh membuat service lain crash. Gunakan timeout dan pesan error yang jelas.

## 3. Tanggung Jawab

| Project | Tugas | Boleh memanggil |
|---|---|---|
| `frontend` | UI, termasuk layar approval | `backend` |
| `backend` | Auth, logika bisnis, data utama | `agent-orchestrator` |
| `agent-orchestrator` | Agent, tools, jeda HITL | LLM provider, API `backend` |

Frontend **tidak** memanggil orchestrator secara langsung. API key LLM hanya disimpan di orchestrator.

## 4. Kontrak API

```text
contracts/
├── backend.openapi.yaml
├── orchestrator.openapi.yaml
└── examples/
```

- **Contract first:** ubah kontrak, review, baru implementasi.
- Beri versi pada endpoint (`/api/v1/...`).
- Menambah field opsional boleh. Menghapus atau mengganti arti field harus naik versi.
- Format error seragam:

```json
{
  "error": {
    "code": "APPROVAL_EXPIRED",
    "message": "Permintaan persetujuan sudah kedaluwarsa.",
    "request_id": "req_123"
  }
}
```

- Panggilan antar-service wajib memakai service token dan meneruskan header `X-Request-ID`.

## 5. Alur Human-in-the-Loop (HITL)

```mermaid
sequenceDiagram
    participant F as Frontend
    participant B as Backend
    participant O as Orchestrator
    F->>B: Kirim permintaan
    B->>O: Jalankan agent
    O-->>B: pending_approval
    B-->>F: Tampilkan detail aksi
    F->>B: Approve / reject
    B->>O: Kirim keputusan
    O-->>B: Hasil akhir
    B-->>F: Tampilkan hasil
```

- Tool yang mengubah atau menghapus data, mengirim pesan, atau memakai uang wajib butuh approval.
- Di Laravel AI SDK, tool tersebut mengimplementasikan `Approvable` dan memakai trait `InteractsWithApprovals`.
- Backend memvalidasi siapa yang berhak menyetujui.
- Catat siapa, kapan, keputusan, dan argumen aksinya (audit log).
- Keputusan yang sama tidak boleh dieksekusi dua kali.

## 6. Setup Lokal

| Project | Port | Perintah |
|---|---|---|
| frontend | 5173 | `npm ci && npm run dev` |
| backend | 3000 | `npm ci && npm run dev` |
| orchestrator | 8000 | `composer install && php artisan serve` |

Setup awal orchestrator:

```bash
cp .env.example .env
composer install
php artisan key:generate
php artisan migrate
```

Jika agent dijalankan lewat queue, jalankan juga `php artisan queue:work`.

## 7. Environment Variables

| Project | Contoh variabel |
|---|---|
| frontend | `VITE_API_URL` |
| backend | `DATABASE_URL`, `ORCHESTRATOR_URL`, `SERVICE_TOKEN` |
| orchestrator | `DB_*`, `BACKEND_URL`, `SERVICE_TOKEN`, API key provider |

- `.env` tidak boleh di-commit. Yang di-commit hanya `.env.example`.
- Semua variabel `VITE_*` terlihat di browser, jadi jangan isi dengan secret.

## 8. Git Workflow

- `main` selalu siap deploy. Kerjakan di branch pendek, lalu buat Pull Request.
- Nama branch: `feat/frontend-approval-page`, `fix/backend-auth`.
- Commit: `feat(orchestrator): tambah approval pada tool hapus data`.
- Scope: `frontend`, `backend`, `orchestrator`, `contracts`, `docs`.
- Minimal satu reviewer. Perubahan `contracts/` direview pemilik kedua sisi.

## 9. CI/CD Terpisah

Setiap workflow hanya berjalan jika folder terkait berubah.

```yaml
# .github/workflows/backend.yml
name: backend
on:
  pull_request:
    paths:
      - "services/backend/**"
      - "contracts/**"
      - ".github/workflows/backend.yml"
  push:
    branches: [main]
    paths:
      - "services/backend/**"
      - "contracts/**"
      - ".github/workflows/backend.yml"
jobs:
  test:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: services/backend
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npm test
      - run: npm run build
```

- Buat `frontend.yml` dan `orchestrator.yml` dengan pola yang sama.
- Tambahkan job deploy per project, hanya pada push ke `main` setelah test lolos.
- Tag rilis per project: `frontend-v1.0.0`, `backend-v1.2.0`, `orchestrator-v0.3.0`.
- Jika kontrak berubah, deploy penyedia API dulu (tetap kompatibel dengan versi lama), baru pemakainya.

## 10. Definition of Done

- [ ] Test dan build project lolos
- [ ] Kontrak dan `.env.example` diperbarui
- [ ] Service punya endpoint `/health`
- [ ] Bisa di-deploy tanpa men-deploy project lain
- [ ] Alur approve **dan** reject sudah dites (untuk fitur HITL)
- [ ] README atau `docs/` diperbarui
