# DFD Level 2: Proses 4.0 Kelola Lowongan

Menyusun deskripsi lowongan, indikator seleksi, dan bobot, lalu mempublikasikannya.

Ini adalah uraian proses 4.0 dari DFD Level 1. Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di Level 1.

```mermaid
flowchart LR
  E2["Perusahaan / HR"]
  P4_1(("4.1<br/>Input Kebutuhan Posisi"))
  D5[("D5 Lowongan")]
  P4_2(("4.2<br/>Analisis Deskripsi Lowongan"))
  E4["LLM API"]
  P4_3(("4.3<br/>Tetapkan Indikator dan Bobot"))
  P4_4(("4.4<br/>Publikasikan Lowongan"))
  D3[("D3 Perusahaan")]
  P5(("5.0<br/>Matching dan Ranking"))
  E2 -->|"kebutuhan posisi"| P4_1
  P4_1 -->|"draf lowongan"| D5
  P4_1 -->|"kebutuhan posisi"| P4_2
  P4_2 -->|"kebutuhan posisi untuk dianalisis"| E4
  E4 -->|"deskripsi rapi dan usulan indikator"| P4_2
  P4_2 -->|"draf deskripsi lowongan"| E2
  P4_2 -->|"usulan indikator"| P4_3
  E2 -->|"revisi, indikator, dan bobot"| P4_3
  P4_3 -->|"indikator dan bobot"| D5
  E2 -->|"permintaan publikasi"| P4_4
  D3 -->|"status verifikasi perusahaan"| P4_4
  D5 -->|"draf lowongan dan indikator"| P4_4
  P4_4 -->|"teks lowongan untuk embedding"| E4
  E4 -->|"vektor embedding lowongan"| P4_4
  P4_4 -->|"lowongan terpublikasi"| D5
  P4_4 -->|"konfirmasi publikasi"| E2
  P4_4 -->|"lowongan terbit"| P5
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E2,E4 ent
  class P4_1,P4_2,P4_3,P4_4 proc
  class P5 ext
```

## Alur

1. Perusahaan memasukkan kebutuhan posisi ke 4.1. Proses ini menyimpan draf ke D5 dan meneruskannya ke 4.2.
2. 4.2 mengirim kebutuhan ke LLM, menerima deskripsi yang dirapikan beserta usulan indikator, lalu menampilkan draf ke perusahaan dan meneruskan usulan ke 4.3.
3. Perusahaan merevisi deskripsi, indikator, dan bobot. 4.3 menyimpannya ke D5 setelah memastikan total bobot 100%.
4. Saat perusahaan meminta publikasi, 4.4 memeriksa status verifikasi di D3 dan kelengkapan lowongan di D5, membuat embedding lewat LLM, lalu mengubah status lowongan menjadi terbuka.
5. 4.4 memberi sinyal ke proses 5.0 bahwa ada lowongan baru dan mengirim konfirmasi ke perusahaan.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 4.1 Input Kebutuhan Posisi | Menerima jabatan, tanggung jawab, kualifikasi, keterampilan, pengalaman, lokasi, dan rentang gaji, lalu menyimpannya sebagai draf. |
| 4.2 Analisis Deskripsi Lowongan | LLM merapikan deskripsi pekerjaan dan mengusulkan indikator seleksi. |
| 4.3 Tetapkan Indikator dan Bobot | Perusahaan menyetujui atau mengubah indikator dan bobot. Total bobot harus 100%. |
| 4.4 Publikasikan Lowongan | Memeriksa perusahaan terverifikasi dan kelengkapan lowongan, membuat embedding, lalu mempublikasikan. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 4.1 Input Kebutuhan Posisi | kebutuhan posisi (dari Perusahaan / HR) | draf lowongan (ke D5 Lowongan)<br>kebutuhan posisi (ke 4.2 Analisis Deskripsi Lowongan) |
| 4.2 Analisis Deskripsi Lowongan | kebutuhan posisi (dari 4.1 Input Kebutuhan Posisi)<br>deskripsi rapi dan usulan indikator (dari LLM API) | kebutuhan posisi untuk dianalisis (ke LLM API)<br>draf deskripsi lowongan (ke Perusahaan / HR)<br>usulan indikator (ke 4.3 Tetapkan Indikator dan Bobot) |
| 4.3 Tetapkan Indikator dan Bobot | usulan indikator (dari 4.2 Analisis Deskripsi Lowongan)<br>revisi, indikator, dan bobot (dari Perusahaan / HR) | indikator dan bobot (ke D5 Lowongan) |
| 4.4 Publikasikan Lowongan | permintaan publikasi (dari Perusahaan / HR)<br>status verifikasi perusahaan (dari D3 Perusahaan)<br>draf lowongan dan indikator (dari D5 Lowongan)<br>vektor embedding lowongan (dari LLM API) | teks lowongan untuk embedding (ke LLM API)<br>lowongan terpublikasi (ke D5 Lowongan)<br>konfirmasi publikasi (ke Perusahaan / HR)<br>lowongan terbit (ke 5.0 Matching dan Ranking) |

## Entitas eksternal

- Perusahaan / HR
- LLM API

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D3 | Perusahaan | companies |
| D5 | Lowongan | jobs, job_skills, job_criteria |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Perusahaan / HR | 4.1 Input Kebutuhan Posisi | kebutuhan posisi |
| F2 | 4.1 Input Kebutuhan Posisi | D5 Lowongan | draf lowongan |
| F3 | 4.1 Input Kebutuhan Posisi | 4.2 Analisis Deskripsi Lowongan | kebutuhan posisi |
| F4 | 4.2 Analisis Deskripsi Lowongan | LLM API | kebutuhan posisi untuk dianalisis |
| F5 | LLM API | 4.2 Analisis Deskripsi Lowongan | deskripsi rapi dan usulan indikator |
| F6 | 4.2 Analisis Deskripsi Lowongan | Perusahaan / HR | draf deskripsi lowongan |
| F7 | 4.2 Analisis Deskripsi Lowongan | 4.3 Tetapkan Indikator dan Bobot | usulan indikator |
| F8 | Perusahaan / HR | 4.3 Tetapkan Indikator dan Bobot | revisi, indikator, dan bobot |
| F9 | 4.3 Tetapkan Indikator dan Bobot | D5 Lowongan | indikator dan bobot |
| F10 | Perusahaan / HR | 4.4 Publikasikan Lowongan | permintaan publikasi |
| F11 | D3 Perusahaan | 4.4 Publikasikan Lowongan | status verifikasi perusahaan |
| F12 | D5 Lowongan | 4.4 Publikasikan Lowongan | draf lowongan dan indikator |
| F13 | 4.4 Publikasikan Lowongan | LLM API | teks lowongan untuk embedding |
| F14 | LLM API | 4.4 Publikasikan Lowongan | vektor embedding lowongan |
| F15 | 4.4 Publikasikan Lowongan | D5 Lowongan | lowongan terpublikasi |
| F16 | 4.4 Publikasikan Lowongan | Perusahaan / HR | konfirmasi publikasi |
| F17 | 4.4 Publikasikan Lowongan | 5.0 Matching dan Ranking | lowongan terbit |

## Diurai di Level 3

| Sub-proses | File |
|---|---|
| 4.4 Publikasikan Lowongan | `dfd-level-3-4-4-publikasi-lowongan.md` |

## Aturan penting

- Total bobot indikator harus 100% sebelum lowongan dipublikasikan.
- Perusahaan boleh mengubah usulan AI. Indikator final adalah yang disetujui perusahaan.

## Keseimbangan dengan Level 1

Aliran yang masuk dan keluar dari proses 4.0 di Level 1 muncul semuanya di diagram ini sebagai aliran dari atau ke entitas, data store, atau proses lain.
