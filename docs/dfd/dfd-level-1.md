# DFD Level 1

Proses 0 pada Level 0 diurai menjadi 8 proses utama. Setiap proses diurai lagi di Level 2 (satu file per proses).

Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P1(("1.0<br/>Autentikasi Akun"))
  E2["Perusahaan / HR"]
  D1[("D1 Akun")]
  E3["Admin"]
  D8[("D8 Audit")]
  P2(("2.0<br/>Kelola Profil"))
  D2[("D2 Profil Pencari")]
  D3[("D3 Perusahaan")]
  P3(("3.0<br/>Kelola CV"))
  D4[("D4 CV")]
  E4["LLM API"]
  P5(("5.0<br/>Matching dan Ranking"))
  P4(("4.0<br/>Kelola Lowongan"))
  D5[("D5 Lowongan")]
  P6(("6.0<br/>Lamaran dan Seleksi"))
  D6[("D6 Lamaran")]
  D7[("D7 Hasil Matching")]
  P7(("7.0<br/>Asisten Karier"))
  P8(("8.0<br/>Analitik dan Audit"))
  E1 -->|"data registrasi dan persetujuan data pribadi<br/>kredensial login"| P1
  E2 -->|"data registrasi dan persetujuan data pribadi<br/>kredensial login"| P1
  D1 -->|"data email yang sudah terdaftar<br/>hash kata sandi dan peran"| P1
  P1 -->|"akun baru"| D1
  P1 -->|"konfirmasi registrasi<br/>token sesi"| E1
  P1 -->|"konfirmasi registrasi<br/>token sesi"| E2
  E3 -->|"kredensial login"| P1
  P1 -->|"token sesi"| E3
  P1 -->|"catatan login"| D8
  E1 -->|"data profil pencari<br/>pengaturan visibilitas dan persetujuan"| P2
  D2 -->|"profil tersimpan"| P2
  P2 -->|"profil pencari<br/>status is_searchable"| D2
  P2 -->|"tampilan profil pencari"| E1
  E2 -->|"data profil perusahaan"| P2
  D3 -->|"data perusahaan"| P2
  P2 -->|"profil perusahaan<br/>status verifikasi"| D3
  P2 -->|"tampilan profil perusahaan<br/>hasil verifikasi"| E2
  P2 -->|"berkas pengajuan verifikasi"| E3
  E3 -->|"keputusan verifikasi"| P2
  P2 -->|"catatan perubahan persetujuan"| D8
  E1 -->|"file CV atau permintaan CV builder<br/>koreksi dan persetujuan"| P3
  D2 -->|"data profil"| P3
  P3 -->|"file CV dan draf CV<br/>status parsing<br/>data CV final<br/>embedding CV"| D4
  P3 -->|"teks CV untuk diekstrak<br/>teks CV untuk embedding"| E4
  E4 -->|"data CV terstruktur<br/>vektor embedding"| P3
  P3 -->|"hasil ekstraksi untuk ditinjau"| E1
  P3 -->|"data profil dari CV"| D2
  P3 -->|"CV siap dicocokkan"| P5
  E2 -->|"kebutuhan posisi<br/>revisi, indikator, dan bobot<br/>permintaan publikasi"| P4
  P4 -->|"draf lowongan<br/>indikator dan bobot<br/>lowongan terpublikasi"| D5
  P4 -->|"kebutuhan posisi untuk dianalisis<br/>teks lowongan untuk embedding"| E4
  E4 -->|"deskripsi rapi dan usulan indikator<br/>vektor embedding lowongan"| P4
  P4 -->|"draf deskripsi lowongan<br/>konfirmasi publikasi"| E2
  D3 -->|"status verifikasi perusahaan"| P4
  D5 -->|"draf lowongan dan indikator"| P4
  P4 -->|"lowongan terbit"| P5
  P6 -->|"lamaran baru"| P5
  E1 -->|"permintaan rekomendasi lowongan"| P5
  E2 -->|"permintaan peringkat kandidat"| P5
  D2 -->|"profil kandidat"| P5
  D4 -->|"data dan embedding CV"| P5
  D5 -->|"syarat dan embedding lowongan<br/>indikator seleksi<br/>bobot indikator"| P5
  D6 -->|"daftar pelamar"| P5
  P5 -->|"indikator dan data kandidat"| E4
  E4 -->|"nilai, alasan, dan bukti per indikator"| P5
  P5 -->|"skor, rincian, dan informasi yang belum tersedia"| D7
  D7 -->|"hasil matching"| P5
  P5 -->|"rekomendasi lowongan"| E1
  P5 -->|"peringkat kandidat"| E2
  E1 -->|"permintaan surat lamaran<br/>lamaran yang disetujui<br/>permintaan status lamaran"| P6
  D4 -->|"data CV<br/>data CV pengguna<br/>CV pelamar"| P6
  D5 -->|"detail lowongan<br/>status lowongan<br/>pemilik lowongan"| P6
  P6 -->|"CV dan detail lowongan"| E4
  E4 -->|"draf surat lamaran"| P6
  P6 -->|"draf surat lamaran<br/>konfirmasi lamaran terkirim<br/>status dan saran tindak lanjut"| E1
  D6 -->|"data lamaran sebelumnya<br/>data lamaran<br/>status lamaran saat ini<br/>status dan riwayat"| P6
  P6 -->|"lamaran baru<br/>status dan riwayat"| D6
  E2 -->|"permintaan melihat pelamar<br/>keputusan seleksi"| P6
  D7 -->|"skor dan alasan"| P6
  P6 -->|"detail dan perbandingan kandidat<br/>konfirmasi perubahan status"| E2
  P6 -->|"catatan audit"| D8
  E1 -->|"permintaan analisis CV<br/>permintaan analisis skill gap<br/>pilihan posisi dan jawaban latihan<br/>pertanyaan karier"| P7
  D4 -->|"data CV"| P7
  P7 -->|"CV untuk dianalisis<br/>posisi dan jawaban pengguna<br/>pertanyaan dan konteks profil"| E4
  E4 -->|"hasil analisis CV<br/>pertanyaan dan umpan balik<br/>jawaban AI"| P7
  P7 -->|"saran perbaikan CV<br/>daftar skill gap dan saran belajar<br/>pertanyaan dan umpan balik wawancara<br/>jawaban dan saran karier"| E1
  D2 -->|"keterampilan pengguna<br/>profil pengguna"| P7
  D5 -->|"syarat keterampilan lowongan<br/>deskripsi posisi"| P7
  D7 -->|"rincian hasil matching"| P7
  D5 -->|"data lowongan"| P8
  D6 -->|"data lamaran"| P8
  D7 -->|"data skor"| P8
  E2 -->|"permintaan laporan rekrutmen"| P8
  P8 -->|"ringkasan analitik rekrutmen"| E2
  E3 -->|"permintaan log audit"| P8
  D8 -->|"data log audit"| P8
  P8 -->|"log audit"| E3
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E2,E3,E4 ent
  class P1,P2,P3,P5,P4,P6,P7,P8 ext
```

## Proses

| Proses | Penjelasan | Diurai di |
|---|---|---|
| 1.0 Autentikasi Akun | Registrasi, login, dan penerbitan token sesi berdasarkan peran. | `dfd-level-2-1-autentikasi.md` |
| 2.0 Kelola Profil | Profil pencari kerja dan perusahaan, verifikasi perusahaan oleh admin, serta pengaturan visibilitas profil. | `dfd-level-2-2-profil.md` |
| 3.0 Kelola CV | Unggah atau susun CV, ekstraksi isi oleh AI, peninjauan pengguna, dan pembuatan embedding. | `dfd-level-2-3-cv.md` |
| 4.0 Kelola Lowongan | Menyusun deskripsi lowongan, indikator seleksi, dan bobot, lalu mempublikasikannya. | `dfd-level-2-4-lowongan.md` |
| 5.0 Matching dan Ranking | Mencocokkan kandidat dan lowongan, menilai tiap indikator, menghitung skor, dan mengurutkan hasil. | `dfd-level-2-5-matching.md` |
| 6.0 Lamaran dan Seleksi | Surat lamaran, pengiriman lamaran, peninjauan kandidat oleh HR, perubahan status, dan pelacakan status. | `dfd-level-2-6-lamaran.md` |
| 7.0 Asisten Karier | Analisis kualitas CV, skill gap, latihan wawancara, dan tanya jawab karier. | `dfd-level-2-7-asisten-karier.md` |
| 8.0 Analitik dan Audit | Ringkasan analitik rekrutmen untuk HR dan log audit untuk admin. | `dfd-level-2-8-analitik-audit.md` |

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D1 | Akun | users |
| D2 | Profil Pencari | seeker_profiles, educations, experiences, certifications, seeker_skills, skills |
| D3 | Perusahaan | companies |
| D4 | CV | cvs dan file CV di object storage |
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D6 | Lamaran | applications, application_status_history |
| D7 | Hasil Matching | match_results, match_criterion_scores |
| D8 | Audit | audit_logs |

## Akses data store tiap proses

| Proses | Membaca | Menulis |
|---|---|---|
| 1.0 Autentikasi Akun | D1 | D1, D8 |
| 2.0 Kelola Profil | D2, D3 | D2, D3, D8 |
| 3.0 Kelola CV | D2 | D2, D4 |
| 4.0 Kelola Lowongan | D3, D5 | D5 |
| 5.0 Matching dan Ranking | D2, D4, D5, D6, D7 | D7 |
| 6.0 Lamaran dan Seleksi | D4, D5, D6, D7 | D6, D8 |
| 7.0 Asisten Karier | D2, D4, D5, D7 | - |
| 8.0 Analitik dan Audit | D5, D6, D7, D8 | - |

## Aliran antar proses

| Dari | Ke | Data |
|---|---|---|
| 3.0 Kelola CV | 5.0 Matching dan Ranking | CV siap dicocokkan |
| 4.0 Kelola Lowongan | 5.0 Matching dan Ranking | lowongan terbit |
| 6.0 Lamaran dan Seleksi | 5.0 Matching dan Ranking | lamaran baru |

Proses lain saling berbagi data lewat data store, bukan lewat aliran langsung.

## Aliran data lengkap

| Dari | Ke | Data |
|---|---|---|
| Pencari Kerja | 1.0 Autentikasi Akun | data registrasi dan persetujuan data pribadi |
| Perusahaan / HR | 1.0 Autentikasi Akun | data registrasi dan persetujuan data pribadi |
| D1 Akun | 1.0 Autentikasi Akun | data email yang sudah terdaftar |
| 1.0 Autentikasi Akun | D1 Akun | akun baru |
| 1.0 Autentikasi Akun | Pencari Kerja | konfirmasi registrasi |
| 1.0 Autentikasi Akun | Perusahaan / HR | konfirmasi registrasi |
| Pencari Kerja | 1.0 Autentikasi Akun | kredensial login |
| Perusahaan / HR | 1.0 Autentikasi Akun | kredensial login |
| Admin | 1.0 Autentikasi Akun | kredensial login |
| D1 Akun | 1.0 Autentikasi Akun | hash kata sandi dan peran |
| 1.0 Autentikasi Akun | Pencari Kerja | token sesi |
| 1.0 Autentikasi Akun | Perusahaan / HR | token sesi |
| 1.0 Autentikasi Akun | Admin | token sesi |
| 1.0 Autentikasi Akun | D8 Audit | catatan login |
| Pencari Kerja | 2.0 Kelola Profil | data profil pencari |
| D2 Profil Pencari | 2.0 Kelola Profil | profil tersimpan |
| 2.0 Kelola Profil | D2 Profil Pencari | profil pencari |
| 2.0 Kelola Profil | Pencari Kerja | tampilan profil pencari |
| Perusahaan / HR | 2.0 Kelola Profil | data profil perusahaan |
| D3 Perusahaan | 2.0 Kelola Profil | data perusahaan |
| 2.0 Kelola Profil | D3 Perusahaan | profil perusahaan |
| 2.0 Kelola Profil | Perusahaan / HR | tampilan profil perusahaan |
| 2.0 Kelola Profil | Admin | berkas pengajuan verifikasi |
| Admin | 2.0 Kelola Profil | keputusan verifikasi |
| 2.0 Kelola Profil | D3 Perusahaan | status verifikasi |
| 2.0 Kelola Profil | Perusahaan / HR | hasil verifikasi |
| Pencari Kerja | 2.0 Kelola Profil | pengaturan visibilitas dan persetujuan |
| 2.0 Kelola Profil | D2 Profil Pencari | status is_searchable |
| 2.0 Kelola Profil | D8 Audit | catatan perubahan persetujuan |
| Pencari Kerja | 3.0 Kelola CV | file CV atau permintaan CV builder |
| D2 Profil Pencari | 3.0 Kelola CV | data profil |
| 3.0 Kelola CV | D4 CV | file CV dan draf CV |
| 3.0 Kelola CV | LLM API | teks CV untuk diekstrak |
| LLM API | 3.0 Kelola CV | data CV terstruktur |
| 3.0 Kelola CV | D4 CV | status parsing |
| 3.0 Kelola CV | Pencari Kerja | hasil ekstraksi untuk ditinjau |
| Pencari Kerja | 3.0 Kelola CV | koreksi dan persetujuan |
| 3.0 Kelola CV | D4 CV | data CV final |
| 3.0 Kelola CV | D2 Profil Pencari | data profil dari CV |
| 3.0 Kelola CV | LLM API | teks CV untuk embedding |
| LLM API | 3.0 Kelola CV | vektor embedding |
| 3.0 Kelola CV | D4 CV | embedding CV |
| 3.0 Kelola CV | 5.0 Matching dan Ranking | CV siap dicocokkan |
| Perusahaan / HR | 4.0 Kelola Lowongan | kebutuhan posisi |
| 4.0 Kelola Lowongan | D5 Lowongan | draf lowongan |
| 4.0 Kelola Lowongan | LLM API | kebutuhan posisi untuk dianalisis |
| LLM API | 4.0 Kelola Lowongan | deskripsi rapi dan usulan indikator |
| 4.0 Kelola Lowongan | Perusahaan / HR | draf deskripsi lowongan |
| Perusahaan / HR | 4.0 Kelola Lowongan | revisi, indikator, dan bobot |
| 4.0 Kelola Lowongan | D5 Lowongan | indikator dan bobot |
| Perusahaan / HR | 4.0 Kelola Lowongan | permintaan publikasi |
| D3 Perusahaan | 4.0 Kelola Lowongan | status verifikasi perusahaan |
| D5 Lowongan | 4.0 Kelola Lowongan | draf lowongan dan indikator |
| 4.0 Kelola Lowongan | LLM API | teks lowongan untuk embedding |
| LLM API | 4.0 Kelola Lowongan | vektor embedding lowongan |
| 4.0 Kelola Lowongan | D5 Lowongan | lowongan terpublikasi |
| 4.0 Kelola Lowongan | Perusahaan / HR | konfirmasi publikasi |
| 4.0 Kelola Lowongan | 5.0 Matching dan Ranking | lowongan terbit |
| 6.0 Lamaran dan Seleksi | 5.0 Matching dan Ranking | lamaran baru |
| Pencari Kerja | 5.0 Matching dan Ranking | permintaan rekomendasi lowongan |
| Perusahaan / HR | 5.0 Matching dan Ranking | permintaan peringkat kandidat |
| D2 Profil Pencari | 5.0 Matching dan Ranking | profil kandidat |
| D4 CV | 5.0 Matching dan Ranking | data dan embedding CV |
| D5 Lowongan | 5.0 Matching dan Ranking | syarat dan embedding lowongan |
| D6 Lamaran | 5.0 Matching dan Ranking | daftar pelamar |
| D5 Lowongan | 5.0 Matching dan Ranking | indikator seleksi |
| 5.0 Matching dan Ranking | LLM API | indikator dan data kandidat |
| LLM API | 5.0 Matching dan Ranking | nilai, alasan, dan bukti per indikator |
| D5 Lowongan | 5.0 Matching dan Ranking | bobot indikator |
| 5.0 Matching dan Ranking | D7 Hasil Matching | skor, rincian, dan informasi yang belum tersedia |
| D7 Hasil Matching | 5.0 Matching dan Ranking | hasil matching |
| 5.0 Matching dan Ranking | Pencari Kerja | rekomendasi lowongan |
| 5.0 Matching dan Ranking | Perusahaan / HR | peringkat kandidat |
| Pencari Kerja | 6.0 Lamaran dan Seleksi | permintaan surat lamaran |
| D4 CV | 6.0 Lamaran dan Seleksi | data CV |
| D5 Lowongan | 6.0 Lamaran dan Seleksi | detail lowongan |
| 6.0 Lamaran dan Seleksi | LLM API | CV dan detail lowongan |
| LLM API | 6.0 Lamaran dan Seleksi | draf surat lamaran |
| 6.0 Lamaran dan Seleksi | Pencari Kerja | draf surat lamaran |
| Pencari Kerja | 6.0 Lamaran dan Seleksi | lamaran yang disetujui |
| D6 Lamaran | 6.0 Lamaran dan Seleksi | data lamaran sebelumnya |
| 6.0 Lamaran dan Seleksi | D6 Lamaran | lamaran baru |
| 6.0 Lamaran dan Seleksi | Pencari Kerja | konfirmasi lamaran terkirim |
| D5 Lowongan | 6.0 Lamaran dan Seleksi | status lowongan |
| D4 CV | 6.0 Lamaran dan Seleksi | data CV pengguna |
| Perusahaan / HR | 6.0 Lamaran dan Seleksi | permintaan melihat pelamar |
| D6 Lamaran | 6.0 Lamaran dan Seleksi | data lamaran |
| D7 Hasil Matching | 6.0 Lamaran dan Seleksi | skor dan alasan |
| D4 CV | 6.0 Lamaran dan Seleksi | CV pelamar |
| 6.0 Lamaran dan Seleksi | Perusahaan / HR | detail dan perbandingan kandidat |
| Perusahaan / HR | 6.0 Lamaran dan Seleksi | keputusan seleksi |
| 6.0 Lamaran dan Seleksi | D6 Lamaran | status dan riwayat |
| 6.0 Lamaran dan Seleksi | D8 Audit | catatan audit |
| D6 Lamaran | 6.0 Lamaran dan Seleksi | status lamaran saat ini |
| D5 Lowongan | 6.0 Lamaran dan Seleksi | pemilik lowongan |
| 6.0 Lamaran dan Seleksi | Perusahaan / HR | konfirmasi perubahan status |
| Pencari Kerja | 6.0 Lamaran dan Seleksi | permintaan status lamaran |
| D6 Lamaran | 6.0 Lamaran dan Seleksi | status dan riwayat |
| 6.0 Lamaran dan Seleksi | Pencari Kerja | status dan saran tindak lanjut |
| Pencari Kerja | 7.0 Asisten Karier | permintaan analisis CV |
| D4 CV | 7.0 Asisten Karier | data CV |
| 7.0 Asisten Karier | LLM API | CV untuk dianalisis |
| LLM API | 7.0 Asisten Karier | hasil analisis CV |
| 7.0 Asisten Karier | Pencari Kerja | saran perbaikan CV |
| Pencari Kerja | 7.0 Asisten Karier | permintaan analisis skill gap |
| D2 Profil Pencari | 7.0 Asisten Karier | keterampilan pengguna |
| D5 Lowongan | 7.0 Asisten Karier | syarat keterampilan lowongan |
| D7 Hasil Matching | 7.0 Asisten Karier | rincian hasil matching |
| 7.0 Asisten Karier | Pencari Kerja | daftar skill gap dan saran belajar |
| Pencari Kerja | 7.0 Asisten Karier | pilihan posisi dan jawaban latihan |
| D5 Lowongan | 7.0 Asisten Karier | deskripsi posisi |
| 7.0 Asisten Karier | LLM API | posisi dan jawaban pengguna |
| LLM API | 7.0 Asisten Karier | pertanyaan dan umpan balik |
| 7.0 Asisten Karier | Pencari Kerja | pertanyaan dan umpan balik wawancara |
| Pencari Kerja | 7.0 Asisten Karier | pertanyaan karier |
| D2 Profil Pencari | 7.0 Asisten Karier | profil pengguna |
| 7.0 Asisten Karier | LLM API | pertanyaan dan konteks profil |
| LLM API | 7.0 Asisten Karier | jawaban AI |
| 7.0 Asisten Karier | Pencari Kerja | jawaban dan saran karier |
| D5 Lowongan | 8.0 Analitik dan Audit | data lowongan |
| D6 Lamaran | 8.0 Analitik dan Audit | data lamaran |
| D7 Hasil Matching | 8.0 Analitik dan Audit | data skor |
| Perusahaan / HR | 8.0 Analitik dan Audit | permintaan laporan rekrutmen |
| 8.0 Analitik dan Audit | Perusahaan / HR | ringkasan analitik rekrutmen |
| Admin | 8.0 Analitik dan Audit | permintaan log audit |
| D8 Audit | 8.0 Analitik dan Audit | data log audit |
| 8.0 Analitik dan Audit | Admin | log audit |

## Keseimbangan

- Aliran dari dan ke entitas eksternal sama dengan Level 0.
- Setiap aliran proses di tabel ini muncul lagi sebagai aliran ke atau dari sub-proses di Level 2 miliknya.
