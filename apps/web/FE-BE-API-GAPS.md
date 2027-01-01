# Laporan Selisih Kontrak API Frontend–Backend (`FE-BE-API-GAPS`)

- **Sumber Audit:** `packages/contracts/backend.openapi.yaml` vs implementasi live `apps/web` (`VITE_USE_MOCK=false`)
- **Tanggal Audit:** 1 Januari 2027
- **Konvensi Kontrak:** `snake_case`, UUID v4, timestamp ISO-8601 UTC, paginasi standar `{ data: [...], meta: PageMeta }`, autentikasi cookie (`bridge_access` + `X-CSRF-Token`).

---

## 1. Prioritas Tinggi (Berdampak Langsung ke Tampilan UI Live)

### 1.1 `GET /me/applications` — Penambahan Ringkasan Lowongan, Perusahaan & Riwayat Status
- **Kondisi Saat Ini (`Application` di `ApplicationList`):**
  Hanya mengembalikan `id`, `job_id`, `seeker_id`, `cv_id`, `cover_letter`, `status`, dan `applied_at`. Akibatnya daftar kartu di halaman **Lamaran Saya (`/seeker/applications`)** tidak memiliki judul posisi, nama perusahaan, lokasi, nama berkas CV, maupun *timeline* riwayat status tanpa melakukan $N$ request tambahan ke `/me/applications/{id}` dan `/public/jobs/{id}`.
- **Kebutuhan Frontend:**
  Sertakan field ringkasan relasi (`job_title`, `company_name`, `location`, `cv_file_name`, `fit_score` opsional) serta `history` (menggunakan skema `ApplicationStatusHistory` yang sudah ada pada `ApplicationDetail`).
- **Contoh JSON Response yang Diharapkan (`200 OK`):**
  ```json
  {
    "data": [
      {
        "id": "8e8c1e74-6d59-4e1a-9f88-1029384756ab",
        "job_id": "3b2f0a12-4c91-4b5e-8a11-998877665544",
        "seeker_id": "1a2b3c4d-5e6f-4a7b-8c9d-001122334455",
        "cv_id": "7f6e5d4c-3b2a-4c1d-9e8f-112233445566",
        "job_title": "Software Engineer (Backend)",
        "company_name": "Google",
        "location": "Jakarta (Hybrid)",
        "cv_file_name": "CV_Deco_Akbar_2026.pdf",
        "fit_score": 86,
        "expected_salary": 16000000,
        "cover_letter": "Yth. Tim Rekrutmen Google...",
        "status": "screening",
        "applied_at": "2026-12-26T02:42:00Z",
        "history": [
          {
            "id": "c1d2e3f4-1111-4222-8333-444455556666",
            "application_id": "8e8c1e74-6d59-4e1a-9f88-1029384756ab",
            "status": "screening",
            "changed_by": "99887766-5544-4332-8111-009988776655",
            "note": "Profil teknis sesuai kualifikasi tahap awal.",
            "changed_at": "2026-12-26T03:15:00Z"
          },
          {
            "id": "a1b2c3d4-0000-4111-8222-333344445555",
            "application_id": "8e8c1e74-6d59-4e1a-9f88-1029384756ab",
            "status": "submitted",
            "changed_by": null,
            "note": "Lamaran dikirim oleh kandidat.",
            "changed_at": "2026-12-26T02:42:00Z"
          }
        ]
      }
    ],
    "meta": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "total_pages": 1
    }
  }
  ```

---

### 1.2 `GET /me/recommendations` (dan skema `Job`) — Nama & Status Verifikasi Perusahaan
- **Kondisi Saat Ini (`RecommendationItem.job` → `$ref: '#/components/schemas/Job'`):**
  Skema `Job` hanya memiliki `company_id` (UUID) tanpa nama perusahaan maupun status verifikasinya. Padahal kartu katalog lowongan dan panel kanan **Ghost-Job Risk Auditor (`/seeker/jobs`)** wajib menampilkan nama perusahaan beserta badge `Terverifikasi` / `Belum Terverifikasi`.
- **Kebutuhan Frontend:**
  Tambahkan `company_name` dan `company_verified` (atau objek ringkas `company`) langsung pada skema `Job` sehingga otomatis tersedia di `GET /me/recommendations`, `GET /public/jobs`, dan `GET /admin/jobs/reported`.
- **Contoh JSON Response yang Diharapkan pada `GET /me/recommendations` (`200 OK`):**
  ```json
  {
    "data": [
      {
        "job": {
          "id": "3b2f0a12-4c91-4b5e-8a11-998877665544",
          "company_id": "55667788-99aa-4bbc-8dde-ff0011223344",
          "company_name": "PT Nusantara Logistik Mandiri",
          "company_verified": true,
          "company_logo_url": null,
          "title": "Business Development Associate",
          "location": "Bandung (Hybrid)",
          "is_remote": false,
          "job_type": "full_time",
          "salary_min": 7000000,
          "salary_max": 10000000,
          "status": "open",
          "published_at": "2026-12-12T08:00:00Z",
          "skills": [
            {
              "skill_id": "aa11bb22-cc33-4dd4-8ee5-ff6677889900",
              "name": "Negosiasi B2B",
              "is_required": true,
              "min_level": 3
            }
          ],
          "created_at": "2026-12-12T07:30:00Z",
          "updated_at": "2026-12-12T08:00:00Z"
        },
        "total_score": 84.5,
        "coverage": 80.0,
        "mandatory_status": "all_met",
        "summary": "4 dari 5 keterampilan utama cocok dengan profil Anda.",
        "computed_at": "2027-01-01T10:00:00Z",
        "ai_disclaimer": "Skor kecocokan dihitung otomatis sebagai referensi awal."
      }
    ],
    "meta": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "total_pages": 1
    }
  }
  ```

---

### 1.3 `GET /admin/users` — Endpoint Daftar Akun untuk Tab `Moderasi Akun`
- **Kondisi Saat Ini:**
  `backend.openapi.yaml` sudah memiliki endpoint mutasi `POST /admin/users/{id}/disable` dan `POST /admin/users/{id}/enable`, tetapi **belum memiliki endpoint `GET /admin/users`** untuk memuat daftar akun pelamar & perusahaan yang perlu ditinjau di halaman **Admin Moderasi (`/admin/moderation` → tab `Moderasi Akun`)**.
- **Kebutuhan Frontend:**
  Tambahkan `GET /admin/users` dengan dukungan query filter opsional `q` (pencarian nama/email), `role` (`seeker` | `employer`), `status` (`active` | `disabled`), `page`, dan `limit`.
- **Contoh JSON Response yang Diharapkan (`200 OK`):**
  ```json
  {
    "data": [
      {
        "id": "9f8e7d6c-5b4a-4321-8765-1234567890ab",
        "email": "rekrutmen@karyadigital-contoh.id",
        "full_name": "CV Karya Digital",
        "role": "employer",
        "status": "active",
        "disabled_reason": null,
        "reports_count": 3,
        "last_activity_summary": "3 lowongan dilaporkan indikasi ghost-job (skor risiko 76/100)",
        "created_at": "2026-10-14T04:20:00Z",
        "updated_at": "2026-12-30T09:10:00Z"
      }
    ],
    "meta": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "total_pages": 1
    }
  }
  ```

---

## 2. Prioritas Rendah / Opsional (Enhancement Persisten Lintas Perangkat)

### 2.1 Bookmark (`Disimpan`) & Dismiss (`Dilewati`) Lowongan di `/seeker/jobs`
- **Catatan Saat Ini:** Status tab `Disimpan` dan `Dilewati` saat ini disimpan di state klien (`localStorage` via Zustand) sehingga belum tersinkron lintas perangkat.
- **Usulan Endpoint Opsional:**
  - `POST /me/saved-jobs/{jobId}` & `DELETE /me/saved-jobs/{jobId}`
  - `POST /me/dismissed-jobs/{jobId}` & `DELETE /me/dismissed-jobs/{jobId}`
  - Atau kembalikan flag boolean pada `RecommendationItem`:
    ```json
    {
      "is_saved": true,
      "is_dismissed": false
    }
    ```

### 2.2 Field `expected_salary` per Lamaran pada `POST /jobs/{id}/applications`
- **Catatan Saat Ini:** `ApplicationCreateRequest` hanya menerima `cv_id`, `cover_letter`, `draft_id`, dan `confirmed: true` (`additionalProperties: false`). Input manual **Ekspektasi Gaji** pada halaman Safe Autofill HITL (`/seeker/apply/:jobId`) belum ikut tersimpan spesifik per lamaran.
- **Usulan Penambahan Opsional pada `ApplicationCreateRequest` & `Application`:**
  ```json
  {
    "cv_id": "7f6e5d4c-3b2a-4c1d-9e8f-112233445566",
    "cover_letter": "Yth. Tim Rekrutmen...",
    "expected_salary": 15000000,
    "confirmed": true
  }
  ```

### 2.3 Unggah Logo Perusahaan (`POST /company/logo`) di `/hr/company`
- **Catatan Saat Ini:** Skema `Company` & `PUT /company` hanya menerima teks (`name`, `industry`, `location`, `description`). Pratinjau logo perusahaan saat ini disimpan sebagai Data URL di sisi klien.
- **Usulan Endpoint Opsional (`multipart/form-data`, field `file` maks 2 MB):**
  - `POST /company/logo` → mengembalikan URL logo dan menambahkan `logo_url` pada skema `Company`:
    ```json
    {
      "id": "55667788-99aa-4bbc-8dde-ff0011223344",
      "logo_url": "https://cdn.bridge.id/companies/55667788/logo.webp",
      "updated_at": "2027-01-01T14:00:00Z"
    }
    ```

---

## 3. Gap Integrasi Backend + AI Orchestrator (`/seeker/assistant` & `/internal/v1/*`)

> Catatan arsitektur: Frontend tidak memanggil AI Orchestrator (`orchestrator.openapi.yaml`) secara langsung—seluruh fitur AI dipanggil lewat Backend API (`backend.openapi.yaml`). Penyesuaian berikut perlu disepakati bersama antara tim Backend dan tim AI.

### 3.1 Endpoint Kuota AI Awal (`GET /assistant/quota`) & Sinkronisasi `quota` (Prioritas Sedang)
- **Kondisi Saat Ini:** Field `quota` hanya dikembalikan oleh `ChatResponse` (`POST /assistant/chat`). Belum ada endpoint untuk membaca sisa kuota harian saat pengguna baru membuka `/seeker/assistant`, dan `InterviewQuestionsResponse` / `InterviewFeedbackResponse` belum mengembalikan field `quota`.
- **Kebutuhan Frontend:** Tambahkan `GET /assistant/quota` serta sertakan objek `quota` yang sama pada respons `POST /assistant/interview/questions` dan `POST /assistant/interview/feedback`.
- **Contoh JSON Response yang Diharapkan (`200 OK`):**
  ```json
  {
    "limit": 20,
    "remaining": 12,
    "reset_at": "2027-01-01T17:00:00Z"
  }
  ```

### 3.2 Skor & Contoh Jawaban pada `POST /assistant/interview/feedback` (Prioritas Sedang)
- **Kondisi Saat Ini (`InterviewFeedbackResponse`):** Hanya mengembalikan `feedback`, `strengths`, `improvements`, `model_version`, dan `disclaimer`.
- **Kebutuhan Frontend:** Tab **Latihan Wawancara** menampilkan skor numerik `0–100` (`score`) dan contoh perbaikan jawaban (`stronger_example`).
- **Contoh JSON Response yang Diharapkan (`200 OK`):**
  ```json
  {
    "score": 78,
    "feedback": "Jawaban sudah menjelaskan peran teknis dengan baik, namun belum mencantumkan metrik dampak yang terukur.",
    "strengths": [
      "Menyebutkan teknologi spesifik yang digunakan secara relevan.",
      "Alur penjelasan sistematis dan mudah diikuti."
    ],
    "improvements": [
      "Tambahkan angka dampak (mis. penurunan latensi atau jumlah pengguna).",
      "Perjelas kontribusi pribadi dibanding kontribusi tim."
    ],
    "stronger_example": "Saat magang di TokoKita, saya merancang ulang query indeks PostgreSQL pada layanan checkout sehingga waktu respons turun 35% untuk 12.000 transaksi harian.",
    "model_version": "gemini-2.5-flash",
    "disclaimer": "Hasil Asisten AI dapat keliru dan tidak menjamin hasil seleksi.",
    "quota": {
      "limit": 20,
      "remaining": 11,
      "reset_at": "2027-01-01T17:00:00Z"
    }
  }
  ```

### 3.3 Skema Baku `result` Tugas Asinkron `POST /assistant/cv-analysis` → `GET /tasks/{id}` (Prioritas Sedang)
- **Kondisi Saat Ini (`TaskStatus.result`):** Masih bertipe `object` generik tanpa skema baku di `backend.openapi.yaml`.
- **Kebutuhan Frontend:** Tab **Analisis CV** (Split 2-Kolom + Radial Gauge + Filter Dimensi) membutuhkan struktur skor keseluruhan, 3 skor dimensi (`structure_score`, `completeness_score`, `relevance_score`), ringkasan, dan daftar saran terstruktur.
- **Contoh JSON `TaskStatus.result` yang Diharapkan (`status: "success"`):**
  ```json
  {
    "overall_score": 82,
    "structure_score": 85,
    "completeness_score": 78,
    "relevance_score": 84,
    "summary": "Struktur CV sudah rapi dan ramah ATS, namun beberapa pencapaian masih perlu bukti terukur.",
    "suggestions": [
      {
        "id": "sug_1",
        "category": "Relevansi",
        "priority": "high",
        "title": "Tambahkan metrik terukur pada pengalaman utama",
        "issue": "Deskripsi tugas masih bersifat umum tanpa indikator hasil.",
        "concrete_example": "Mengoptimalkan query PostgreSQL sehingga waktu muat laporan berkurang 40%."
      }
    ],
    "model_version": "gemini-2.5-flash",
    "disclaimer": "Hasil Asisten AI dapat keliru dan tidak menjamin hasil seleksi."
  }
  ```

### 3.4 Saran Pertanyaan Lanjutan (`follow_ups`) pada `POST /assistant/chat` (Prioritas Rendah / Opsional)
- **Kondisi Saat Ini (`ChatResponse`):** Mengembalikan `answer`, `model_version`, `disclaimer`, dan `quota`.
- **Kebutuhan Frontend (Opsional):** Jika ingin menampilkan chip pertanyaan lanjutan dinamis di bawah balasan AI pada Tab **Chat Karier**, tambahkan field opsional `follow_ups?: string[]`:
  ```json
  {
    "answer": "Untuk meningkatkan kesiapan posisi Backend Engineer, fokuskan 2 minggu pertama pada optimasi query PostgreSQL dan containerisasi Docker.",
    "follow_ups": [
      "Buatkan rencana belajar Docker 7 hari",
      "Contoh proyek mini PostgreSQL untuk portofolio"
    ],
    "model_version": "gemini-2.5-flash",
    "disclaimer": "Hasil Asisten AI dapat keliru dan tidak menjamin hasil seleksi.",
    "quota": {
      "limit": 20,
      "remaining": 10,
      "reset_at": "2027-01-01T17:00:00Z"
    }
  }
  ```
