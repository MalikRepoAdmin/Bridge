export const CV_SOURCES = ['upload', 'builder'] as const;

export type CvSource = (typeof CV_SOURCES)[number];

export const PARSE_STATUSES = ['pending', 'processing', 'success', 'failed'] as const;

export type ParseStatus = (typeof PARSE_STATUSES)[number];

export type CvDegree = 'sma_smk' | 'd3' | 'd4' | 's1' | 's2' | 's3';

export interface CvExtractionEducation {
  institution: string;
  degree: CvDegree | null;
  major: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface CvExtractionExperience {
  company_name: string;
  position: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface CvExtractionSkill {
  name: string;
  level: number | null;
  years: number | null;
}

export interface CvExtractionCertification {
  name: string;
  issuer: string | null;
  issued_date: string | null;
  expiry_date: string | null;
}

/** Bentuk `parsed_data` sesuai `packages/contracts/schemas/cv-extraction.schema.json`. */
export interface CvExtractionData {
  education: CvExtractionEducation[];
  experience: CvExtractionExperience[];
  skills: CvExtractionSkill[];
  certifications: CvExtractionCertification[];
}

/** Draf keluaran `POST /internal/v1/cv/build` (backend-ai) untuk CV builder. */
export interface CvBuilderDraftData {
  summary: string;
  sections: Array<{ heading: string; content: string }>;
  missing_info: string[];
}

export interface CvRecord {
  id: string;
  seekerId: string;
  /** ID pengguna pemilik profil pelamar (untuk otorisasi berkas). */
  seekerUserId: string;
  source: CvSource;
  /** Key storage privat opaque; tidak pernah dikirim langsung ke frontend. */
  fileUrl: string | null;
  /** Nama berkas tampilan (sudah disanitasi) untuk ditampilkan ke pemilik/HR. */
  fileName: string | null;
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
  fileName?: string | null;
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
  /** Daftar CV milik seeker (exclude soft-deleted, T-CV-07). */
  listCvsBySeekerId?(
    seekerId: string,
    query: { page: number; limit: number },
  ): Promise<{ data: CvRecord[]; total: number }>;
  /** Simpan koreksi parsed_data sebelum/saat approve (T-CV-04). */
  saveParsedData?(id: string, parsedData: unknown): Promise<CvRecord>;
  /** Apakah CV pernah dipakai pada lamaran (menentukan soft vs hard delete, O-18). */
  hasApplications?(cvId: string): Promise<boolean>;
  /** Soft delete baris CV (cvs.deleted_at) bila dipakai lamaran (O-18). */
  softDeleteCv?(id: string, deletedAt: Date): Promise<void>;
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

export interface CvBuilderInput {
  target_role?: string | null;
}

export interface CvTaskAccepted {
  task_id: string;
  cv_id: string;
}

export interface CvFileResponse {
  url: string;
  expires_at: string;
}

export interface CvResponse {
  id: string;
  seeker_id: string;
  source: CvSource;
  parse_status: ParseStatus;
  parsed_data: unknown | null;
  embedding_model_version: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface CvListResponse {
  data: CvResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface CvReviewResponse {
  cv_id: string;
  parse_status: ParseStatus;
  parsed_data: CvExtractionData | null;
  source_text: string | null;
  empty_fields: string[];
}

export interface CvProfileMerger {
  mergeFromCv(
    userId: string,
    parsedData: CvExtractionData,
  ): Promise<unknown>;
}
