# DFD Level 2: Proses 3.0 Kelola CV

Unggah atau susun CV, ekstraksi isi oleh AI, peninjauan pengguna, dan pembuatan embedding.

Ini adalah uraian proses 3.0 dari DFD Level 1. Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di Level 1.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P3_1(("3.1<br/>Terima atau Susun CV"))
  D2[("D2 Profil Pencari")]
  D4[("D4 CV")]
  P3_2(("3.2<br/>Ekstraksi Isi CV"))
  E4["LLM API"]
  P3_3(("3.3<br/>Tinjau dan Simpan CV"))
  P3_4(("3.4<br/>Buat Embedding CV"))
  P5(("5.0<br/>Matching dan Ranking"))
  E1 -->|"file CV atau permintaan CV builder"| P3_1
  D2 -->|"data profil"| P3_1
  P3_1 -->|"file CV dan draf CV"| D4
  P3_1 -->|"isi CV mentah"| P3_2
  P3_2 -->|"teks CV untuk diekstrak"| E4
  E4 -->|"data CV terstruktur"| P3_2
  P3_2 -->|"status parsing"| D4
  P3_2 -->|"hasil ekstraksi"| P3_3
  P3_3 -->|"hasil ekstraksi untuk ditinjau"| E1
  E1 -->|"koreksi dan persetujuan"| P3_3
  P3_3 -->|"data CV final"| D4
  P3_3 -->|"data profil dari CV"| D2
  P3_3 -->|"CV disetujui"| P3_4
  P3_4 -->|"teks CV untuk embedding"| E4
  E4 -->|"vektor embedding"| P3_4
  P3_4 -->|"embedding CV"| D4
  P3_4 -->|"CV siap dicocokkan"| P5
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E4 ent
  class P3_1,P3_2,P3_3,P3_4 proc
  class P5 ext
```

## Alur

1. Pengguna mengunggah CV, atau meminta CV builder menyusun CV dari data profil di D2. Proses 3.1 menyimpan file atau drafnya ke D4.
2. 3.1 meneruskan isi CV ke 3.2. Proses 3.2 mengirim teks CV ke LLM dan menerima data terstruktur, lalu mencatat status parsing di D4.
3. Hasil ekstraksi dikirim ke 3.3 dan ditampilkan ke pengguna. Pengguna mengoreksi dan menyetujuinya.
4. Setelah disetujui, 3.3 menyimpan data CV final ke D4 dan memperbarui profil di D2.
5. 3.4 meminta LLM membuat embedding CV, menyimpannya ke D4, lalu memberi sinyal ke proses 5.0 bahwa CV siap dicocokkan.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 3.1 Terima atau Susun CV | Menerima file CV unggahan, atau menyusun CV dari data profil untuk CV builder. |
| 3.2 Ekstraksi Isi CV | Mengirim teks CV ke LLM untuk diubah menjadi data terstruktur (pendidikan, pengalaman, keterampilan, sertifikasi). |
| 3.3 Tinjau dan Simpan CV | Menampilkan hasil ekstraksi untuk ditinjau, lalu menyimpan data final ke CV dan memperbarui profil. |
| 3.4 Buat Embedding CV | Membuat vektor embedding dari CV yang sudah disetujui untuk pencarian kemiripan. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 3.1 Terima atau Susun CV | file CV atau permintaan CV builder (dari Pencari Kerja)<br>data profil (dari D2 Profil Pencari) | file CV dan draf CV (ke D4 CV)<br>isi CV mentah (ke 3.2 Ekstraksi Isi CV) |
| 3.2 Ekstraksi Isi CV | isi CV mentah (dari 3.1 Terima atau Susun CV)<br>data CV terstruktur (dari LLM API) | teks CV untuk diekstrak (ke LLM API)<br>status parsing (ke D4 CV)<br>hasil ekstraksi (ke 3.3 Tinjau dan Simpan CV) |
| 3.3 Tinjau dan Simpan CV | hasil ekstraksi (dari 3.2 Ekstraksi Isi CV)<br>koreksi dan persetujuan (dari Pencari Kerja) | hasil ekstraksi untuk ditinjau (ke Pencari Kerja)<br>data CV final (ke D4 CV)<br>data profil dari CV (ke D2 Profil Pencari)<br>CV disetujui (ke 3.4 Buat Embedding CV) |
| 3.4 Buat Embedding CV | CV disetujui (dari 3.3 Tinjau dan Simpan CV)<br>vektor embedding (dari LLM API) | teks CV untuk embedding (ke LLM API)<br>embedding CV (ke D4 CV)<br>CV siap dicocokkan (ke 5.0 Matching dan Ranking) |

## Entitas eksternal

- Pencari Kerja
- LLM API

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D2 | Profil Pencari | seeker_profiles, educations, experiences, certifications, seeker_skills, skills |
| D4 | CV | cvs dan file CV di object storage |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Pencari Kerja | 3.1 Terima atau Susun CV | file CV atau permintaan CV builder |
| F2 | D2 Profil Pencari | 3.1 Terima atau Susun CV | data profil |
| F3 | 3.1 Terima atau Susun CV | D4 CV | file CV dan draf CV |
| F4 | 3.1 Terima atau Susun CV | 3.2 Ekstraksi Isi CV | isi CV mentah |
| F5 | 3.2 Ekstraksi Isi CV | LLM API | teks CV untuk diekstrak |
| F6 | LLM API | 3.2 Ekstraksi Isi CV | data CV terstruktur |
| F7 | 3.2 Ekstraksi Isi CV | D4 CV | status parsing |
| F8 | 3.2 Ekstraksi Isi CV | 3.3 Tinjau dan Simpan CV | hasil ekstraksi |
| F9 | 3.3 Tinjau dan Simpan CV | Pencari Kerja | hasil ekstraksi untuk ditinjau |
| F10 | Pencari Kerja | 3.3 Tinjau dan Simpan CV | koreksi dan persetujuan |
| F11 | 3.3 Tinjau dan Simpan CV | D4 CV | data CV final |
| F12 | 3.3 Tinjau dan Simpan CV | D2 Profil Pencari | data profil dari CV |
| F13 | 3.3 Tinjau dan Simpan CV | 3.4 Buat Embedding CV | CV disetujui |
| F14 | 3.4 Buat Embedding CV | LLM API | teks CV untuk embedding |
| F15 | LLM API | 3.4 Buat Embedding CV | vektor embedding |
| F16 | 3.4 Buat Embedding CV | D4 CV | embedding CV |
| F17 | 3.4 Buat Embedding CV | 5.0 Matching dan Ranking | CV siap dicocokkan |

## Diurai di Level 3

| Sub-proses | File |
|---|---|
| 3.2 Ekstraksi Isi CV | `dfd-level-3-3-2-ekstraksi-cv.md` |
| 3.3 Tinjau dan Simpan CV | `dfd-level-3-3-3-tinjau-simpan-cv.md` |

## Aturan penting

- Hasil ekstraksi AI tidak langsung disimpan. Pengguna harus meninjau dan menyetujuinya dulu.
- Isi CV diperlakukan sebagai data, bukan instruksi, untuk mencegah penyisipan perintah ke LLM.

## Keseimbangan dengan Level 1

Aliran yang masuk dan keluar dari proses 3.0 di Level 1 muncul semuanya di diagram ini sebagai aliran dari atau ke entitas, data store, atau proses lain.
