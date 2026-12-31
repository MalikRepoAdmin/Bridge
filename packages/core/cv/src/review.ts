import type { ErrorDetail } from '@bridge/shared';
import type { CvExtractionData } from './types.js';

function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  return false;
}

/**
 * Menandai bidang kosong pada hasil ekstraksi untuk ditampilkan di halaman
 * tinjau (FR-CV-09). Path menggunakan format `array[idx].field`, mis.
 * `education[0].major` dan `experience[0].start_date`.
 */
export function computeEmptyFields(parsedData: unknown): string[] {
  if (!parsedData || typeof parsedData !== 'object' || Array.isArray(parsedData)) {
    return [];
  }
  const data = parsedData as Partial<CvExtractionData>;
  const fields: string[] = [];

  if (Array.isArray(data.education)) {
    data.education.forEach((item, index) => {
      if (!item || typeof item !== 'object') return;
      for (const key of ['degree', 'major', 'start_date', 'end_date'] as const) {
        if (isBlank((item as unknown as Record<string, unknown>)[key])) {
          fields.push(`education[${index}].${key}`);
        }
      }
    });
  }

  if (Array.isArray(data.experience)) {
    data.experience.forEach((item, index) => {
      if (!item || typeof item !== 'object') return;
      for (const key of ['description', 'start_date', 'end_date'] as const) {
        if (isBlank((item as unknown as Record<string, unknown>)[key])) {
          fields.push(`experience[${index}].${key}`);
        }
      }
    });
  }

  if (Array.isArray(data.skills)) {
    data.skills.forEach((item, index) => {
      if (!item || typeof item !== 'object') return;
      for (const key of ['level', 'years'] as const) {
        if (isBlank((item as unknown as Record<string, unknown>)[key])) {
          fields.push(`skills[${index}].${key}`);
        }
      }
    });
  }

  if (Array.isArray(data.certifications)) {
    data.certifications.forEach((item, index) => {
      if (!item || typeof item !== 'object') return;
      for (const key of ['issuer', 'issued_date', 'expiry_date'] as const) {
        if (isBlank((item as unknown as Record<string, unknown>)[key])) {
          fields.push(`certifications[${index}].${key}`);
        }
      }
    });
  }

  return fields;
}

/**
 * Mengubah tanggal parsial hasil ekstraksi (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`)
 * menjadi tanggal ISO lengkap untuk perbandingan/penyimpanan.
 */
export function normalizeCvDateString(value: string): string | null {
  const trimmed = value.trim();
  if (/^\d{4}$/.test(trimmed)) return `${trimmed}-01-01`;
  if (/^\d{4}-\d{2}$/.test(trimmed)) return `${trimmed}-01`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return null;
}

function compareCvDates(start: string | null, end: string | null): boolean {
  if (!start || !end) return true;
  const normalizedStart = normalizeCvDateString(start);
  const normalizedEnd = normalizeCvDateString(end);
  if (!normalizedStart || !normalizedEnd) return false;
  return normalizedStart <= normalizedEnd;
}

/**
 * Validasi kelengkapan data sebelum disetujui & dimerge ke profil
 * (TRD-03 §5.3): pendidikan wajib memiliki jenjang, pengalaman wajib memiliki
 * `start_date` (catatan SRS §5.3.5), dan rentang tanggal harus valid.
 */
export function validateCvForProfileMerge(data: CvExtractionData): ErrorDetail[] {
  const issues: ErrorDetail[] = [];

  data.education.forEach((item, index) => {
    if (item.degree === null) {
      issues.push({
        field: `education[${index}].degree`,
        code: 'degree_required',
        message: 'Jenjang pendidikan wajib diisi sebelum menyimpan ke profil',
      });
    }
    if (!compareCvDates(item.start_date, item.end_date)) {
      issues.push({
        field: `education[${index}].end_date`,
        code: 'invalid_date_range',
        message: 'Tanggal selesai harus sama dengan atau setelah tanggal mulai',
      });
    }
  });

  data.experience.forEach((item, index) => {
    if (isBlank(item.start_date)) {
      issues.push({
        field: `experience[${index}].start_date`,
        code: 'start_date_required',
        message: 'Tanggal mulai pengalaman kerja wajib diisi sebelum menyimpan ke profil',
      });
    } else if (!compareCvDates(item.start_date, item.end_date)) {
      issues.push({
        field: `experience[${index}].end_date`,
        code: 'invalid_date_range',
        message: 'Tanggal selesai harus sama dengan atau setelah tanggal mulai',
      });
    }
  });

  data.certifications.forEach((item, index) => {
    if (!compareCvDates(item.issued_date, item.expiry_date)) {
      issues.push({
        field: `certifications[${index}].expiry_date`,
        code: 'invalid_date_range',
        message: 'Tanggal kedaluwarsa harus sama dengan atau setelah tanggal terbit',
      });
    }
  });

  return issues;
}
