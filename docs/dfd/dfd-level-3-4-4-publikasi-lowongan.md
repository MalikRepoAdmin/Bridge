# DFD Level 3: Proses 4.4 Publikasikan Lowongan

Memeriksa perusahaan terverifikasi dan kelengkapan lowongan, membuat embedding, lalu mempublikasikan.

Ini adalah uraian proses 4.4 dari DFD Level 2 (bagian dari 4.0 Kelola Lowongan). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  E2["Perusahaan / HR"]
  P4_4_1(("4.4.1<br/>Cek Verifikasi Perusahaan"))
  D3[("D3 Perusahaan")]
  P4_4_2(("4.4.2<br/>Cek Total Bobot"))
  P4_4_6(("4.4.6<br/>Kirim Konfirmasi dan Sinyal"))
  D5[("D5 Lowongan")]
  P4_4_3(("4.4.3<br/>Cek Kelengkapan Lowongan"))
  P4_4_4(("4.4.4<br/>Buat Embedding Lowongan"))
  E4["LLM API"]
  P4_4_5(("4.4.5<br/>Ubah Status Menjadi Terbuka"))
  P5(("5.0<br/>Matching dan Ranking"))
  E2 -->|"permintaan publikasi"| P4_4_1
  D3 -->|"status verifikasi perusahaan"| P4_4_1
  P4_4_1 -->|"perusahaan terverifikasi"| P4_4_2
  P4_4_1 -->|"alasan gagal"| P4_4_6
  D5 -->|"draf lowongan dan indikator"| P4_4_2
  P4_4_2 -->|"bobot valid"| P4_4_3
  P4_4_2 -->|"alasan gagal"| P4_4_6
  D5 -->|"draf lowongan dan indikator"| P4_4_3
  P4_4_3 -->|"lowongan lengkap"| P4_4_4
  P4_4_3 -->|"alasan gagal"| P4_4_6
  P4_4_4 -->|"teks lowongan untuk embedding"| E4
  E4 -->|"vektor embedding lowongan"| P4_4_4
  P4_4_4 -->|"lowongan dengan embedding"| P4_4_5
  P4_4_5 -->|"lowongan terpublikasi"| D5
  P4_4_5 -->|"status lowongan terbuka"| P4_4_6
  P4_4_6 -->|"konfirmasi publikasi"| E2
  P4_4_6 -->|"lowongan terbit"| P5
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E2,E4 ent
  class P4_4_1,P4_4_2,P4_4_6,P4_4_3,P4_4_4,P4_4_5 proc
  class P5 ext
```

## Alur

1. Perusahaan meminta publikasi. 4.4.1 memeriksa status verifikasi perusahaan di D3.
2. 4.4.2 memeriksa total bobot indikator, lalu 4.4.3 memeriksa kelengkapan lowongan, keduanya dari draf di D5.
3. Jika semua pemeriksaan lolos, 4.4.4 meminta LLM membuat embedding lowongan, dan 4.4.5 menyimpannya serta mengubah status menjadi terbuka.
4. Jika ada pemeriksaan yang gagal, alasannya diteruskan ke 4.4.6 dan lowongan tetap draf.
5. 4.4.6 mengirim konfirmasi ke perusahaan. Bila berhasil, ia juga memberi sinyal "lowongan terbit" ke proses 5.0.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 4.4.1 Cek Verifikasi Perusahaan | Memastikan perusahaan sudah terverifikasi. |
| 4.4.2 Cek Total Bobot | Memastikan total bobot indikator tepat 100%. |
| 4.4.3 Cek Kelengkapan Lowongan | Memastikan bidang wajib lowongan sudah terisi. |
| 4.4.4 Buat Embedding Lowongan | Membuat vektor embedding dari teks lowongan. |
| 4.4.5 Ubah Status Menjadi Terbuka | Menyimpan embedding dan mengubah status lowongan menjadi terbuka. |
| 4.4.6 Kirim Konfirmasi dan Sinyal | Mengirim konfirmasi publikasi dan memberi sinyal ke proses matching. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 4.4.1 Cek Verifikasi Perusahaan | permintaan publikasi (dari Perusahaan / HR)<br>status verifikasi perusahaan (dari D3 Perusahaan) | perusahaan terverifikasi (ke 4.4.2 Cek Total Bobot)<br>alasan gagal (ke 4.4.6 Kirim Konfirmasi dan Sinyal) |
| 4.4.2 Cek Total Bobot | perusahaan terverifikasi (dari 4.4.1 Cek Verifikasi Perusahaan)<br>draf lowongan dan indikator (dari D5 Lowongan) | bobot valid (ke 4.4.3 Cek Kelengkapan Lowongan)<br>alasan gagal (ke 4.4.6 Kirim Konfirmasi dan Sinyal) |
| 4.4.3 Cek Kelengkapan Lowongan | bobot valid (dari 4.4.2 Cek Total Bobot)<br>draf lowongan dan indikator (dari D5 Lowongan) | lowongan lengkap (ke 4.4.4 Buat Embedding Lowongan)<br>alasan gagal (ke 4.4.6 Kirim Konfirmasi dan Sinyal) |
| 4.4.4 Buat Embedding Lowongan | lowongan lengkap (dari 4.4.3 Cek Kelengkapan Lowongan)<br>vektor embedding lowongan (dari LLM API) | teks lowongan untuk embedding (ke LLM API)<br>lowongan dengan embedding (ke 4.4.5 Ubah Status Menjadi Terbuka) |
| 4.4.5 Ubah Status Menjadi Terbuka | lowongan dengan embedding (dari 4.4.4 Buat Embedding Lowongan) | lowongan terpublikasi (ke D5 Lowongan)<br>status lowongan terbuka (ke 4.4.6 Kirim Konfirmasi dan Sinyal) |
| 4.4.6 Kirim Konfirmasi dan Sinyal | alasan gagal (dari 4.4.1 Cek Verifikasi Perusahaan)<br>alasan gagal (dari 4.4.2 Cek Total Bobot)<br>alasan gagal (dari 4.4.3 Cek Kelengkapan Lowongan)<br>status lowongan terbuka (dari 4.4.5 Ubah Status Menjadi Terbuka) | konfirmasi publikasi (ke Perusahaan / HR)<br>lowongan terbit (ke 5.0 Matching dan Ranking) |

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
| F1 | Perusahaan / HR | 4.4.1 Cek Verifikasi Perusahaan | permintaan publikasi |
| F2 | D3 Perusahaan | 4.4.1 Cek Verifikasi Perusahaan | status verifikasi perusahaan |
| F3 | 4.4.1 Cek Verifikasi Perusahaan | 4.4.2 Cek Total Bobot | perusahaan terverifikasi |
| F4 | 4.4.1 Cek Verifikasi Perusahaan | 4.4.6 Kirim Konfirmasi dan Sinyal | alasan gagal |
| F5 | D5 Lowongan | 4.4.2 Cek Total Bobot | draf lowongan dan indikator |
| F6 | 4.4.2 Cek Total Bobot | 4.4.3 Cek Kelengkapan Lowongan | bobot valid |
| F7 | 4.4.2 Cek Total Bobot | 4.4.6 Kirim Konfirmasi dan Sinyal | alasan gagal |
| F8 | D5 Lowongan | 4.4.3 Cek Kelengkapan Lowongan | draf lowongan dan indikator |
| F9 | 4.4.3 Cek Kelengkapan Lowongan | 4.4.4 Buat Embedding Lowongan | lowongan lengkap |
| F10 | 4.4.3 Cek Kelengkapan Lowongan | 4.4.6 Kirim Konfirmasi dan Sinyal | alasan gagal |
| F11 | 4.4.4 Buat Embedding Lowongan | LLM API | teks lowongan untuk embedding |
| F12 | LLM API | 4.4.4 Buat Embedding Lowongan | vektor embedding lowongan |
| F13 | 4.4.4 Buat Embedding Lowongan | 4.4.5 Ubah Status Menjadi Terbuka | lowongan dengan embedding |
| F14 | 4.4.5 Ubah Status Menjadi Terbuka | D5 Lowongan | lowongan terpublikasi |
| F15 | 4.4.5 Ubah Status Menjadi Terbuka | 4.4.6 Kirim Konfirmasi dan Sinyal | status lowongan terbuka |
| F16 | 4.4.6 Kirim Konfirmasi dan Sinyal | Perusahaan / HR | konfirmasi publikasi |
| F17 | 4.4.6 Kirim Konfirmasi dan Sinyal | 5.0 Matching dan Ranking | lowongan terbit |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 4.4.1 Cek Verifikasi Perusahaan

```text
perusahaan = baca D3
jika status verifikasi bukan "terverifikasi" -> gagal("perusahaan belum terverifikasi")
selain itu -> teruskan ke 4.4.2
```

### 4.4.2 Cek Total Bobot

```text
total = jumlah bobot semua indikator lowongan
jika total tidak sama dengan 100 -> gagal("total bobot harus 100%")
selain itu -> teruskan ke 4.4.3
```

### 4.4.3 Cek Kelengkapan Lowongan

```text
wajib terisi: judul, tanggung jawab, kualifikasi, lokasi (atau remote),
              jenis pekerjaan, minimal 1 indikator, minimal 1 skill wajib
jika ada yang kosong -> gagal(daftar bidang kosong)
selain itu -> teruskan ke 4.4.4
```

### 4.4.4 Buat Embedding Lowongan

```text
teks = judul + tanggung jawab + kualifikasi
vektor = embedding(teks)
teruskan lowongan beserta vektor ke 4.4.5
```

### 4.4.5 Ubah Status Menjadi Terbuka

```text
simpan vektor ke D5
status = open; tanggal terbit = sekarang
kirim status ke 4.4.6
```

### 4.4.6 Kirim Konfirmasi dan Sinyal

```text
jika ada pemeriksaan gagal -> konfirmasi = gagal + alasan
selain itu -> konfirmasi = berhasil; kirim sinyal "lowongan terbit" ke 5.0
kirim konfirmasi ke perusahaan
```

## Aturan penting

- Pemeriksaan dilakukan berurutan dan berhenti pada kegagalan pertama, tetapi alasan semua yang gagal sebaiknya dikumpulkan bila murah dihitung.
- Lowongan yang gagal publikasi tetap berstatus draf.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 4.4 di Level 2 (lihat `dfd-level-2-4-lowongan.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
