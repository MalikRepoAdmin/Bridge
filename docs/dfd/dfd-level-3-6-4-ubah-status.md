# DFD Level 3: Proses 6.4 Ubah Status Lamaran

HR menetapkan status lamaran, lalu sistem mencatat riwayat dan audit. Keputusan akhir selalu oleh manusia.

Ini adalah uraian proses 6.4 dari DFD Level 2 (bagian dari 6.0 Lamaran dan Seleksi). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  E2["Perusahaan / HR"]
  P6_4_1(("6.4.1<br/>Terima Keputusan HR"))
  P6_4_2(("6.4.2<br/>Validasi Transisi Status"))
  D6[("D6 Lamaran")]
  D5[("D5 Lowongan")]
  P6_4_3(("6.4.3<br/>Simpan Status Baru"))
  P6_4_6(("6.4.6<br/>Kirim Konfirmasi"))
  P6_4_4(("6.4.4<br/>Catat Riwayat Status"))
  P6_4_5(("6.4.5<br/>Catat Audit"))
  D8[("D8 Audit")]
  E2 -->|"keputusan seleksi"| P6_4_1
  P6_4_1 -->|"keputusan HR"| P6_4_2
  D6 -->|"status lamaran saat ini"| P6_4_2
  D5 -->|"pemilik lowongan"| P6_4_2
  P6_4_2 -->|"transisi valid"| P6_4_3
  P6_4_2 -->|"alasan penolakan"| P6_4_6
  P6_4_3 -->|"status dan riwayat"| D6
  P6_4_3 -->|"status baru"| P6_4_4
  P6_4_4 -->|"status dan riwayat"| D6
  P6_4_4 -->|"riwayat tersimpan"| P6_4_5
  P6_4_5 -->|"catatan audit"| D8
  P6_4_5 -->|"audit tercatat"| P6_4_6
  P6_4_6 -->|"konfirmasi perubahan status"| E2
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E2 ent
  class P6_4_1,P6_4_2,P6_4_3,P6_4_6,P6_4_4,P6_4_5 proc
```

## Alur

1. Keputusan HR masuk ke 6.4.1.
2. 6.4.2 membaca status saat ini (D6) dan pemilik lowongan (D5), lalu memeriksa hak HR dan keabsahan perpindahan status.
3. Jika valid, 6.4.3 mengubah status dan 6.4.4 menambah riwayat, keduanya di D6.
4. 6.4.5 menulis catatan audit ke D8.
5. 6.4.6 mengirim konfirmasi ke HR. Jika ditolak di 6.4.2, konfirmasinya berisi alasan dan data tidak berubah.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 6.4.1 Terima Keputusan HR | Menerima keputusan HR (status baru dan catatan). |
| 6.4.2 Validasi Transisi Status | Memeriksa hak HR atas lowongan dan keabsahan perpindahan status. |
| 6.4.3 Simpan Status Baru | Mengubah status lamaran. |
| 6.4.4 Catat Riwayat Status | Menambah baris riwayat status. |
| 6.4.5 Catat Audit | Menulis catatan audit. |
| 6.4.6 Kirim Konfirmasi | Mengirim konfirmasi berhasil atau gagal ke HR. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 6.4.1 Terima Keputusan HR | keputusan seleksi (dari Perusahaan / HR) | keputusan HR (ke 6.4.2 Validasi Transisi Status) |
| 6.4.2 Validasi Transisi Status | keputusan HR (dari 6.4.1 Terima Keputusan HR)<br>status lamaran saat ini (dari D6 Lamaran)<br>pemilik lowongan (dari D5 Lowongan) | transisi valid (ke 6.4.3 Simpan Status Baru)<br>alasan penolakan (ke 6.4.6 Kirim Konfirmasi) |
| 6.4.3 Simpan Status Baru | transisi valid (dari 6.4.2 Validasi Transisi Status) | status dan riwayat (ke D6 Lamaran)<br>status baru (ke 6.4.4 Catat Riwayat Status) |
| 6.4.4 Catat Riwayat Status | status baru (dari 6.4.3 Simpan Status Baru) | status dan riwayat (ke D6 Lamaran)<br>riwayat tersimpan (ke 6.4.5 Catat Audit) |
| 6.4.5 Catat Audit | riwayat tersimpan (dari 6.4.4 Catat Riwayat Status) | catatan audit (ke D8 Audit)<br>audit tercatat (ke 6.4.6 Kirim Konfirmasi) |
| 6.4.6 Kirim Konfirmasi | alasan penolakan (dari 6.4.2 Validasi Transisi Status)<br>audit tercatat (dari 6.4.5 Catat Audit) | konfirmasi perubahan status (ke Perusahaan / HR) |

## Entitas eksternal

- Perusahaan / HR

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D6 | Lamaran | applications, application_status_history |
| D8 | Audit | audit_logs |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Perusahaan / HR | 6.4.1 Terima Keputusan HR | keputusan seleksi |
| F2 | 6.4.1 Terima Keputusan HR | 6.4.2 Validasi Transisi Status | keputusan HR |
| F3 | D6 Lamaran | 6.4.2 Validasi Transisi Status | status lamaran saat ini |
| F4 | D5 Lowongan | 6.4.2 Validasi Transisi Status | pemilik lowongan |
| F5 | 6.4.2 Validasi Transisi Status | 6.4.3 Simpan Status Baru | transisi valid |
| F6 | 6.4.2 Validasi Transisi Status | 6.4.6 Kirim Konfirmasi | alasan penolakan |
| F7 | 6.4.3 Simpan Status Baru | D6 Lamaran | status dan riwayat |
| F8 | 6.4.3 Simpan Status Baru | 6.4.4 Catat Riwayat Status | status baru |
| F9 | 6.4.4 Catat Riwayat Status | D6 Lamaran | status dan riwayat |
| F10 | 6.4.4 Catat Riwayat Status | 6.4.5 Catat Audit | riwayat tersimpan |
| F11 | 6.4.5 Catat Audit | D8 Audit | catatan audit |
| F12 | 6.4.5 Catat Audit | 6.4.6 Kirim Konfirmasi | audit tercatat |
| F13 | 6.4.6 Kirim Konfirmasi | Perusahaan / HR | konfirmasi perubahan status |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 6.4.1 Terima Keputusan HR

```text
terima {application_id, status_baru, catatan}
teruskan sebagai keputusan HR ke 6.4.2
```

### 6.4.2 Validasi Transisi Status

```text
lamaran = baca D6; lowongan = baca D5
jika lowongan bukan milik perusahaan HR yang login -> tolak("tidak berhak")
diizinkan: submitted -> screening -> interview -> accepted
           dan rejected dari tahap mana pun
jika perpindahan tidak diizinkan -> tolak("perpindahan status tidak valid")
selain itu -> teruskan ke 6.4.3
```

### 6.4.3 Simpan Status Baru

```text
ubah applications.status = status_baru
kirim status baru ke 6.4.4
```

### 6.4.4 Catat Riwayat Status

```text
tambah baris application_status_history:
  status, changed_by, note, changed_at
kirim ke 6.4.5
```

### 6.4.5 Catat Audit

```text
tulis audit_logs: action = "ubah_status_lamaran", entity = "applications", entity_id
kirim hasil ke 6.4.6
```

### 6.4.6 Kirim Konfirmasi

```text
jika ada penolakan -> konfirmasi = gagal + alasan
selain itu -> konfirmasi = berhasil
kirim konfirmasi ke HR
```

## Aturan penting

- Perpindahan status yang diizinkan: submitted → screening → interview → accepted, dan rejected dari tahap mana pun.
- AI tidak ikut mengubah status. Semua perubahan berasal dari keputusan HR.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 6.4 di Level 2 (lihat `dfd-level-2-6-lamaran.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
