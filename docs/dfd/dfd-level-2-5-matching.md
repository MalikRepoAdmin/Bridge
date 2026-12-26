# DFD Level 2: Proses 5.0 Matching dan Ranking

Mencocokkan kandidat dan lowongan, menilai tiap indikator, menghitung skor, dan mengurutkan hasil.

Ini adalah uraian proses 5.0 dari DFD Level 1. Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di Level 1.

```mermaid
flowchart LR
  P3(("3.0<br/>Kelola CV"))
  P5_1(("5.1<br/>Pilih Pasangan Kandidat dan Lowongan"))
  P4(("4.0<br/>Kelola Lowongan"))
  P6(("6.0<br/>Lamaran dan Seleksi"))
  E1["Pencari Kerja"]
  E2["Perusahaan / HR"]
  D2[("D2 Profil Pencari")]
  D4[("D4 CV")]
  D5[("D5 Lowongan")]
  D6[("D6 Lamaran")]
  P5_2(("5.2<br/>Nilai Tiap Indikator"))
  E4["LLM API"]
  P5_3(("5.3<br/>Hitung Skor Berbobot"))
  D7[("D7 Hasil Matching")]
  P5_4(("5.4<br/>Urutkan dan Sajikan Hasil"))
  P3 -->|"CV siap dicocokkan"| P5_1
  P4 -->|"lowongan terbit"| P5_1
  P6 -->|"lamaran baru"| P5_1
  E1 -->|"permintaan rekomendasi lowongan"| P5_1
  E2 -->|"permintaan peringkat kandidat"| P5_1
  D2 -->|"profil kandidat"| P5_1
  D4 -->|"data dan embedding CV"| P5_1
  D5 -->|"syarat dan embedding lowongan"| P5_1
  D6 -->|"daftar pelamar"| P5_1
  P5_1 -->|"pasangan kandidat dan lowongan"| P5_2
  D5 -->|"indikator seleksi"| P5_2
  P5_2 -->|"indikator dan data kandidat"| E4
  E4 -->|"nilai, alasan, dan bukti per indikator"| P5_2
  P5_2 -->|"nilai per indikator"| P5_3
  D5 -->|"bobot indikator"| P5_3
  P5_3 -->|"skor, rincian, dan informasi yang belum tersedia"| D7
  D7 -->|"hasil matching"| P5_4
  P5_4 -->|"rekomendasi lowongan"| E1
  P5_4 -->|"peringkat kandidat"| E2
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E2,E4 ent
  class P5_1,P5_2,P5_3,P5_4 proc
  class P3,P4,P6 ext
```

## Alur

1. Matching dapat dipicu empat hal: CV baru siap (dari 3.0), lowongan terbit (dari 4.0), lamaran baru (dari 6.0), atau permintaan langsung dari pencari kerja atau HR.
2. 5.1 membaca profil (D2), CV (D4), lowongan (D5), dan daftar pelamar (D6), lalu memilih pasangan yang layak dinilai.
3. 5.2 mengirim indikator dan data kandidat ke LLM. LLM mengembalikan nilai, alasan, dan bukti untuk tiap indikator.
4. 5.3 mengambil bobot dari D5, menghitung skor akhir di kode backend, lalu menyimpan skor, rincian, dan informasi yang belum tersedia ke D7.
5. 5.4 membaca D7, mengurutkan hasil, lalu mengirim rekomendasi lowongan ke pencari kerja dan peringkat kandidat ke HR.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 5.1 Pilih Pasangan Kandidat dan Lowongan | Memilih pasangan yang layak dinilai: lowongan terbuka, dan kandidat yang sudah melamar atau profilnya dapat dicari. |
| 5.2 Nilai Tiap Indikator | LLM menilai tiap indikator beserta alasan dan bukti. Data yang tidak ada ditandai kosong, bukan nol. |
| 5.3 Hitung Skor Berbobot | Backend (bukan LLM) menghitung skor berbobot dan mencatat informasi yang belum tersedia. |
| 5.4 Urutkan dan Sajikan Hasil | Mengurutkan hasil, lalu menyajikan rekomendasi lowongan ke pencari kerja dan peringkat kandidat ke HR. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 5.1 Pilih Pasangan Kandidat dan Lowongan | CV siap dicocokkan (dari 3.0 Kelola CV)<br>lowongan terbit (dari 4.0 Kelola Lowongan)<br>lamaran baru (dari 6.0 Lamaran dan Seleksi)<br>permintaan rekomendasi lowongan (dari Pencari Kerja)<br>permintaan peringkat kandidat (dari Perusahaan / HR)<br>profil kandidat (dari D2 Profil Pencari)<br>data dan embedding CV (dari D4 CV)<br>syarat dan embedding lowongan (dari D5 Lowongan)<br>daftar pelamar (dari D6 Lamaran) | pasangan kandidat dan lowongan (ke 5.2 Nilai Tiap Indikator) |
| 5.2 Nilai Tiap Indikator | pasangan kandidat dan lowongan (dari 5.1 Pilih Pasangan Kandidat dan Lowongan)<br>indikator seleksi (dari D5 Lowongan)<br>nilai, alasan, dan bukti per indikator (dari LLM API) | indikator dan data kandidat (ke LLM API)<br>nilai per indikator (ke 5.3 Hitung Skor Berbobot) |
| 5.3 Hitung Skor Berbobot | nilai per indikator (dari 5.2 Nilai Tiap Indikator)<br>bobot indikator (dari D5 Lowongan) | skor, rincian, dan informasi yang belum tersedia (ke D7 Hasil Matching) |
| 5.4 Urutkan dan Sajikan Hasil | hasil matching (dari D7 Hasil Matching) | rekomendasi lowongan (ke Pencari Kerja)<br>peringkat kandidat (ke Perusahaan / HR) |

## Entitas eksternal

- Pencari Kerja
- Perusahaan / HR
- LLM API

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D2 | Profil Pencari | seeker_profiles, educations, experiences, certifications, seeker_skills, skills |
| D4 | CV | cvs dan file CV di object storage |
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D6 | Lamaran | applications, application_status_history |
| D7 | Hasil Matching | match_results, match_criterion_scores |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | 3.0 Kelola CV | 5.1 Pilih Pasangan Kandidat dan Lowongan | CV siap dicocokkan |
| F2 | 4.0 Kelola Lowongan | 5.1 Pilih Pasangan Kandidat dan Lowongan | lowongan terbit |
| F3 | 6.0 Lamaran dan Seleksi | 5.1 Pilih Pasangan Kandidat dan Lowongan | lamaran baru |
| F4 | Pencari Kerja | 5.1 Pilih Pasangan Kandidat dan Lowongan | permintaan rekomendasi lowongan |
| F5 | Perusahaan / HR | 5.1 Pilih Pasangan Kandidat dan Lowongan | permintaan peringkat kandidat |
| F6 | D2 Profil Pencari | 5.1 Pilih Pasangan Kandidat dan Lowongan | profil kandidat |
| F7 | D4 CV | 5.1 Pilih Pasangan Kandidat dan Lowongan | data dan embedding CV |
| F8 | D5 Lowongan | 5.1 Pilih Pasangan Kandidat dan Lowongan | syarat dan embedding lowongan |
| F9 | D6 Lamaran | 5.1 Pilih Pasangan Kandidat dan Lowongan | daftar pelamar |
| F10 | 5.1 Pilih Pasangan Kandidat dan Lowongan | 5.2 Nilai Tiap Indikator | pasangan kandidat dan lowongan |
| F11 | D5 Lowongan | 5.2 Nilai Tiap Indikator | indikator seleksi |
| F12 | 5.2 Nilai Tiap Indikator | LLM API | indikator dan data kandidat |
| F13 | LLM API | 5.2 Nilai Tiap Indikator | nilai, alasan, dan bukti per indikator |
| F14 | 5.2 Nilai Tiap Indikator | 5.3 Hitung Skor Berbobot | nilai per indikator |
| F15 | D5 Lowongan | 5.3 Hitung Skor Berbobot | bobot indikator |
| F16 | 5.3 Hitung Skor Berbobot | D7 Hasil Matching | skor, rincian, dan informasi yang belum tersedia |
| F17 | D7 Hasil Matching | 5.4 Urutkan dan Sajikan Hasil | hasil matching |
| F18 | 5.4 Urutkan dan Sajikan Hasil | Pencari Kerja | rekomendasi lowongan |
| F19 | 5.4 Urutkan dan Sajikan Hasil | Perusahaan / HR | peringkat kandidat |

## Diurai di Level 3

| Sub-proses | File |
|---|---|
| 5.1 Pilih Pasangan Kandidat dan Lowongan | `dfd-level-3-5-1-pilih-pasangan.md` |
| 5.2 Nilai Tiap Indikator | `dfd-level-3-5-2-nilai-indikator.md` |
| 5.3 Hitung Skor Berbobot | `dfd-level-3-5-3-hitung-skor.md` |

## Aturan penting

- LLM hanya menilai indikator beserta bukti. Skor akhir dihitung di kode backend sehingga transparan dan bisa diaudit.
- Nilai kosong (belum ada data) berbeda dari nol, dan ditampilkan sebagai informasi yang belum tersedia.
- Kandidat yang belum melamar hanya dinilai jika profilnya dapat dicari.

## Keseimbangan dengan Level 1

Aliran yang masuk dan keluar dari proses 5.0 di Level 1 muncul semuanya di diagram ini sebagai aliran dari atau ke entitas, data store, atau proses lain.
