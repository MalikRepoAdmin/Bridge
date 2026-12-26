# DFD Level 2: Proses 7.0 Asisten Karier

Analisis kualitas CV, skill gap, latihan wawancara, dan tanya jawab karier.

Ini adalah uraian proses 7.0 dari DFD Level 1. Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di Level 1.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P7_1(("7.1<br/>Analisis Kualitas CV"))
  D4[("D4 CV")]
  E4["LLM API"]
  P7_2(("7.2<br/>Analisis Skill Gap"))
  D2[("D2 Profil Pencari")]
  D5[("D5 Lowongan")]
  D7[("D7 Hasil Matching")]
  P7_3(("7.3<br/>Latihan Wawancara"))
  P7_4(("7.4<br/>Tanya Jawab Karier"))
  E1 -->|"permintaan analisis CV"| P7_1
  D4 -->|"data CV"| P7_1
  P7_1 -->|"CV untuk dianalisis"| E4
  E4 -->|"hasil analisis CV"| P7_1
  P7_1 -->|"saran perbaikan CV"| E1
  E1 -->|"permintaan analisis skill gap"| P7_2
  D2 -->|"keterampilan pengguna"| P7_2
  D5 -->|"syarat keterampilan lowongan"| P7_2
  D7 -->|"rincian hasil matching"| P7_2
  P7_2 -->|"daftar skill gap dan saran belajar"| E1
  E1 -->|"pilihan posisi dan jawaban latihan"| P7_3
  D5 -->|"deskripsi posisi"| P7_3
  P7_3 -->|"posisi dan jawaban pengguna"| E4
  E4 -->|"pertanyaan dan umpan balik"| P7_3
  P7_3 -->|"pertanyaan dan umpan balik wawancara"| E1
  E1 -->|"pertanyaan karier"| P7_4
  D2 -->|"profil pengguna"| P7_4
  P7_4 -->|"pertanyaan dan konteks profil"| E4
  E4 -->|"jawaban AI"| P7_4
  P7_4 -->|"jawaban dan saran karier"| E1
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E4 ent
  class P7_1,P7_2,P7_3,P7_4 proc
```

## Alur

1. Pengguna meminta analisis CV. 7.1 mengirim CV dari D4 ke LLM dan menampilkan saran perbaikan.
2. Untuk skill gap, 7.2 membandingkan keterampilan pengguna (D2) dengan syarat lowongan (D5) dan rincian matching (D7), lalu menampilkan keterampilan yang belum terpenuhi.
3. Untuk latihan wawancara, 7.3 mengambil deskripsi posisi dari D5, meminta LLM membuat pertanyaan, dan memberi umpan balik atas jawaban pengguna.
4. Untuk pertanyaan bebas, 7.4 mengirim pertanyaan dan konteks profil dari D2 ke LLM, lalu menampilkan jawabannya.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 7.1 Analisis Kualitas CV | LLM menilai struktur, kelengkapan, dan relevansi CV, lalu memberi saran perbaikan. |
| 7.2 Analisis Skill Gap | Membandingkan keterampilan pengguna dengan syarat lowongan tujuan dan menunjukkan yang belum terpenuhi. |
| 7.3 Latihan Wawancara | LLM membuat pertanyaan wawancara sesuai posisi dan memberi umpan balik atas jawaban. |
| 7.4 Tanya Jawab Karier | Menjawab pertanyaan karier dengan konteks profil pengguna. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 7.1 Analisis Kualitas CV | permintaan analisis CV (dari Pencari Kerja)<br>data CV (dari D4 CV)<br>hasil analisis CV (dari LLM API) | CV untuk dianalisis (ke LLM API)<br>saran perbaikan CV (ke Pencari Kerja) |
| 7.2 Analisis Skill Gap | permintaan analisis skill gap (dari Pencari Kerja)<br>keterampilan pengguna (dari D2 Profil Pencari)<br>syarat keterampilan lowongan (dari D5 Lowongan)<br>rincian hasil matching (dari D7 Hasil Matching) | daftar skill gap dan saran belajar (ke Pencari Kerja) |
| 7.3 Latihan Wawancara | pilihan posisi dan jawaban latihan (dari Pencari Kerja)<br>deskripsi posisi (dari D5 Lowongan)<br>pertanyaan dan umpan balik (dari LLM API) | posisi dan jawaban pengguna (ke LLM API)<br>pertanyaan dan umpan balik wawancara (ke Pencari Kerja) |
| 7.4 Tanya Jawab Karier | pertanyaan karier (dari Pencari Kerja)<br>profil pengguna (dari D2 Profil Pencari)<br>jawaban AI (dari LLM API) | pertanyaan dan konteks profil (ke LLM API)<br>jawaban dan saran karier (ke Pencari Kerja) |

## Entitas eksternal

- Pencari Kerja
- LLM API

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D2 | Profil Pencari | seeker_profiles, educations, experiences, certifications, seeker_skills, skills |
| D4 | CV | cvs dan file CV di object storage |
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D7 | Hasil Matching | match_results, match_criterion_scores |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Pencari Kerja | 7.1 Analisis Kualitas CV | permintaan analisis CV |
| F2 | D4 CV | 7.1 Analisis Kualitas CV | data CV |
| F3 | 7.1 Analisis Kualitas CV | LLM API | CV untuk dianalisis |
| F4 | LLM API | 7.1 Analisis Kualitas CV | hasil analisis CV |
| F5 | 7.1 Analisis Kualitas CV | Pencari Kerja | saran perbaikan CV |
| F6 | Pencari Kerja | 7.2 Analisis Skill Gap | permintaan analisis skill gap |
| F7 | D2 Profil Pencari | 7.2 Analisis Skill Gap | keterampilan pengguna |
| F8 | D5 Lowongan | 7.2 Analisis Skill Gap | syarat keterampilan lowongan |
| F9 | D7 Hasil Matching | 7.2 Analisis Skill Gap | rincian hasil matching |
| F10 | 7.2 Analisis Skill Gap | Pencari Kerja | daftar skill gap dan saran belajar |
| F11 | Pencari Kerja | 7.3 Latihan Wawancara | pilihan posisi dan jawaban latihan |
| F12 | D5 Lowongan | 7.3 Latihan Wawancara | deskripsi posisi |
| F13 | 7.3 Latihan Wawancara | LLM API | posisi dan jawaban pengguna |
| F14 | LLM API | 7.3 Latihan Wawancara | pertanyaan dan umpan balik |
| F15 | 7.3 Latihan Wawancara | Pencari Kerja | pertanyaan dan umpan balik wawancara |
| F16 | Pencari Kerja | 7.4 Tanya Jawab Karier | pertanyaan karier |
| F17 | D2 Profil Pencari | 7.4 Tanya Jawab Karier | profil pengguna |
| F18 | 7.4 Tanya Jawab Karier | LLM API | pertanyaan dan konteks profil |
| F19 | LLM API | 7.4 Tanya Jawab Karier | jawaban AI |
| F20 | 7.4 Tanya Jawab Karier | Pencari Kerja | jawaban dan saran karier |

## Aturan penting

- Analisis skill gap dibuat dengan perbandingan data, bukan oleh LLM, supaya hasilnya konsisten.

## Keseimbangan dengan Level 1

Aliran yang masuk dan keluar dari proses 7.0 di Level 1 muncul semuanya di diagram ini sebagai aliran dari atau ke entitas, data store, atau proses lain.
