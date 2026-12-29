-- DFD 3.4.4 langkah 4.4.5: simpan tanggal terbit saat lowongan menjadi `open`.
-- Kolom nullable agar draf/closed lama tetap valid.
ALTER TABLE "jobs" ADD COLUMN "published_at" TIMESTAMPTZ(6);
