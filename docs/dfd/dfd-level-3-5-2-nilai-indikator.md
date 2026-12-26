# DFD Level 3: Proses 5.2 Nilai Tiap Indikator

LLM menilai tiap indikator beserta alasan dan bukti. Data yang tidak ada ditandai kosong, bukan nol.

Ini adalah uraian proses 5.2 dari DFD Level 2 (bagian dari 5.0 Matching dan Ranking). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  P5_1(("5.1<br/>Pilih Pasangan Kandidat dan Lowongan"))
  P5_2_1(("5.2.1<br/>Susun Prompt Penilaian"))
  D5[("D5 Lowongan")]
  P5_2_2(("5.2.2<br/>Panggil LLM"))
  P5_2_4(("5.2.4<br/>Periksa Bukti"))
  E4["LLM API"]
  P5_2_3(("5.2.3<br/>Validasi Keluaran LLM"))
  P5_2_5(("5.2.5<br/>Tandai Data Kosong"))
  P5_3(("5.3<br/>Hitung Skor Berbobot"))
  P5_1 -->|"pasangan kandidat dan lowongan"| P5_2_1
  D5 -->|"indikator seleksi"| P5_2_1
  P5_2_1 -->|"prompt penilaian"| P5_2_2
  P5_2_1 -->|"data kandidat sebagai pembanding"| P5_2_4
  P5_2_2 -->|"indikator dan data kandidat"| E4
  E4 -->|"nilai, alasan, dan bukti per indikator"| P5_2_2
  P5_2_2 -->|"keluaran mentah LLM"| P5_2_3
  P5_2_3 -->|"permintaan ulang"| P5_2_2
  P5_2_3 -->|"keluaran valid"| P5_2_4
  P5_2_4 -->|"nilai dengan bukti terverifikasi"| P5_2_5
  P5_2_5 -->|"nilai per indikator"| P5_3
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E4 ent
  class P5_2_1,P5_2_2,P5_2_4,P5_2_3,P5_2_5 proc
  class P5_1,P5_3 ext
```

## Alur

1. Pasangan kandidat dan lowongan masuk ke 5.2.1, yang mengambil indikator dari D5 dan menyusun prompt.
2. 5.2.2 mengirim prompt ke LLM dan menerima nilai, alasan, dan bukti per indikator.
3. 5.2.3 memvalidasi bentuk keluaran. Jika tidak sesuai, 5.2.2 mengulang (maksimal dua kali).
4. 5.2.4 memeriksa bahwa tiap bukti benar-benar ada di data kandidat. Nilai tanpa bukti dikosongkan.
5. 5.2.5 menandai indikator kosong dan mengirim semua nilai ke 5.3.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 5.2.1 Susun Prompt Penilaian | Menyusun prompt dari indikator seleksi dan data kandidat. |
| 5.2.2 Panggil LLM | Memanggil LLM dan menerima nilai, alasan, dan bukti per indikator. |
| 5.2.3 Validasi Keluaran LLM | Memvalidasi bentuk keluaran LLM dan meminta ulang bila perlu. |
| 5.2.4 Periksa Bukti | Memeriksa bahwa bukti yang dikutip benar-benar ada di data kandidat. |
| 5.2.5 Tandai Data Kosong | Menandai indikator tanpa nilai sebagai informasi belum tersedia. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 5.2.1 Susun Prompt Penilaian | pasangan kandidat dan lowongan (dari 5.1 Pilih Pasangan Kandidat dan Lowongan)<br>indikator seleksi (dari D5 Lowongan) | prompt penilaian (ke 5.2.2 Panggil LLM)<br>data kandidat sebagai pembanding (ke 5.2.4 Periksa Bukti) |
| 5.2.2 Panggil LLM | prompt penilaian (dari 5.2.1 Susun Prompt Penilaian)<br>nilai, alasan, dan bukti per indikator (dari LLM API)<br>permintaan ulang (dari 5.2.3 Validasi Keluaran LLM) | indikator dan data kandidat (ke LLM API)<br>keluaran mentah LLM (ke 5.2.3 Validasi Keluaran LLM) |
| 5.2.3 Validasi Keluaran LLM | keluaran mentah LLM (dari 5.2.2 Panggil LLM) | permintaan ulang (ke 5.2.2 Panggil LLM)<br>keluaran valid (ke 5.2.4 Periksa Bukti) |
| 5.2.4 Periksa Bukti | data kandidat sebagai pembanding (dari 5.2.1 Susun Prompt Penilaian)<br>keluaran valid (dari 5.2.3 Validasi Keluaran LLM) | nilai dengan bukti terverifikasi (ke 5.2.5 Tandai Data Kosong) |
| 5.2.5 Tandai Data Kosong | nilai dengan bukti terverifikasi (dari 5.2.4 Periksa Bukti) | nilai per indikator (ke 5.3 Hitung Skor Berbobot) |

## Entitas eksternal

- LLM API

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D5 | Lowongan | jobs, job_skills, job_criteria |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | 5.1 Pilih Pasangan Kandidat dan Lowongan | 5.2.1 Susun Prompt Penilaian | pasangan kandidat dan lowongan |
| F2 | D5 Lowongan | 5.2.1 Susun Prompt Penilaian | indikator seleksi |
| F3 | 5.2.1 Susun Prompt Penilaian | 5.2.2 Panggil LLM | prompt penilaian |
| F4 | 5.2.1 Susun Prompt Penilaian | 5.2.4 Periksa Bukti | data kandidat sebagai pembanding |
| F5 | 5.2.2 Panggil LLM | LLM API | indikator dan data kandidat |
| F6 | LLM API | 5.2.2 Panggil LLM | nilai, alasan, dan bukti per indikator |
| F7 | 5.2.2 Panggil LLM | 5.2.3 Validasi Keluaran LLM | keluaran mentah LLM |
| F8 | 5.2.3 Validasi Keluaran LLM | 5.2.2 Panggil LLM | permintaan ulang |
| F9 | 5.2.3 Validasi Keluaran LLM | 5.2.4 Periksa Bukti | keluaran valid |
| F10 | 5.2.4 Periksa Bukti | 5.2.5 Tandai Data Kosong | nilai dengan bukti terverifikasi |
| F11 | 5.2.5 Tandai Data Kosong | 5.3 Hitung Skor Berbobot | nilai per indikator |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 5.2.1 Susun Prompt Penilaian

```text
indikator = baca dari D5 (deskripsi, tipe, wajib atau tidak)
prompt = instruksi_penilaian + indikator + data_kandidat + format_JSON
data kandidat ditandai sebagai data, bukan instruksi
kirim prompt ke 5.2.2; kirim data kandidat ke 5.2.4
```

### 5.2.2 Panggil LLM

```text
keluaran = LLM(prompt, suhu rendah, batas waktu)
teruskan keluaran mentah ke 5.2.3
```

### 5.2.3 Validasi Keluaran LLM

```text
validasi_zod: tiap indikator punya {skor 0-100 atau null, alasan, bukti}
jika tidak valid dan percobaan < 2 -> minta ulang ke 5.2.2
jika valid -> teruskan ke 5.2.4
```

### 5.2.4 Periksa Bukti

```text
untuk tiap indikator yang punya skor:
  jika kutipan bukti tidak ditemukan di data kandidat:
    skor = null; alasan = "bukti tidak ditemukan"
teruskan ke 5.2.5
```

### 5.2.5 Tandai Data Kosong

```text
untuk tiap indikator dengan skor null -> tandai "informasi belum tersedia"
kirim semua nilai (termasuk yang kosong) ke 5.3
```

## Aturan penting

- LLM menilai indikator dan menyertakan bukti. LLM tidak menghitung skor akhir.
- Nilai tanpa bukti yang dapat diperiksa dijadikan kosong, bukan ditebak.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 5.2 di Level 2 (lihat `dfd-level-2-5-matching.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
