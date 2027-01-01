import type { CompanyLogoFormat, CvFileFormat } from './file-storage.js';
import { AppError } from './errors.js';

/** Ukuran maksimal berkas CV: 5 MB (SRS Lampiran B, FR-CV-01). */
export const MAX_CV_FILE_SIZE_BYTES = 5 * 1024 * 1024;

/** Ukuran maksimal logo perusahaan: 2 MB (FE-BE-API-GAPS §2.3). */
export const MAX_COMPANY_LOGO_SIZE_BYTES = 2 * 1024 * 1024;

export const CV_ALLOWED_EXTENSIONS: readonly CvFileFormat[] = ['pdf', 'docx'];

export const CV_MIME_TYPES: Readonly<Record<CvFileFormat, string>> = Object.freeze({
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});

export interface CvUploadValidationInput {
  buffer: Buffer;
  /** Nama berkas asli; dipakai untuk membaca ekstensi (tidak disimpan/dilog). */
  originalName?: string;
  /** MIME type dari klien; bila diberikan harus sesuai ekstensi. */
  mimeType?: string;
  /** Ekstensi eksplisit (mis. 'pdf' / 'docx' / '.pdf'). */
  extension?: string;
  /** Override batas ukuran (byte), default 5 MB. */
  maxSizeBytes?: number;
}

export interface CvUploadValidationResult {
  extension: CvFileFormat;
  mimeType: string;
  sizeBytes: number;
}

function normalizeExtension(value: string): string {
  return value.trim().replace(/^\./, '').toLowerCase();
}

function extractExtension(input: CvUploadValidationInput): string {
  if (input.extension !== undefined) {
    return normalizeExtension(input.extension);
  }

  const originalName = input.originalName?.trim();
  if (originalName) {
    const dotIndex = originalName.lastIndexOf('.');
    if (dotIndex > 0 && dotIndex < originalName.length - 1) {
      return normalizeExtension(originalName.slice(dotIndex + 1));
    }
  }

  return '';
}

export function hasPdfMagicBytes(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}

export function hasDocxMagicBytes(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

/**
 * Validasi unggahan CV sesuai TRD-00 §7 dan TRD-03 §4/§5.1:
 * - ukuran maksimal 5 MB → `413 PAYLOAD_TOO_LARGE`
 * - ekstensi `.pdf`/`.docx` dan MIME yang sesuai → `415 UNSUPPORTED_MEDIA_TYPE`
 * - magic bytes (`%PDF-` / `PK\x03\x04`) sesuai ekstensi → `422 VALIDATION_ERROR`
 */
export function validateCvUpload(input: CvUploadValidationInput): CvUploadValidationResult {
  if (!Buffer.isBuffer(input.buffer) || input.buffer.length === 0) {
    throw AppError.validation('Berkas kosong atau tidak valid', [
      { field: 'file', code: 'required', message: 'Berkas wajib diisi' },
    ]);
  }

  const maxSizeBytes = input.maxSizeBytes ?? MAX_CV_FILE_SIZE_BYTES;
  if (input.buffer.length > maxSizeBytes) {
    const maxMb = Math.round((maxSizeBytes / (1024 * 1024)) * 10) / 10;
    throw AppError.payloadTooLarge(`Ukuran berkas melebihi batas ${maxMb} MB`, [
      { field: 'file', code: 'too_large', message: `Ukuran maksimal ${maxMb} MB` },
    ]);
  }

  const extension = extractExtension(input);
  if (!CV_ALLOWED_EXTENSIONS.includes(extension as CvFileFormat)) {
    throw AppError.unsupportedMediaType('Format berkas harus PDF atau DOCX', [
      {
        field: 'file',
        code: 'unsupported_extension',
        message: 'Ekstensi yang diizinkan: .pdf, .docx',
      },
    ]);
  }

  const format = extension as CvFileFormat;
  const expectedMime = CV_MIME_TYPES[format];

  if (input.mimeType !== undefined && input.mimeType.trim() !== '') {
    if (input.mimeType.trim().toLowerCase() !== expectedMime) {
      throw AppError.unsupportedMediaType(
        `MIME type tidak sesuai untuk berkas ${format.toUpperCase()}`,
        [
          {
            field: 'file',
            code: 'unsupported_mime',
            message: `MIME type harus ${expectedMime}`,
          },
        ],
      );
    }
  }

  const magicMatches = format === 'pdf' ? hasPdfMagicBytes(input.buffer) : hasDocxMagicBytes(input.buffer);
  if (!magicMatches) {
    throw AppError.validation(`Isi berkas tidak sesuai format ${format.toUpperCase()}`, [
      {
        field: 'file',
        code: 'invalid_magic_bytes',
        message: 'Isi berkas tidak sesuai dengan ekstensi/MIME yang diklaim',
      },
    ]);
  }

  return {
    extension: format,
    mimeType: expectedMime,
    sizeBytes: input.buffer.length,
  };
}

export const COMPANY_LOGO_ALLOWED_EXTENSIONS: readonly CompanyLogoFormat[] = [
  'png',
  'jpg',
  'webp',
  'svg',
];

export const COMPANY_LOGO_MIME_TYPES: Readonly<Record<CompanyLogoFormat, string>> = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
});

export interface CompanyLogoUploadValidationInput {
  buffer: Buffer;
  originalName?: string;
  mimeType?: string;
  extension?: string;
  maxSizeBytes?: number;
}

export interface CompanyLogoUploadValidationResult {
  extension: CompanyLogoFormat;
  mimeType: string;
  sizeBytes: number;
}

function normalizeLogoExtension(value: string): string {
  const normalized = value.trim().replace(/^\./, '').toLowerCase();
  return normalized === 'jpeg' ? 'jpg' : normalized;
}

function inferLogoExtensionFromMime(mimeType: string | undefined): string {
  const normalized = mimeType?.trim().toLowerCase();
  if (!normalized) return '';
  if (normalized === 'image/png') return 'png';
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'jpg';
  if (normalized === 'image/webp') return 'webp';
  if (normalized === 'image/svg+xml') return 'svg';
  return '';
}

function extractLogoExtension(input: CompanyLogoUploadValidationInput): string {
  if (input.extension !== undefined) {
    return normalizeLogoExtension(input.extension);
  }
  const originalName = input.originalName?.trim();
  if (originalName) {
    const dotIndex = originalName.lastIndexOf('.');
    if (dotIndex > 0 && dotIndex < originalName.length - 1) {
      return normalizeLogoExtension(originalName.slice(dotIndex + 1));
    }
  }
  return inferLogoExtensionFromMime(input.mimeType);
}

export function hasPngMagicBytes(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  );
}

export function hasJpegMagicBytes(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

export function hasWebpMagicBytes(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

export function isSafeSvgBuffer(buffer: Buffer): boolean {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '').trimStart();
  const head = text.slice(0, 4096).toLowerCase();
  if (!head.includes('<svg')) return false;
  if (!(head.startsWith('<svg') || head.startsWith('<?xml'))) return false;
  if (head.includes('<script') || head.includes('javascript:') || head.includes('<!entity')) {
    return false;
  }
  return true;
}

/**
 * Validasi unggahan logo perusahaan (FE-BE-API-GAPS §2.3):
 * - field `file`, maks 2 MB → `413 PAYLOAD_TOO_LARGE`
 * - format PNG/JPG/WEBP/SVG → `415 UNSUPPORTED_MEDIA_TYPE`
 * - magic bytes / konten SVG aman → `422 VALIDATION_ERROR`
 */
export function validateCompanyLogoUpload(
  input: CompanyLogoUploadValidationInput,
): CompanyLogoUploadValidationResult {
  if (!Buffer.isBuffer(input.buffer) || input.buffer.length === 0) {
    throw AppError.validation('Berkas logo kosong atau tidak valid', [
      { field: 'file', code: 'required', message: 'Berkas logo wajib diisi' },
    ]);
  }

  const maxSizeBytes = input.maxSizeBytes ?? MAX_COMPANY_LOGO_SIZE_BYTES;
  if (input.buffer.length > maxSizeBytes) {
    const maxMb = Math.round((maxSizeBytes / (1024 * 1024)) * 10) / 10;
    throw AppError.payloadTooLarge(`Ukuran logo melebihi batas ${maxMb} MB`, [
      { field: 'file', code: 'too_large', message: `Ukuran maksimal ${maxMb} MB` },
    ]);
  }

  const extension = extractLogoExtension(input);
  if (!COMPANY_LOGO_ALLOWED_EXTENSIONS.includes(extension as CompanyLogoFormat)) {
    throw AppError.unsupportedMediaType('Format logo harus PNG, JPG, WEBP, atau SVG', [
      {
        field: 'file',
        code: 'unsupported_extension',
        message: 'Ekstensi yang diizinkan: .png, .jpg, .jpeg, .webp, .svg',
      },
    ]);
  }

  const format = extension as CompanyLogoFormat;
  const expectedMime = COMPANY_LOGO_MIME_TYPES[format];
  if (input.mimeType !== undefined && input.mimeType.trim() !== '') {
    const normalizedMime = input.mimeType.trim().toLowerCase();
    const acceptedMimes =
      format === 'jpg' ? ['image/jpeg', 'image/jpg'] : [expectedMime];
    if (!acceptedMimes.includes(normalizedMime)) {
      throw AppError.unsupportedMediaType(
        `MIME type tidak sesuai untuk logo ${format.toUpperCase()}`,
        [
          {
            field: 'file',
            code: 'unsupported_mime',
            message: `MIME type harus ${expectedMime}`,
          },
        ],
      );
    }
  }

  const magicMatches =
    format === 'png'
      ? hasPngMagicBytes(input.buffer)
      : format === 'jpg'
        ? hasJpegMagicBytes(input.buffer)
        : format === 'webp'
          ? hasWebpMagicBytes(input.buffer)
          : isSafeSvgBuffer(input.buffer);
  if (!magicMatches) {
    throw AppError.validation(`Isi berkas tidak sesuai format logo ${format.toUpperCase()}`, [
      {
        field: 'file',
        code: 'invalid_magic_bytes',
        message: 'Isi berkas tidak sesuai dengan format atau mengandung elemen tidak aman',
      },
    ]);
  }

  return {
    extension: format,
    mimeType: expectedMime,
    sizeBytes: input.buffer.length,
  };
}
