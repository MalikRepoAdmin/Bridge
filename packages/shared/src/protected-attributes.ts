/**
 * Sanitasi atribut dilindungi (FR-MAT-17, NFR-PRV-08, AC-16).
 *
 * Daftar atribut terkonfigurasi di bawah ini menjadi sumber tunggal untuk
 * `backend-api` (matching, CV/embedding, asisten) dan validasi indikator
 * lowongan. `backend-ai` tetap melakukan validasi defensif di sisinya.
 */
export const PROTECTED_ATTRIBUTE_CONFIG = Object.freeze({
  gender: Object.freeze(['gender', 'sex', 'jenis_kelamin', 'jenis kelamin', 'jenisKelamin']),
  religion: Object.freeze(['religion', 'agama']),
  ethnicity: Object.freeze(['ethnicity', 'suku', 'etnis']),
  birthDate: Object.freeze([
    'birth_date',
    'date_of_birth',
    'tanggal_lahir',
    'tempat_lahir',
    'birthDate',
    'tanggal lahir',
    'tempat lahir',
    'ttl',
  ]),
  age: Object.freeze(['age', 'usia', 'umur']),
  maritalStatus: Object.freeze([
    'marital_status',
    'status_pernikahan',
    'status_perkawinan',
    'status_kawin',
    'status pernikahan',
    'status perkawinan',
  ]),
  photo: Object.freeze(['photo', 'photo_url', 'foto', 'foto_url', 'foto_diri', 'avatar']),
  disability: Object.freeze([
    'disability',
    'disabilitas',
    'difabel',
    'berkebutuhan_khusus',
    'berkebutuhan khusus',
  ]),
} as const);

export type ProtectedAttributeCategory = keyof typeof PROTECTED_ATTRIBUTE_CONFIG;

export const PROTECTED_ATTRIBUTE_KEYS: readonly string[] = Object.freeze(
  Object.values(PROTECTED_ATTRIBUTE_CONFIG).flat(),
);

export const DEFAULT_CV_TEXT_MAX_CHARS = 20_000;

export interface CandidateSanitizerOptions {
  /** Override daftar kunci yang dibuang (default: `PROTECTED_ATTRIBUTE_KEYS`). */
  protectedKeys?: readonly string[];
  /** Batas panjang teks CV setelah sanitasi (default 20.000 karakter). */
  maxTextChars?: number;
}

function normalizeAttributeKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

const DEFAULT_PROTECTED_KEY_SET = new Set(
  PROTECTED_ATTRIBUTE_KEYS.map((key) => normalizeAttributeKey(key)),
);

function resolveProtectedKeySet(protectedKeys?: readonly string[]): Set<string> {
  if (!protectedKeys) return DEFAULT_PROTECTED_KEY_SET;
  return new Set(protectedKeys.map((key) => normalizeAttributeKey(key)));
}

const PROTECTED_LABELS_SOURCE =
  'jenis\\s*kelamin|gender|sex|agama|religion|suku|ethnicity|etnis|' +
  'tempat\\s*(?:,|\\/|dan|&)?\\s*(?:tanggal|tgl\\.?)\\s*lahir|(?:tanggal|tgl\\.?|tempat)\\s*lahir|ttl|' +
  'date\\s*of\\s*birth|birth\\s*date|usia|umur|age|' +
  'status\\s*(?:pernikahan|perkawinan|kawin)|marital\\s*status|' +
  'disabilitas|disability|difabel|berkebutuhan\\s+khusus|foto(?:\\s+diri)?|photo';

const PROTECTED_STATEMENT_SOURCE =
  'jenis\\s*kelamin|berjenis\\s*kelamin|gender|sex|agama|beragama|religion|suku|ethnicity|etnis|' +
  'tanggal\\s*lahir|tgl\\.?\\s*lahir|tempat\\s*lahir|ttl|date\\s*of\\s*birth|birth\\s*date|' +
  'usia|umur|age|berusia|status\\s*(?:pernikahan|perkawinan|kawin)|marital\\s*status|' +
  'disabilitas|disability|difabel|berkebutuhan\\s+khusus|foto|photo|born\\s+(?:on|in)|lahir\\s+(?:pada|tanggal)|' +
  '(?:saya|aku)\\s+(?:adalah\\s+)?(?:perempuan|wanita|pria|laki[\\s-]laki|non-biner|nonbinary)|' +
  '(?:saya|aku)\\s+(?:(?:adalah|seorang)\\s+)?(?:muslim(?:ah)?|islam|kristen|katolik|hindu|buddha|budha|konghucu)|' +
  '(?:saya|aku)\\s+(?:sudah|belum)\\s+menikah|penyandang\\s+disabilitas';

/** Regex non-global untuk mendeteksi penyebutan atribut dilindungi pada teks. */
const PROTECTED_TERMS_REGEX = new RegExp(
  `\\b(?:${PROTECTED_STATEMENT_SOURCE})\\b`,
  'iu',
);

/** Regex non-global untuk kalimat yang menyebut atribut dilindungi. */
const PROTECTED_SENTENCE_REGEX = new RegExp(
  `\\b(?:${PROTECTED_STATEMENT_SOURCE})\\b`,
  'iu',
);

function createLabelLineRegex(): RegExp {
  return new RegExp(
    `^[ \\t]*(?:[-*•][ \\t]*)?(?:${PROTECTED_LABELS_SOURCE})[ \\t]*[:：=].*(?:\\r?\\n|$)`,
    'gim',
  );
}

/**
 * Membuang baris berlabel (`Jenis Kelamin: ...`, `Agama: ...`) dan kalimat
 * yang menyebut atribut dilindungi dari teks bebas, tanpa mengubah kalimat
 * netral lainnya.
 */
export function sanitizeTextForAi(text: string): string {
  if (typeof text !== 'string' || text.length === 0) return text;

  const withoutLabeledLines = text.replace(createLabelLineRegex(), '');
  const lines = withoutLabeledLines.split(/\r?\n/);
  const safeLines: string[] = [];

  for (const line of lines) {
    const sentences = line
      .split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}])/u)
      .filter((sentence) => !PROTECTED_SENTENCE_REGEX.test(sentence));
    if (sentences.length > 0) {
      safeLines.push(sentences.join(' '));
    }
  }

  return safeLines.join('\n');
}

function sanitizeValue(
  value: unknown,
  protectedKeys: Set<string>,
  maxTextChars: number,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, protectedKeys, maxTextChars));
  }

  if (value !== null && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const normalizedKey = normalizeAttributeKey(key);
      if (protectedKeys.has(normalizedKey)) continue;

      if (typeof item === 'string') {
        let sanitized = sanitizeTextForAi(item);
        if (normalizedKey === 'cvtext' || normalizedKey === 'text') {
          sanitized = sanitized.slice(0, maxTextChars);
        }
        output[key] = sanitized;
      } else {
        output[key] = sanitizeValue(item, protectedKeys, maxTextChars);
      }
    }
    return output;
  }

  if (typeof value === 'string') {
    return sanitizeTextForAi(value);
  }

  return value;
}

/**
 * Menghapus atribut dilindungi (jenis kelamin, agama, suku, usia/tanggal
 * lahir, status pernikahan, foto, disabilitas) dari objek profil/data
 * kandidat, baik pada kunci maupun teks bebas, serta memotong `cv_text`
 * maksimal `maxTextChars` (default 20.000 karakter).
 */
export function sanitizeCandidateForAi<T>(
  candidate: T,
  options: CandidateSanitizerOptions = {},
): T {
  const protectedKeys = resolveProtectedKeySet(options.protectedKeys);
  const requestedMax = options.maxTextChars ?? DEFAULT_CV_TEXT_MAX_CHARS;
  const maxTextChars =
    Number.isFinite(requestedMax) && requestedMax > 0
      ? Math.floor(requestedMax)
      : DEFAULT_CV_TEXT_MAX_CHARS;
  return sanitizeValue(candidate, protectedKeys, maxTextChars) as T;
}

/** Mendeteksi apakah teks memuat atribut dilindungi (mis. untuk job criteria). */
export function containsProtectedAttributeText(text: string): boolean {
  if (typeof text !== 'string' || text.trim().length === 0) return false;
  return PROTECTED_TERMS_REGEX.test(text);
}

/** Mengembalikan daftar istilah atribut dilindungi yang ditemukan pada teks. */
export function findProtectedAttributeTerms(text: string): string[] {
  if (typeof text !== 'string' || text.trim().length === 0) return [];
  const regex = new RegExp(`\\b(?:${PROTECTED_STATEMENT_SOURCE})\\b`, 'giu');
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    found.add(match[0].trim().toLowerCase());
  }
  return [...found];
}
