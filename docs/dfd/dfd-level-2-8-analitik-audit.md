# DFD Level 2: Proses 8.0 Analitik dan Audit

Ringkasan analitik rekrutmen untuk HR dan log audit untuk admin.

Ini adalah uraian proses 8.0 dari DFD Level 1. Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di Level 1.

```mermaid
flowchart LR
  D5[("D5 Lowongan")]
  P8_1(("8.1<br/>Olah Data Analitik"))
  D6[("D6 Lamaran")]
  D7[("D7 Hasil Matching")]
  P8_2(("8.2<br/>Sajikan Laporan Rekrutmen"))
  E2["Perusahaan / HR"]
  E3["Admin"]
  P8_3(("8.3<br/>Sajikan Log Audit"))
  D8[("D8 Audit")]
  D5 -->|"data lowongan"| P8_1
  D6 -->|"data lamaran"| P8_1
  D7 -->|"data skor"| P8_1
  P8_1 -->|"ringkasan statistik"| P8_2
  E2 -->|"permintaan laporan rekrutmen"| P8_2
  P8_2 -->|"ringkasan analitik rekrutmen"| E2
  E3 -->|"permintaan log audit"| P8_3
  D8 -->|"data log audit"| P8_3
  P8_3 -->|"log audit"| E3
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E2,E3 ent
  class P8_1,P8_2,P8_3 proc
```

## Alur

1. 8.1 membaca data lowongan (D5), lamaran (D6), dan skor (D7), lalu menghitung statistik.
2. HR meminta laporan. 8.2 mengambil ringkasan dari 8.1 dan menampilkannya.
3. Admin meminta log audit. 8.3 membaca D8 dan menampilkannya.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 8.1 Olah Data Analitik | Mengagregasi data lowongan, lamaran, dan skor menjadi statistik. |
| 8.2 Sajikan Laporan Rekrutmen | Menyajikan ringkasan analitik ke HR. |
| 8.3 Sajikan Log Audit | Menyajikan log audit ke admin. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 8.1 Olah Data Analitik | data lowongan (dari D5 Lowongan)<br>data lamaran (dari D6 Lamaran)<br>data skor (dari D7 Hasil Matching) | ringkasan statistik (ke 8.2 Sajikan Laporan Rekrutmen) |
| 8.2 Sajikan Laporan Rekrutmen | ringkasan statistik (dari 8.1 Olah Data Analitik)<br>permintaan laporan rekrutmen (dari Perusahaan / HR) | ringkasan analitik rekrutmen (ke Perusahaan / HR) |
| 8.3 Sajikan Log Audit | permintaan log audit (dari Admin)<br>data log audit (dari D8 Audit) | log audit (ke Admin) |

## Entitas eksternal

- Perusahaan / HR
- Admin

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D6 | Lamaran | applications, application_status_history |
| D7 | Hasil Matching | match_results, match_criterion_scores |
| D8 | Audit | audit_logs |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | D5 Lowongan | 8.1 Olah Data Analitik | data lowongan |
| F2 | D6 Lamaran | 8.1 Olah Data Analitik | data lamaran |
| F3 | D7 Hasil Matching | 8.1 Olah Data Analitik | data skor |
| F4 | 8.1 Olah Data Analitik | 8.2 Sajikan Laporan Rekrutmen | ringkasan statistik |
| F5 | Perusahaan / HR | 8.2 Sajikan Laporan Rekrutmen | permintaan laporan rekrutmen |
| F6 | 8.2 Sajikan Laporan Rekrutmen | Perusahaan / HR | ringkasan analitik rekrutmen |
| F7 | Admin | 8.3 Sajikan Log Audit | permintaan log audit |
| F8 | D8 Audit | 8.3 Sajikan Log Audit | data log audit |
| F9 | 8.3 Sajikan Log Audit | Admin | log audit |

## Aturan penting

- Admin hanya bisa melihat log audit, dan HR hanya melihat data lowongannya sendiri.

## Keseimbangan dengan Level 1

Aliran yang masuk dan keluar dari proses 8.0 di Level 1 muncul semuanya di diagram ini sebagai aliran dari atau ke entitas, data store, atau proses lain.
