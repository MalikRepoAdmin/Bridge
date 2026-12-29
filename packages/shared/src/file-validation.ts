import type { CvFileFormat } from './file-storage.js';
import { AppError } from './errors.js';

/** Ukuran maksimal berkas CV: 5 MB (SRS Lampiran B, FR-CV-01). */
export const MAX_CV_FILE_SIZE_BYTES = 5 * 1024 * 1024;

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
