# DFD Level 3: Proses 5.3 Hitung Skor Berbobot

Backend (bukan LLM) menghitung skor berbobot dan mencatat informasi yang belum tersedia.

Ini adalah uraian proses 5.3 dari DFD Level 2 (bagian dari 5.0 Matching dan Ranking). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  P5_2(("5.2<br/>Nilai Tiap Indikator"))
  P5_3_1(("5.3.1<br/>Cek Syarat Wajib"))
  D5[("D5 Lowongan")]
  P5_3_2(("5.3.2<br/>Tangani Nilai Kosong"))
  P5_3_5(("5.3.5<br/>Jumlahkan Skor Total"))
  P5_3_3(("5.3.3<br/>Normalisasi Nilai"))
  P5_3_6(("5.3.6<br/>Simpan Hasil dan Rincian"))
  P5_3_4(("5.3.4<br/>Kalikan Bobot"))
  D7[("D7 Hasil Matching")]
  P5_2 -->|"nilai per indikator"| P5_3_1
  D5 -->|"bobot indikator"| P5_3_1
  P5_3_1 -->|"nilai per indikator"| P5_3_2
  P5_3_1 -->|"status syarat wajib"| P5_3_5
  P5_3_2 -->|"nilai dengan penanda kosong"| P5_3_3
  P5_3_2 -->|"daftar informasi yang belum tersedia"| P5_3_6
  P5_3_3 -->|"nilai ternormalisasi"| P5_3_4
  D5 -->|"bobot indikator"| P5_3_4
  P5_3_4 -->|"skor per indikator dan bobot terisi"| P5_3_5
  P5_3_4 -->|"rincian skor per indikator"| P5_3_6
  P5_3_5 -->|"skor total dan status syarat wajib"| P5_3_6
  P5_3_6 -->|"skor, rincian, dan informasi yang belum tersedia"| D7
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class P5_3_1,P5_3_2,P5_3_5,P5_3_3,P5_3_6,P5_3_4 proc
  class P5_2 ext
```

## Alur

1. 5.3.1 menerima nilai per indikator dan memeriksa indikator wajib.
2. 5.3.2 memisahkan indikator kosong dan mencatatnya sebagai informasi belum tersedia.
3. 5.3.3 menyamakan skala nilai, lalu 5.3.4 mengalikannya dengan bobot dari D5.
4. 5.3.5 menjumlahkan skor berbobot menjadi skor total.
5. 5.3.6 menyimpan skor total, rincian per indikator, dan daftar informasi yang belum tersedia ke D7.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 5.3.1 Cek Syarat Wajib | Memeriksa apakah indikator wajib terpenuhi. |
| 5.3.2 Tangani Nilai Kosong | Memisahkan indikator yang nilainya kosong. |
| 5.3.3 Normalisasi Nilai | Menyamakan semua nilai ke skala 0 sampai 100. |
| 5.3.4 Kalikan Bobot | Mengalikan nilai dengan bobot tiap indikator. |
| 5.3.5 Jumlahkan Skor Total | Menjumlahkan skor berbobot menjadi skor total. |
| 5.3.6 Simpan Hasil dan Rincian | Menyimpan skor total dan rincian ke hasil matching. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 5.3.1 Cek Syarat Wajib | nilai per indikator (dari 5.2 Nilai Tiap Indikator)<br>bobot indikator (dari D5 Lowongan) | nilai per indikator (ke 5.3.2 Tangani Nilai Kosong)<br>status syarat wajib (ke 5.3.5 Jumlahkan Skor Total) |
| 5.3.2 Tangani Nilai Kosong | nilai per indikator (dari 5.3.1 Cek Syarat Wajib) | nilai dengan penanda kosong (ke 5.3.3 Normalisasi Nilai)<br>daftar informasi yang belum tersedia (ke 5.3.6 Simpan Hasil dan Rincian) |
| 5.3.3 Normalisasi Nilai | nilai dengan penanda kosong (dari 5.3.2 Tangani Nilai Kosong) | nilai ternormalisasi (ke 5.3.4 Kalikan Bobot) |
| 5.3.4 Kalikan Bobot | nilai ternormalisasi (dari 5.3.3 Normalisasi Nilai)<br>bobot indikator (dari D5 Lowongan) | skor per indikator dan bobot terisi (ke 5.3.5 Jumlahkan Skor Total)<br>rincian skor per indikator (ke 5.3.6 Simpan Hasil dan Rincian) |
| 5.3.5 Jumlahkan Skor Total | status syarat wajib (dari 5.3.1 Cek Syarat Wajib)<br>skor per indikator dan bobot terisi (dari 5.3.4 Kalikan Bobot) | skor total dan status syarat wajib (ke 5.3.6 Simpan Hasil dan Rincian) |
| 5.3.6 Simpan Hasil dan Rincian | daftar informasi yang belum tersedia (dari 5.3.2 Tangani Nilai Kosong)<br>rincian skor per indikator (dari 5.3.4 Kalikan Bobot)<br>skor total dan status syarat wajib (dari 5.3.5 Jumlahkan Skor Total) | skor, rincian, dan informasi yang belum tersedia (ke D7 Hasil Matching) |

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D7 | Hasil Matching | match_results, match_criterion_scores |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | 5.2 Nilai Tiap Indikator | 5.3.1 Cek Syarat Wajib | nilai per indikator |
| F2 | D5 Lowongan | 5.3.1 Cek Syarat Wajib | bobot indikator |
| F3 | 5.3.1 Cek Syarat Wajib | 5.3.2 Tangani Nilai Kosong | nilai per indikator |
| F4 | 5.3.1 Cek Syarat Wajib | 5.3.5 Jumlahkan Skor Total | status syarat wajib |
| F5 | 5.3.2 Tangani Nilai Kosong | 5.3.3 Normalisasi Nilai | nilai dengan penanda kosong |
| F6 | 5.3.2 Tangani Nilai Kosong | 5.3.6 Simpan Hasil dan Rincian | daftar informasi yang belum tersedia |
| F7 | 5.3.3 Normalisasi Nilai | 5.3.4 Kalikan Bobot | nilai ternormalisasi |
| F8 | D5 Lowongan | 5.3.4 Kalikan Bobot | bobot indikator |
| F9 | 5.3.4 Kalikan Bobot | 5.3.5 Jumlahkan Skor Total | skor per indikator dan bobot terisi |
| F10 | 5.3.4 Kalikan Bobot | 5.3.6 Simpan Hasil dan Rincian | rincian skor per indikator |
| F11 | 5.3.5 Jumlahkan Skor Total | 5.3.6 Simpan Hasil dan Rincian | skor total dan status syarat wajib |
| F12 | 5.3.6 Simpan Hasil dan Rincian | D7 Hasil Matching | skor, rincian, dan informasi yang belum tersedia |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 5.3.1 Cek Syarat Wajib

```text
untuk tiap indikator wajib:
  jika nilai null -> belum diketahui
  jika nilai >= ambang (mis. 50) -> terpenuhi, selain itu tidak terpenuhi
status_wajib = semua terpenuhi | ada tidak terpenuhi | ada belum diketahui
```

### 5.3.2 Tangani Nilai Kosong

```text
kosong = indikator yang nilainya null
daftar_belum_tersedia = kosong
teruskan nilai (null tetap null) ke 5.3.3; kirim daftar ke 5.3.6
```

### 5.3.3 Normalisasi Nilai

```text
untuk tiap nilai tidak kosong:
  skor = nilai / skala_maksimum * 100
nilai null tetap null
```

### 5.3.4 Kalikan Bobot

```text
untuk tiap indikator yang tidak kosong:
  skor_berbobot = skor * bobot / 100
bobot_terisi = jumlah bobot indikator yang tidak kosong
kirim ke 5.3.5; kirim rincian ke 5.3.6
```

### 5.3.5 Jumlahkan Skor Total

```text
jika bobot_terisi = 0 -> total = 0 (semua indikator kosong)
selain itu -> total = jumlah(skor_berbobot) / bobot_terisi * 100
cakupan = bobot_terisi   # persen bobot yang punya data
kirim total, cakupan, dan status_wajib ke 5.3.6
```

### 5.3.6 Simpan Hasil dan Rincian

```text
upsert match_results berdasarkan (job_id, seeker_id):
  total_score, summary, missing_info, model_version, computed_at
upsert match_criterion_scores berdasarkan (match_result_id, criterion_id)
tulis ke D7
```

## Aturan penting

- Skor akhir dihitung di kode backend, bukan oleh LLM, sehingga transparan dan bisa diaudit.
- Kebijakan nilai kosong di sini adalah bobot dibagi ulang dan cakupan dicatat. Kebijakan ini bisa diganti (misalnya kosong dihitung nol), asalkan satu aturan dipakai konsisten.
- Kandidat yang tidak memenuhi syarat wajib hanya ditandai. Penolakan tetap keputusan manusia.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 5.3 di Level 2 (lihat `dfd-level-2-5-matching.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
