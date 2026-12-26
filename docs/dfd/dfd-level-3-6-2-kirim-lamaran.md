# DFD Level 3: Proses 6.2 Kirim Lamaran

Menyimpan lamaran yang sudah disetujui pengguna dan mencegah lamaran ganda ke lowongan yang sama.

Ini adalah uraian proses 6.2 dari DFD Level 2 (bagian dari 6.0 Lamaran dan Seleksi). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P6_2_1(("6.2.1<br/>Validasi Kelengkapan Lamaran"))
  P6_2_2(("6.2.2<br/>Cek Lowongan dan Kepemilikan CV"))
  P6_2_5(("6.2.5<br/>Kirim Konfirmasi dan Picu Matching"))
  D5[("D5 Lowongan")]
  D4[("D4 CV")]
  P6_2_3(("6.2.3<br/>Cek Lamaran Ganda"))
  D6[("D6 Lamaran")]
  P6_2_4(("6.2.4<br/>Simpan Lamaran"))
  P5(("5.0<br/>Matching dan Ranking"))
  E1 -->|"lamaran yang disetujui"| P6_2_1
  P6_2_1 -->|"lamaran lengkap"| P6_2_2
  P6_2_1 -->|"alasan penolakan"| P6_2_5
  D5 -->|"status lowongan"| P6_2_2
  D4 -->|"data CV pengguna"| P6_2_2
  P6_2_2 -->|"lamaran sah"| P6_2_3
  P6_2_2 -->|"alasan penolakan"| P6_2_5
  D6 -->|"data lamaran sebelumnya"| P6_2_3
  P6_2_3 -->|"lamaran belum pernah dikirim"| P6_2_4
  P6_2_3 -->|"alasan penolakan"| P6_2_5
  P6_2_4 -->|"lamaran baru"| D6
  P6_2_4 -->|"hasil penyimpanan"| P6_2_5
  P6_2_5 -->|"konfirmasi lamaran terkirim"| E1
  P6_2_5 -->|"lamaran baru"| P5
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1 ent
  class P6_2_1,P6_2_2,P6_2_5,P6_2_3,P6_2_4 proc
  class P5 ext
```

## Alur

1. Lamaran yang sudah disetujui pengguna masuk ke 6.2.1 untuk dicek kelengkapannya.
2. 6.2.2 memeriksa lowongan masih terbuka (D5) dan CV milik pengguna (D4).
3. 6.2.3 memeriksa D6 agar pengguna tidak melamar dua kali ke lowongan yang sama.
4. Jika semua lolos, 6.2.4 menyimpan lamaran ke D6.
5. 6.2.5 mengirim konfirmasi ke pencari kerja. Jika ada penolakan, konfirmasinya berisi alasan. Jika berhasil, ia juga memberi sinyal "lamaran baru" ke proses 5.0.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 6.2.1 Validasi Kelengkapan Lamaran | Memastikan CV dan surat lamaran yang disetujui tersedia. |
| 6.2.2 Cek Lowongan dan Kepemilikan CV | Memastikan lowongan masih terbuka dan CV milik pengguna. |
| 6.2.3 Cek Lamaran Ganda | Memastikan pengguna belum pernah melamar ke lowongan yang sama. |
| 6.2.4 Simpan Lamaran | Menyimpan lamaran baru. |
| 6.2.5 Kirim Konfirmasi dan Picu Matching | Mengirim konfirmasi dan memberi sinyal ke proses matching. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 6.2.1 Validasi Kelengkapan Lamaran | lamaran yang disetujui (dari Pencari Kerja) | lamaran lengkap (ke 6.2.2 Cek Lowongan dan Kepemilikan CV)<br>alasan penolakan (ke 6.2.5 Kirim Konfirmasi dan Picu Matching) |
| 6.2.2 Cek Lowongan dan Kepemilikan CV | lamaran lengkap (dari 6.2.1 Validasi Kelengkapan Lamaran)<br>status lowongan (dari D5 Lowongan)<br>data CV pengguna (dari D4 CV) | lamaran sah (ke 6.2.3 Cek Lamaran Ganda)<br>alasan penolakan (ke 6.2.5 Kirim Konfirmasi dan Picu Matching) |
| 6.2.3 Cek Lamaran Ganda | lamaran sah (dari 6.2.2 Cek Lowongan dan Kepemilikan CV)<br>data lamaran sebelumnya (dari D6 Lamaran) | lamaran belum pernah dikirim (ke 6.2.4 Simpan Lamaran)<br>alasan penolakan (ke 6.2.5 Kirim Konfirmasi dan Picu Matching) |
| 6.2.4 Simpan Lamaran | lamaran belum pernah dikirim (dari 6.2.3 Cek Lamaran Ganda) | lamaran baru (ke D6 Lamaran)<br>hasil penyimpanan (ke 6.2.5 Kirim Konfirmasi dan Picu Matching) |
| 6.2.5 Kirim Konfirmasi dan Picu Matching | alasan penolakan (dari 6.2.1 Validasi Kelengkapan Lamaran)<br>alasan penolakan (dari 6.2.2 Cek Lowongan dan Kepemilikan CV)<br>alasan penolakan (dari 6.2.3 Cek Lamaran Ganda)<br>hasil penyimpanan (dari 6.2.4 Simpan Lamaran) | konfirmasi lamaran terkirim (ke Pencari Kerja)<br>lamaran baru (ke 5.0 Matching dan Ranking) |

## Entitas eksternal

- Pencari Kerja

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D4 | CV | cvs dan file CV di object storage |
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D6 | Lamaran | applications, application_status_history |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Pencari Kerja | 6.2.1 Validasi Kelengkapan Lamaran | lamaran yang disetujui |
| F2 | 6.2.1 Validasi Kelengkapan Lamaran | 6.2.2 Cek Lowongan dan Kepemilikan CV | lamaran lengkap |
| F3 | 6.2.1 Validasi Kelengkapan Lamaran | 6.2.5 Kirim Konfirmasi dan Picu Matching | alasan penolakan |
| F4 | D5 Lowongan | 6.2.2 Cek Lowongan dan Kepemilikan CV | status lowongan |
| F5 | D4 CV | 6.2.2 Cek Lowongan dan Kepemilikan CV | data CV pengguna |
| F6 | 6.2.2 Cek Lowongan dan Kepemilikan CV | 6.2.3 Cek Lamaran Ganda | lamaran sah |
| F7 | 6.2.2 Cek Lowongan dan Kepemilikan CV | 6.2.5 Kirim Konfirmasi dan Picu Matching | alasan penolakan |
| F8 | D6 Lamaran | 6.2.3 Cek Lamaran Ganda | data lamaran sebelumnya |
| F9 | 6.2.3 Cek Lamaran Ganda | 6.2.4 Simpan Lamaran | lamaran belum pernah dikirim |
| F10 | 6.2.3 Cek Lamaran Ganda | 6.2.5 Kirim Konfirmasi dan Picu Matching | alasan penolakan |
| F11 | 6.2.4 Simpan Lamaran | D6 Lamaran | lamaran baru |
| F12 | 6.2.4 Simpan Lamaran | 6.2.5 Kirim Konfirmasi dan Picu Matching | hasil penyimpanan |
| F13 | 6.2.5 Kirim Konfirmasi dan Picu Matching | Pencari Kerja | konfirmasi lamaran terkirim |
| F14 | 6.2.5 Kirim Konfirmasi dan Picu Matching | 5.0 Matching dan Ranking | lamaran baru |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 6.2.1 Validasi Kelengkapan Lamaran

```text
jika CV belum dipilih atau surat lamaran belum disetujui -> tolak("lamaran belum lengkap")
selain itu -> teruskan ke 6.2.2
```

### 6.2.2 Cek Lowongan dan Kepemilikan CV

```text
lowongan = baca D5; jika status bukan open -> tolak("lowongan sudah ditutup")
cv = baca D4; jika pemilik CV bukan pengguna -> tolak("CV bukan milik pengguna")
selain itu -> teruskan ke 6.2.3
```

### 6.2.3 Cek Lamaran Ganda

```text
jika ada lamaran dengan (job_id, seeker_id) yang sama di D6 -> tolak("sudah pernah melamar")
selain itu -> teruskan ke 6.2.4
```

### 6.2.4 Simpan Lamaran

```text
simpan lamaran ke D6: status = submitted, applied_at = sekarang
# batasan unik (job_id, seeker_id) di database menjaga dari permintaan ganda
kirim hasil ke 6.2.5
```

### 6.2.5 Kirim Konfirmasi dan Picu Matching

```text
jika ada penolakan -> konfirmasi = gagal + alasan
selain itu -> konfirmasi = terkirim; kirim sinyal "lamaran baru" ke 5.0
kirim konfirmasi ke pencari kerja
```

## Aturan penting

- Database memberi batasan unik (`job_id`, `seeker_id`) sebagai pengaman terakhir bila dua permintaan datang bersamaan.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 6.2 di Level 2 (lihat `dfd-level-2-6-lamaran.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
