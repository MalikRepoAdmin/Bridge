# DFD Level 2: Proses 6.0 Lamaran dan Seleksi

Surat lamaran, pengiriman lamaran, peninjauan kandidat oleh HR, perubahan status, dan pelacakan status.

Ini adalah uraian proses 6.0 dari DFD Level 1. Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di Level 1.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P6_1(("6.1<br/>Susun Surat Lamaran"))
  D4[("D4 CV")]
  D5[("D5 Lowongan")]
  E4["LLM API"]
  P6_2(("6.2<br/>Kirim Lamaran"))
  D6[("D6 Lamaran")]
  P5(("5.0<br/>Matching dan Ranking"))
  E2["Perusahaan / HR"]
  P6_3(("6.3<br/>Tinjau Kandidat"))
  D7[("D7 Hasil Matching")]
  P6_4(("6.4<br/>Ubah Status Lamaran"))
  D8[("D8 Audit")]
  P6_5(("6.5<br/>Lacak Status Lamaran"))
  E1 -->|"permintaan surat lamaran"| P6_1
  D4 -->|"data CV"| P6_1
  D5 -->|"detail lowongan"| P6_1
  P6_1 -->|"CV dan detail lowongan"| E4
  E4 -->|"draf surat lamaran"| P6_1
  P6_1 -->|"draf surat lamaran"| E1
  E1 -->|"lamaran yang disetujui"| P6_2
  D6 -->|"data lamaran sebelumnya"| P6_2
  P6_2 -->|"lamaran baru"| D6
  P6_2 -->|"konfirmasi lamaran terkirim"| E1
  P6_2 -->|"lamaran baru"| P5
  D5 -->|"status lowongan"| P6_2
  D4 -->|"data CV pengguna"| P6_2
  E2 -->|"permintaan melihat pelamar"| P6_3
  D6 -->|"data lamaran"| P6_3
  D7 -->|"skor dan alasan"| P6_3
  D4 -->|"CV pelamar"| P6_3
  P6_3 -->|"detail dan perbandingan kandidat"| E2
  E2 -->|"keputusan seleksi"| P6_4
  P6_4 -->|"status dan riwayat"| D6
  P6_4 -->|"catatan audit"| D8
  D6 -->|"status lamaran saat ini"| P6_4
  D5 -->|"pemilik lowongan"| P6_4
  P6_4 -->|"konfirmasi perubahan status"| E2
  E1 -->|"permintaan status lamaran"| P6_5
  D6 -->|"status dan riwayat"| P6_5
  P6_5 -->|"status dan saran tindak lanjut"| E1
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E4,E2 ent
  class P6_1,P6_2,P6_3,P6_4,P6_5 proc
  class P5 ext
```

## Alur

1. Pencari kerja meminta surat lamaran. 6.1 mengirim CV dan detail lowongan ke LLM, lalu menampilkan draf untuk disetujui.
2. Setelah disetujui, 6.2 mengecek lamaran sebelumnya di D6, menyimpan lamaran baru, memberi konfirmasi, dan memberi sinyal ke 5.0.
3. HR meminta daftar pelamar. 6.3 menggabungkan data lamaran (D6), skor dan alasan (D7), dan CV (D4), lalu menampilkannya untuk dibandingkan.
4. HR memutuskan kandidat yang diproses lebih lanjut. 6.4 menyimpan status dan riwayat ke D6 serta mencatat audit ke D8.
5. Pencari kerja membuka 6.5 untuk melihat status, riwayat, dan saran tindak lanjut dari D6.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 6.1 Susun Surat Lamaran | AI membuat draf surat lamaran dari CV dan detail lowongan. |
| 6.2 Kirim Lamaran | Menyimpan lamaran yang sudah disetujui pengguna dan mencegah lamaran ganda ke lowongan yang sama. |
| 6.3 Tinjau Kandidat | Menampilkan pelamar beserta skor, alasan, dan CV agar HR dapat membandingkan. |
| 6.4 Ubah Status Lamaran | HR menetapkan status lamaran, lalu sistem mencatat riwayat dan audit. Keputusan akhir selalu oleh manusia. |
| 6.5 Lacak Status Lamaran | Menampilkan status dan riwayat lamaran ke pencari kerja beserta saran tindak lanjut. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 6.1 Susun Surat Lamaran | permintaan surat lamaran (dari Pencari Kerja)<br>data CV (dari D4 CV)<br>detail lowongan (dari D5 Lowongan)<br>draf surat lamaran (dari LLM API) | CV dan detail lowongan (ke LLM API)<br>draf surat lamaran (ke Pencari Kerja) |
| 6.2 Kirim Lamaran | lamaran yang disetujui (dari Pencari Kerja)<br>data lamaran sebelumnya (dari D6 Lamaran)<br>status lowongan (dari D5 Lowongan)<br>data CV pengguna (dari D4 CV) | lamaran baru (ke D6 Lamaran)<br>konfirmasi lamaran terkirim (ke Pencari Kerja)<br>lamaran baru (ke 5.0 Matching dan Ranking) |
| 6.3 Tinjau Kandidat | permintaan melihat pelamar (dari Perusahaan / HR)<br>data lamaran (dari D6 Lamaran)<br>skor dan alasan (dari D7 Hasil Matching)<br>CV pelamar (dari D4 CV) | detail dan perbandingan kandidat (ke Perusahaan / HR) |
| 6.4 Ubah Status Lamaran | keputusan seleksi (dari Perusahaan / HR)<br>status lamaran saat ini (dari D6 Lamaran)<br>pemilik lowongan (dari D5 Lowongan) | status dan riwayat (ke D6 Lamaran)<br>catatan audit (ke D8 Audit)<br>konfirmasi perubahan status (ke Perusahaan / HR) |
| 6.5 Lacak Status Lamaran | permintaan status lamaran (dari Pencari Kerja)<br>status dan riwayat (dari D6 Lamaran) | status dan saran tindak lanjut (ke Pencari Kerja) |

## Entitas eksternal

- Pencari Kerja
- Perusahaan / HR
- LLM API

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D4 | CV | cvs dan file CV di object storage |
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D6 | Lamaran | applications, application_status_history |
| D7 | Hasil Matching | match_results, match_criterion_scores |
| D8 | Audit | audit_logs |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Pencari Kerja | 6.1 Susun Surat Lamaran | permintaan surat lamaran |
| F2 | D4 CV | 6.1 Susun Surat Lamaran | data CV |
| F3 | D5 Lowongan | 6.1 Susun Surat Lamaran | detail lowongan |
| F4 | 6.1 Susun Surat Lamaran | LLM API | CV dan detail lowongan |
| F5 | LLM API | 6.1 Susun Surat Lamaran | draf surat lamaran |
| F6 | 6.1 Susun Surat Lamaran | Pencari Kerja | draf surat lamaran |
| F7 | Pencari Kerja | 6.2 Kirim Lamaran | lamaran yang disetujui |
| F8 | D6 Lamaran | 6.2 Kirim Lamaran | data lamaran sebelumnya |
| F9 | 6.2 Kirim Lamaran | D6 Lamaran | lamaran baru |
| F10 | 6.2 Kirim Lamaran | Pencari Kerja | konfirmasi lamaran terkirim |
| F11 | 6.2 Kirim Lamaran | 5.0 Matching dan Ranking | lamaran baru |
| F12 | D5 Lowongan | 6.2 Kirim Lamaran | status lowongan |
| F13 | D4 CV | 6.2 Kirim Lamaran | data CV pengguna |
| F14 | Perusahaan / HR | 6.3 Tinjau Kandidat | permintaan melihat pelamar |
| F15 | D6 Lamaran | 6.3 Tinjau Kandidat | data lamaran |
| F16 | D7 Hasil Matching | 6.3 Tinjau Kandidat | skor dan alasan |
| F17 | D4 CV | 6.3 Tinjau Kandidat | CV pelamar |
| F18 | 6.3 Tinjau Kandidat | Perusahaan / HR | detail dan perbandingan kandidat |
| F19 | Perusahaan / HR | 6.4 Ubah Status Lamaran | keputusan seleksi |
| F20 | 6.4 Ubah Status Lamaran | D6 Lamaran | status dan riwayat |
| F21 | 6.4 Ubah Status Lamaran | D8 Audit | catatan audit |
| F22 | D6 Lamaran | 6.4 Ubah Status Lamaran | status lamaran saat ini |
| F23 | D5 Lowongan | 6.4 Ubah Status Lamaran | pemilik lowongan |
| F24 | 6.4 Ubah Status Lamaran | Perusahaan / HR | konfirmasi perubahan status |
| F25 | Pencari Kerja | 6.5 Lacak Status Lamaran | permintaan status lamaran |
| F26 | D6 Lamaran | 6.5 Lacak Status Lamaran | status dan riwayat |
| F27 | 6.5 Lacak Status Lamaran | Pencari Kerja | status dan saran tindak lanjut |

## Diurai di Level 3

| Sub-proses | File |
|---|---|
| 6.2 Kirim Lamaran | `dfd-level-3-6-2-kirim-lamaran.md` |
| 6.4 Ubah Status Lamaran | `dfd-level-3-6-4-ubah-status.md` |

## Aturan penting

- AI tidak menetapkan keputusan penerimaan. Semua perubahan status berasal dari HR.
- Surat lamaran hanya dikirim setelah pengguna menyetujuinya.
- Pasangan job dan seeker harus unik di D6.

## Keseimbangan dengan Level 1

Aliran yang masuk dan keluar dari proses 6.0 di Level 1 muncul semuanya di diagram ini sebagai aliran dari atau ke entitas, data store, atau proses lain.
