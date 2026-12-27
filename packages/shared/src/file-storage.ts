/**
 * Port penyimpanan berkas privat (TRD-00 §7).
 *
 * Modul `core/*` hanya bergantung pada antarmuka ini; adapter Cloudinary
 * diimplementasikan di `packages/storage` dan disambungkan di `apps/*`.
 */

export type CvFileFormat = 'pdf' | 'docx';

export interface UploadPrivateMeta {
  /** ID CV pemilik berkas; folder menjadi `${baseFolder}/{cvId}`. */
  cvId?: string;
  /** Nama berkas asli (dipakai hanya untuk membaca ekstensi; tidak disimpan/dilog). */
  originalName?: string;
  /** MIME type dari klien; divalidasi terhadap ekstensi dan magic bytes. */
  mimeType?: string;
  /** Override ekstensi ('pdf' | 'docx') bila tidak berasal dari nama berkas. */
  extension?: string;
  /** Subfolder relatif tambahan di dalam base folder (opsional). */
  folder?: string;
}

export interface UploadedPrivateFile {
  /** Referensi opaque (berisi metadata Cloudinary) untuk signed URL & delete. */
  key: string;
  /** URL privat internal dari storage; JANGAN dikirim langsung ke frontend. */
  url: string;
  /** Format berkas yang terdeteksi/tersimpan. */
  format: CvFileFormat;
  /** Ukuran berkas dalam byte. */
  bytes: number;
}

export interface FileStorage {
  uploadPrivate(buffer: Buffer, meta: UploadPrivateMeta): Promise<UploadedPrivateFile>;
  getSignedUrl(key: string, ttlSec?: number): Promise<string>;
  delete(key: string): Promise<void>;
  /**
   * Mengunduh isi berkas privat untuk diproses worker (mis. ekstraksi teks CV).
   * Opsional pada port agar adapter tetap sesuai kontrak minimum TRD-00 §7.
   */
  downloadPrivate?(key: string): Promise<Buffer>;
}
