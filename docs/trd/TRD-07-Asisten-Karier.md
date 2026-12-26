# TRD-07: Asisten Karier (DFD 7.0)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Asisten Karier |
| Modul SRS | `core/assistant` · Paket: `packages/core/assistant` |
| Proses DFD | 7.0 Asisten Karier (`dfd-level-2-7-asisten-karier.md`) |
| Role utama | `backend-api` (skill gap deterministik, kuota, orkestrasi) |
| Role pendukung | `backend-ai` (LLM: analisis CV, wawancara, tanya jawab), `frontend` (UI asisten, penafian, status async) |
| Tabel DB | Tidak memiliki tabel sendiri (membaca `cvs`, `seeker_skills`, `job_skills`, `match_criterion_scores`, `skills`) |
| Job antrean | `analyze_cv` |
| Kebutuhan | FR-AST-01..07; NFR-AI-01..09; NFR-SEC-05, 11; NFR-PRV-08; AC terkait |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

Menyediakan empat layanan asisten karier untuk pencari kerja:

1. **Analisis kualitas CV** (LLM, async `analyze_cv`) — FR-AST-01.
2. **Analisis skill gap** — **deterministik di kode `backend-api`, bukan LLM** (membandingkan data `seeker_skills` dengan syarat lowongan) — FR-AST-02.
3. **Latihan wawancara** (pertanyaan & umpan balik via LLM) — FR-AST-03.
4. **Tanya jawab karier** dengan konteks profil via LLM — FR-AST-04.

Ditambah: kuota 20 permintaan AI per pengguna per hari (FR-AST-05), penafian wajib (FR-AST-06), dan **tidak menyimpan riwayat percakapan/sesi latihan** (FR-AST-07, keputusan O-05). Tabel `agent_conversations` dari skeleton Laravel **tidak dibuat/dipakai** di `backend-ai`.

---

## 2. Daftar kebutuhan (SRS §4.7)

| ID | Ringkasan | Prioritas | Fase |
|---|---|---|---|
| FR-AST-01 | Analisis struktur, kelengkapan, relevansi CV dengan LLM + saran perbaikan | Penting | 5 |
| FR-AST-02 | Daftar keterampilan belum dipenuhi terhadap lowongan tujuan + saran belajar; **perbandingan data, bukan LLM** | Penting | 5 |
| FR-AST-03 | Latihan wawancara: pertanyaan sesuai posisi + umpan balik jawaban | Penting | 5 |
| FR-AST-04 | Tanya jawab karier memakai konteks profil pengguna | Penting | 5 |
| FR-AST-05 | Batasi permintaan AI per pengguna per hari (20) | Wajib | 5 |
| FR-AST-06 | Tampilkan penafian jawaban AI dapat keliru & tidak menjamin hasil seleksi | Wajib | 5 |
| FR-AST-07 | Tidak menyimpan riwayat percakapan/sesi latihan secara bawaan (O-05) | Wajib | 5 |

---

## 3. Desain fungsional per fitur

### 3.1 Analisis kualitas CV (FR-AST-01) — async `analyze_cv`
- Endpoint: `POST /api/v1/assistant/cv-analysis` body `{ cv_id }` → `202 { task_id }`.
- Validasi: `cv_id` milik seeker, `parse_status='success'`, belum dihapus.
- Worker `analyze_cv` memanggil `backend-ai` `POST /internal/v1/assistant/cv-analysis` dengan teks CV (sanitasi atribut dilindungi) + skema keluaran (`strengths[]`, `gaps[]`, `suggestions[]`, `score?`, `model_version`).
- Hasil dikembalikan via status task / response task; **tidak disimpan permanen** (atau disimpan sebagai hasil sementara yang dapat dilihat pengguna; tidak menambah tabel riwayat percakapan). Tampilkan label AI + penafian (FR-AST-06).

### 3.2 Analisis skill gap (FR-AST-02) — **murni kode `backend-api`**
Endpoint sinkron: `POST /api/v1/assistant/skill-gap` body `{ job_id }` (pencari kerja terautentikasi).

**Sumber data:**
- D2 Profil: `seeker_skills` (`skill_id`, `level` 1–5 nullable, `years` nullable), `skills` (`id`, `name`, `category`, `learning_resources` — lihat catatan skema di bawah).
- D5 Lowongan: `job_skills` (`skill_id`, `is_required`, `min_level` nullable), `jobs.status` (boleh lowongan `open` atau lowongan yang sedang dilihat).
- Opsional D7: `match_criterion_scores` terkait indikator tipe `skill` untuk konteks/bukti (bukan penentu gap skill terstruktur).

**Algoritma deterministik (tanpa LLM):**

```ts
function computeSkillGap(seekerSkills: Map<string, {level: number|null, years: number|null}>,
                         jobSkills: Array<{skill_id: string, name: string, is_required: boolean, min_level: number|null}>) {
  const gaps = [];
  for (const js of jobSkills) {
    const s = seekerSkills.get(js.skill_id);
    if (!s) {
      gaps.push({ skill_id: js.skill_id, name: js.name, gap_type: 'missing',
                  is_required: js.is_required, min_level: js.min_level, user_level: null });
    } else if (js.min_level !== null && s.level !== null && s.level < js.min_level) {
      gaps.push({ skill_id: js.skill_id, name: js.name, gap_type: 'level_below_min',
                  is_required: js.is_required, min_level: js.min_level, user_level: s.level });
    } else if (js.min_level !== null && s.level === null) {
      gaps.push({ skill_id: js.skill_id, name: js.name, gap_type: 'level_unknown',
                  is_required: js.is_required, min_level: js.min_level, user_level: null });
    }
  }
  // Urutkan: wajib dulu, lalu min_level lebih tinggi
  gaps.sort((a, b) => Number(b.is_required) - Number(a.is_required) || (b.min_level ?? 0) - (a.min_level ?? 0));
  return gaps;
}
```

- Hasil tiap gap disertai **saran belajar**. Sumber saran belajar diambil dari data (bukan diarang LLM):
  - Tambahan kolom/skema `skills.learning_resources jsonb` (mis. `[{title, url, type}]`) yang dikelola admin di katalog skill (TRD-02), atau konfigurasi templat kategori skill (`packages/core/assistant/config/learning-resources.ts`) sebagai fallback.
  - Bila `learning_resources` kosong → kembalikan saran generik deterministik (mis. `"Pelajari dasar {skill} dan bangun portofolio"`).
- Response: `{ job_id, gaps: [{skill_id, name, gap_type, is_required, min_level, user_level, learning_suggestions[]}], summary: {total_required, missing_required, matched} }`.
- **Tidak** memanggil `backend-ai`; tidak mengubah profil/skor kandidat (FR-CLM-06/Fairness); pengguna dapat menambah skill ke profil via TRD-02.

### 3.3 Latihan wawancara (FR-AST-03)
- `POST /api/v1/assistant/interview/questions` body `{ job_id?, position_title?, count? }` → memanggil `backend-ai` `POST /internal/v1/assistant/interview/questions` dengan konteks deskripsi lowongan/detail posisi (bila `job_id`, ambil dari modul `jobs`); mengembalikan `{ questions: string[], model_version }`.
- `POST /api/v1/assistant/interview/feedback` body `{ job_id?, position_title?, question, answer }` → `backend-ai` `POST /internal/v1/assistant/interview/feedback` → `{ feedback, strengths[], improvements[], model_version }`.
- Sinkron dengan timeout wajar (mis. 20 dtk); rate-limited kuota; **tidak menyimpan pertanyaan/jawaban/feedback** (FR-AST-07) — hanya hitung kuota dan metrik token tanpa isi.

### 3.4 Tanya jawab karier (FR-AST-04)
- `POST /api/v1/assistant/chat` body `{ message, context? }` → `backend-api` menyusun konteks profil tersanitasi (profil, skill, ringkasan CV disetujui; tanpa atribut dilindungi) lalu memanggil `backend-ai` `POST /internal/v1/assistant/chat` → `{ answer, model_version }`.
- **Stateless & tidak menyimpan riwayat** (FR-AST-07, O-05): tidak ada tabel chat, tidak ada `agent_conversations`, tidak ada penyimpanan pesan di log (NFR-SEC-11). Frontend boleh menampilkan riwayat sementara di memori sesi browser, tidak dikirim ulang tersimpan.
- Penafian (FR-AST-06) selalu disertakan di response `disclaimer` dan ditampilkan UI.

### 3.5 Kuota AI & penafian (FR-AST-05, 06)
- Kuota: 20 permintaan AI asisten per pengguna per hari (Lampiran B). Implementasi: Redis counter `ai_quota:{userId}:{YYYY-MM-DD}` dengan `INCR` + `EXPIRE` hingga akhir hari (atau `EXPIREAT` tengah malam UTC+7), dicek sebelum memanggil `backend-ai` pada endpoint: `cv-analysis`, `interview/questions`, `interview/feedback`, `chat` (skill gap **tidak** dihitung kuota karena bukan AI).
- Jika habis: `429 RATE_LIMITED` dengan `error.details.reset_at` (ISO 8601) dan pesan jelas (SRS §8.4).
- Penafian teks baku (dari konfigurasi): *"Jawaban AI dapat keliru dan tidak menjamin hasil seleksi."* Disertakan di response semua fitur asisten AI dan ditampilkan di UI.

### 3.6 Enam kategori tugas AI & `model_version`
Semua panggilan ke `backend-ai` menyimpan/mengembalikan `model_version` (NFR-AI-01); `backend-api` meneruskan `model_version` ke response/UI/log; tidak ada skor akhir yang ditentukan LLM di modul ini (NFR-AI-05).

---

## 4. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| POST | `/assistant/cv-analysis` | seeker | Analisis kualitas CV via AI → `202 {task_id}` | FR-AST-01 |
| POST | `/assistant/skill-gap` | seeker | Analisis skill gap deterministik `{job_id}` | FR-AST-02 |
| POST | `/assistant/interview/questions` | seeker | Pertanyaan wawancara AI | FR-AST-03 |
| POST | `/assistant/interview/feedback` | seeker | Umpan balik jawaban AI | FR-AST-03 |
| POST | `/assistant/chat` | seeker | Tanya jawab karier dengan konteks profil | FR-AST-04 |

Semua endpoint mengembalikan `disclaimer` (FR-AST-06), kecuali skill gap (tetap boleh menyertakan catatan non-AI). Endpoint AI memeriksa kuota (FR-AST-05).

---

## 5. Keamanan, privasi, observabilitas

- Otorisasi: hanya `seeker` aktif untuk profilnya; `job_id` boleh lowongan `open` (untuk skill gap/wawancara) atau lowongan yang terkait lamaran pengguna.
- Sanitasi atribut dilindungi sebelum mengirim teks ke LLM (FR-MAT-17).
- Tidak ada penyimpanan riwayat percakapan/jawaban/latihan (FR-AST-07, O-05); log tidak memuat isi pesan/jawaban (NFR-SEC-11).
- Kuota & biaya dipantau per pengguna (NFR-AI-08, NFR-OBS-02); catat token & `model_version` (tanpa konten).
- Prompt berversi di `packages/ai` (NFR-AI-01, NFR-PEM-05).

---

## 6. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-AST-01 | API & logika skill gap deterministik + katalog saran belajar (kolom `skills.learning_resources`/config) | backend-api | frontend | 5 | TRD-02, TRD-04 | FR-AST-02 teruji unit; tidak ada panggilan LLM; daftar gap akurat |
| T-AST-02 | API `POST /assistant/cv-analysis` + worker `analyze_cv` + integrasi `backend-ai` | backend-api | backend-ai | 5 | T-ARC-06, T-AI-06 | Async 202; hasil sesuai skema; label AI & penafian |
| T-AST-03 | API latihan wawancara (`questions`, `feedback`) + integrasi `backend-ai` | backend-api | backend-ai | 5 | T-AI-07 | Sinkron dengan timeout; tidak menyimpan riwayat |
| T-AST-04 | API `POST /assistant/chat` (konteks profil tersanitasi) + penafian + stateless | backend-api | backend-ai | 5 | T-AI-07, TRD-02 | Tidak ada tabel/penyimpanan riwayat; disclaimer ada |
| T-AST-05 | Kuota AI harian 20/user/hari (Redis) + error 429 + `reset_at` | backend-api | - | 5 | T-ARC-03 | FR-AST-05 teruji; skill gap tidak memakai kuota |
| T-AST-06 | UI asisten karier: skill gap, analisis CV, wawancara, chat, penafian & status kuota | frontend | backend-api | 5 | T-AST-01..05 | Penafian tampil; tidak ada riwayat persisten |

---

## 7. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-AST-01 | T-AST-02, T-AST-06 |
| FR-AST-02 | T-AST-01, T-AST-06 |
| FR-AST-03 | T-AST-03, T-AST-06 |
| FR-AST-04 | T-AST-04, T-AST-06 |
| FR-AST-05 | T-AST-05, T-AST-06 |
| FR-AST-06 | T-AST-02, T-AST-03, T-AST-04, T-AST-06 |
| FR-AST-07 | T-AST-03, T-AST-04 (O-05) |
| NFR-AI-01..09; NFR-SEC-05, 11 | T-AST-02, T-AST-03, T-AST-04, T-AST-05 |
