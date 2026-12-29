export const CV_SOURCES = ['upload', 'builder'] as const;

export type CvSource = (typeof CV_SOURCES)[number];

export const PARSE_STATUSES = ['pending', 'processing', 'success', 'failed'] as const;

export type ParseStatus = (typeof PARSE_STATUSES)[number];

export interface CvRecord {
  id: string;
  seekerId: string;
  /** ID pengguna pemilik profil pelamar (untuk otorisasi berkas). */
  seekerUserId: string;
  source: CvSource;
  /** Key storage privat opaque; tidak pernah dikirim langsung ke frontend. */
  fileUrl: string | null;
  parsedData: unknown | null;
  parseStatus: ParseStatus;
  embeddingModelVersion: string | null;
  createdAt: Date;
  deletedAt: Date | null;
}

export interface CvCreateInput {
  seekerId: string;
  source: CvSource;
  parseStatus?: ParseStatus;
  createdAt?: Date;
}

export interface CvRepository {
  /** Mengembalikan `seeker_profiles.id` milik pengguna, membuat profil kosong bila belum ada. */
  ensureSeekerProfileId(userId: string): Promise<string>;
  createCv(input: CvCreateInput): Promise<CvRecord>;
  updateFileUrl(id: string, fileUrl: string): Promise<CvRecord>;
  updateParseStatus(id: string, parseStatus: ParseStatus): Promise<void>;
  deleteCv(id: string): Promise<void>;
  findCvById(id: string): Promise<CvRecord | null>;
  /** HR hanya boleh mengakses berkas CV pelamar pada lowongan perusahaannya. */
  hasHrAccessToCv(hrUserId: string, cvId: string): Promise<boolean>;
}

export interface CvUploadInput {
  buffer: Buffer;
  originalName?: string;
  mimeType?: string;
}

export interface CvUploadContext {
  requestId?: string;
  role?: string;
}

export interface CvTaskAccepted {
  task_id: string;
  cv_id: string;
}

export interface CvFileResponse {
  url: string;
  expires_at: string;
}
