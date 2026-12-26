# DFD Level 3: Proses 3.2 Ekstraksi Isi CV

Mengirim teks CV ke LLM untuk diubah menjadi data terstruktur (pendidikan, pengalaman, keterampilan, sertifikasi).

Ini adalah uraian proses 3.2 dari DFD Level 2 (bagian dari 3.0 Kelola CV). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  P3_1(("3.1<br/>Terima atau Susun CV"))
  P3_2_1(("3.2.1<br/>Ekstrak Teks dari Berkas"))
  P3_2_2(("3.2.2<br/>Bersihkan Teks"))
  P3_2_5(("3.2.5<br/>Catat Status Parsing"))
  P3_2_3(("3.2.3<br/>Panggil LLM untuk Ekstraksi"))
  E4["LLM API"]
  P3_2_4(("3.2.4<br/>Validasi Hasil Ekstraksi"))
  P3_3(("3.3<br/>Tinjau dan Simpan CV"))
  D4[("D4 CV")]
  P3_1 -->|"isi CV mentah"| P3_2_1
  P3_2_1 -->|"teks mentah"| P3_2_2
  P3_2_1 -->|"kegagalan baca berkas"| P3_2_5
  P3_2_2 -->|"teks bersih"| P3_2_3
  P3_2_3 -->|"teks CV untuk diekstrak"| E4
  E4 -->|"data CV terstruktur"| P3_2_3
  P3_2_3 -->|"keluaran LLM"| P3_2_4
  P3_2_4 -->|"permintaan ulang"| P3_2_3
  P3_2_4 -->|"hasil validasi"| P3_2_5
  P3_2_4 -->|"hasil ekstraksi"| P3_3
  P3_2_5 -->|"status parsing"| D4
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E4 ent
  class P3_2_1,P3_2_2,P3_2_5,P3_2_3,P3_2_4 proc
  class P3_1,P3_3 ext
```

## Alur

1. Isi CV mentah dari 3.1 masuk ke 3.2.1, yang mengambil teksnya (langsung atau lewat OCR).
2. 3.2.2 membersihkan teks dan menandainya sebagai data.
3. 3.2.3 mengirim teks ke LLM bersama skema keluaran, lalu menerima data terstruktur.
4. 3.2.4 memvalidasi keluaran. Jika tidak sesuai skema, 3.2.3 diminta mengulang satu kali.
5. 3.2.5 mencatat status parsing ke D4. Hasil yang valid diteruskan ke 3.3.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 3.2.1 Ekstrak Teks dari Berkas | Mengambil teks dari PDF, DOCX, atau gambar (OCR). |
| 3.2.2 Bersihkan Teks | Merapikan teks dan membatasi panjangnya, lalu menandainya sebagai data. |
| 3.2.3 Panggil LLM untuk Ekstraksi | Mengirim teks dan skema keluaran ke LLM, lalu menerima data terstruktur. |
| 3.2.4 Validasi Hasil Ekstraksi | Memvalidasi keluaran LLM terhadap skema. Bila tidak valid, meminta ulang satu kali. |
| 3.2.5 Catat Status Parsing | Menulis status parsing (berhasil atau gagal) ke data CV. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 3.2.1 Ekstrak Teks dari Berkas | isi CV mentah (dari 3.1 Terima atau Susun CV) | teks mentah (ke 3.2.2 Bersihkan Teks)<br>kegagalan baca berkas (ke 3.2.5 Catat Status Parsing) |
| 3.2.2 Bersihkan Teks | teks mentah (dari 3.2.1 Ekstrak Teks dari Berkas) | teks bersih (ke 3.2.3 Panggil LLM untuk Ekstraksi) |
| 3.2.3 Panggil LLM untuk Ekstraksi | teks bersih (dari 3.2.2 Bersihkan Teks)<br>data CV terstruktur (dari LLM API)<br>permintaan ulang (dari 3.2.4 Validasi Hasil Ekstraksi) | teks CV untuk diekstrak (ke LLM API)<br>keluaran LLM (ke 3.2.4 Validasi Hasil Ekstraksi) |
| 3.2.4 Validasi Hasil Ekstraksi | keluaran LLM (dari 3.2.3 Panggil LLM untuk Ekstraksi) | permintaan ulang (ke 3.2.3 Panggil LLM untuk Ekstraksi)<br>hasil validasi (ke 3.2.5 Catat Status Parsing)<br>hasil ekstraksi (ke 3.3 Tinjau dan Simpan CV) |
| 3.2.5 Catat Status Parsing | kegagalan baca berkas (dari 3.2.1 Ekstrak Teks dari Berkas)<br>hasil validasi (dari 3.2.4 Validasi Hasil Ekstraksi) | status parsing (ke D4 CV) |

## Entitas eksternal

- LLM API

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D4 | CV | cvs dan file CV di object storage |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | 3.1 Terima atau Susun CV | 3.2.1 Ekstrak Teks dari Berkas | isi CV mentah |
| F2 | 3.2.1 Ekstrak Teks dari Berkas | 3.2.2 Bersihkan Teks | teks mentah |
| F3 | 3.2.1 Ekstrak Teks dari Berkas | 3.2.5 Catat Status Parsing | kegagalan baca berkas |
| F4 | 3.2.2 Bersihkan Teks | 3.2.3 Panggil LLM untuk Ekstraksi | teks bersih |
| F5 | 3.2.3 Panggil LLM untuk Ekstraksi | LLM API | teks CV untuk diekstrak |
| F6 | LLM API | 3.2.3 Panggil LLM untuk Ekstraksi | data CV terstruktur |
| F7 | 3.2.3 Panggil LLM untuk Ekstraksi | 3.2.4 Validasi Hasil Ekstraksi | keluaran LLM |
| F8 | 3.2.4 Validasi Hasil Ekstraksi | 3.2.3 Panggil LLM untuk Ekstraksi | permintaan ulang |
| F9 | 3.2.4 Validasi Hasil Ekstraksi | 3.2.5 Catat Status Parsing | hasil validasi |
| F10 | 3.2.4 Validasi Hasil Ekstraksi | 3.3 Tinjau dan Simpan CV | hasil ekstraksi |
| F11 | 3.2.5 Catat Status Parsing | D4 CV | status parsing |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 3.2.1 Ekstrak Teks dari Berkas

```text
jika PDF berisi teks -> ambil teks langsung
jika PDF pindaian atau gambar -> jalankan OCR
jika DOCX -> baca isi dokumen
jika gagal dibaca -> kirim "kegagalan baca berkas" ke 3.2.5
selain itu -> teruskan teks mentah ke 3.2.2
```

### 3.2.2 Bersihkan Teks

```text
rapikan spasi dan encoding; buang karakter kontrol
potong teks sampai batas panjang (mis. 20.000 karakter)
bungkus teks dengan penanda data, mis. <cv> ... </cv>
teruskan teks bersih ke 3.2.3
```

### 3.2.3 Panggil LLM untuk Ekstraksi

```text
prompt = instruksi_ekstraksi + skema_JSON + teks_cv   # isi CV hanya data
keluaran = LLM(prompt) dengan batas waktu
teruskan keluaran ke 3.2.4
```

### 3.2.4 Validasi Hasil Ekstraksi

```text
hasil = validasi_zod(keluaran, skema_cv)
jika tidak valid dan percobaan < 2 -> minta ulang ke 3.2.3
jika tidak valid -> kirim status "gagal" ke 3.2.5
jika valid -> kirim hasil ke 3.3 dan status "berhasil" ke 3.2.5
```

### 3.2.5 Catat Status Parsing

```text
parse_status = berhasil atau gagal
tulis parse_status ke D4
jika gagal -> pengguna diarahkan mengisi lewat CV builder
```

## Aturan penting

- Teks CV hanya dianggap data. Instruksi di dalamnya tidak boleh mengubah perilaku LLM.
- Ekstraksi yang gagal tidak menghentikan pengguna: mereka bisa mengisi CV lewat CV builder.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 3.2 di Level 2 (lihat `dfd-level-2-3-cv.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
