/**
 * Port penyimpanan berkas privat (TRD-00 §7).
 *
 * Modul `core/*` hanya bergantung pada antarmuka ini; adapter Cloudinary
 * diimplementasikan di `packages/storage` dan disambungkan di `apps/*`.
 */

export type CvFileFormat = 'pdf' | 'docx';

export type CompanyLogoFormat = 'png' | 'jpg' | 'webp' | 'svg';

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

export interface UploadPublicMeta {
  /** ID perusahaan pemilik logo; folder menjadi `${logoFolder}/{companyId}`. */
  companyId?: string;
  /** Nama berkas asli (dipakai hanya untuk membaca ekstensi). */
  originalName?: string;
  /** MIME type dari klien; divalidasi terhadap ekstensi dan magic bytes. */
  mimeType?: string;
  /** Override ekstensi ('png' | 'jpg' | 'webp' | 'svg'). */
  extension?: string;
  /** Subfolder relatif tambahan di dalam folder logo. */
  folder?: string;
}

export interface UploadedPublicFile {
  /** Public ID / key berkas di storage. */
  key: string;
  /** URL publik yang dapat dikirim ke frontend. */
  url: string;
  /** Format logo yang terdeteksi/tersimpan. */
  format: CompanyLogoFormat;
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
  /**
   * Mengunggah berkas publik (mis. logo perusahaan) dan mengembalikan URL publik.
   * Opsional agar adapter privat yang ada tetap kompatibel.
   */
  uploadPublic?(buffer: Buffer, meta?: UploadPublicMeta): Promise<UploadedPublicFile>;
}
