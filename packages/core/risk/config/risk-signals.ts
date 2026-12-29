/**
 * Konfigurasi sinyal & bobot Ghost-Job Risk Auditor (TRD-10 §4.1, O-21).
 *
 * Semua bobot, ambang, dan heuristik berada di file ini agar dapat dikalibrasi
 * tanpa mengubah kode kalkulator. Nilai default adalah usulan awal SRS/TRD.
 */

export const RISK_SIGNAL_KEYS = [
  'posting_age',
  'repost_count',
  'stale_applicants',
  'missing_salary',
  'generic_description',
] as const;

export type RiskSignalKey = (typeof RISK_SIGNAL_KEYS)[number];

export const RISK_LEVELS = [
  'low',
  'medium',
  'high',
  'insufficient_data',
] as const;

export type RiskLevel = (typeof RISK_LEVELS)[number];

export interface RiskSignalWeights {
  posting_age: number;
  repost_count: number;
  stale_applicants: number;
  missing_salary: number;
  generic_description: number;
}

export interface RiskSignalConfig {
  /** Skala maksimum Risk Score (0..100). */
  maxScore: number;
  /** Bobot usulan per sinyal (TRD-10 §4.1, O-21); default total 100. */
  weights: RiskSignalWeights;
  postingAge: {
    /** Lama tayang (hari) untuk mencapai poin penuh secara linear dari 0. */
    linearDays: number;
    /** Ambang hari yang dianggap sudah lama tanpa aktivitas seleksi. */
    maxDays: number;
  };
  repostCount: {
    /** Poin bila lowongan dipublikasikan ulang 1 kali. */
    oneRepostPoints: number;
    /** Jumlah publikasi ulang yang mencapai poin maksimum (>= 2x = maks). */
    maxCountedReposts: number;
    /** Jendela hari pendeteksi duplikasi/publikasi ulang. */
    windowDays: number;
  };
  staleApplicants: {
    /** Batas hari pelamar dianggap stagnan (Lampiran B: 30 hari). */
    staleDays: number;
  };
  missingSalary: {
    /** Poin bila hanya salah satu batas gaji kosong; keduanya kosong = bobot penuh. */
    oneMissingPoints: number;
  };
  genericDescription: {
    /** Panjang total minimum responsibilities + qualifications. */
    minCharacters: number;
    /** Poin bila deskripsi lebih pendek dari minCharacters. */
    tooShortPoints: number;
    /** Poin bila tidak ada job skill spesifik. */
    noSkillsPoints: number;
    /** Jumlah skill minimum agar dianggap spesifik. */
    minSkills: number;
    /** Poin bila mengandung frasa generik atau rasio kata unik rendah. */
    genericPhrasingPoints: number;
    /** Rasio kata unik minimum (unique/total) sebelum dianggap berulang. */
    minUniqueWordRatio: number;
    /** Frasa generik (huruf kecil) yang dianggap tidak spesifik. */
    genericPhrases: string[];
  };
  insufficientData: {
    /** Lowongan dianggap baru bila tayang kurang dari N hari (AC-20). */
    minPostingAgeDays: number;
    /** Jumlah pelamar minimum agar dianggap memiliki riwayat cukup. */
    minApplicants: number;
    /** Jumlah publikasi ulang minimum agar dianggap memiliki riwayat cukup. */
    minReposts: number;
  };
  levelThresholds: {
    /** Skor di bawah nilai ini = low. */
    lowMaxExclusive: number;
    /** Skor mulai nilai ini = high; di antaranya = medium. */
    highMinInclusive: number;
  };
  /** Teks indikator bukan tuduhan (FR-GJR-04). */
  disclaimer: string;
}

export const RISK_DISCLAIMER =
  'Skor risiko adalah indikator awal berbasis data lowongan dan aktivitas pelamar, bukan tuduhan. Lowongan tidak disembunyikan otomatis.';

function freezeConfig<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object') {
    for (const nested of Object.values(value as Record<string, unknown>)) {
      freezeConfig(nested);
    }
    Object.freeze(value);
  }
  return value;
}

export const RISK_SIGNAL_CONFIG: Readonly<RiskSignalConfig> = freezeConfig({
  maxScore: 100,
  weights: {
    posting_age: 20,
    repost_count: 20,
    stale_applicants: 25,
    missing_salary: 15,
    generic_description: 20,
  },
  postingAge: {
    linearDays: 30,
    maxDays: 60,
  },
  repostCount: {
    oneRepostPoints: 10,
    maxCountedReposts: 2,
    windowDays: 90,
  },
  staleApplicants: {
    staleDays: 30,
  },
  missingSalary: {
    oneMissingPoints: 5,
  },
  genericDescription: {
    minCharacters: 120,
    tooShortPoints: 10,
    noSkillsPoints: 6,
    minSkills: 1,
    genericPhrasingPoints: 4,
    minUniqueWordRatio: 0.45,
    genericPhrases: [
      'pekerjaan lain yang ditentukan',
      'tugas lain sesuai arahan',
      'segala hal yang diperlukan',
      'sesuai kebutuhan perusahaan',
      'dan lain-lain',
      'lain sebagainya',
    ],
  },
  insufficientData: {
    minPostingAgeDays: 3,
    minApplicants: 1,
    minReposts: 1,
  },
  levelThresholds: {
    lowMaxExclusive: 30,
    highMinInclusive: 60,
  },
  disclaimer: RISK_DISCLAIMER,
});

export const DEFAULT_RISK_SIGNAL_CONFIG = RISK_SIGNAL_CONFIG;

/** Alias langsung untuk tabel bobot sinyal (O-21). */
export const RISK_SIGNAL_WEIGHTS = RISK_SIGNAL_CONFIG.weights;
export const DEFAULT_RISK_SIGNAL_WEIGHTS = RISK_SIGNAL_WEIGHTS;

export interface RiskSignalConfigOverrides {
  maxScore?: number;
  weights?: Partial<RiskSignalWeights>;
  postingAge?: Partial<RiskSignalConfig['postingAge']>;
  repostCount?: Partial<RiskSignalConfig['repostCount']>;
  staleApplicants?: Partial<RiskSignalConfig['staleApplicants']>;
  missingSalary?: Partial<RiskSignalConfig['missingSalary']>;
  genericDescription?: Partial<RiskSignalConfig['genericDescription']>;
  insufficientData?: Partial<RiskSignalConfig['insufficientData']>;
  levelThresholds?: Partial<RiskSignalConfig['levelThresholds']>;
  disclaimer?: string;
}

/**
 * Menggabungkan konfigurasi default dengan override kalibrasi (O-21).
 * Tidak pernah memutasi `RISK_SIGNAL_CONFIG`.
 */
export function resolveRiskSignalConfig(
  overrides: RiskSignalConfigOverrides = {},
): RiskSignalConfig {
  return {
    maxScore: overrides.maxScore ?? RISK_SIGNAL_CONFIG.maxScore,
    weights: {
      ...RISK_SIGNAL_CONFIG.weights,
      ...overrides.weights,
    },
    postingAge: {
      ...RISK_SIGNAL_CONFIG.postingAge,
      ...overrides.postingAge,
    },
    repostCount: {
      ...RISK_SIGNAL_CONFIG.repostCount,
      ...overrides.repostCount,
    },
    staleApplicants: {
      ...RISK_SIGNAL_CONFIG.staleApplicants,
      ...overrides.staleApplicants,
    },
    missingSalary: {
      ...RISK_SIGNAL_CONFIG.missingSalary,
      ...overrides.missingSalary,
    },
    genericDescription: {
      ...RISK_SIGNAL_CONFIG.genericDescription,
      ...overrides.genericDescription,
      genericPhrases: overrides.genericDescription?.genericPhrases
        ? [...overrides.genericDescription.genericPhrases]
        : [...RISK_SIGNAL_CONFIG.genericDescription.genericPhrases],
    },
    insufficientData: {
      ...RISK_SIGNAL_CONFIG.insufficientData,
      ...overrides.insufficientData,
    },
    levelThresholds: {
      ...RISK_SIGNAL_CONFIG.levelThresholds,
      ...overrides.levelThresholds,
    },
    disclaimer: overrides.disclaimer ?? RISK_SIGNAL_CONFIG.disclaimer,
  };
}
