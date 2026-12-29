import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { computeWeightedScore, type ScoreInput } from '@bridge/core/matching';
import {
  CALCULATED_RISK_SIGNAL_KEYS,
  DEFAULT_RISK_SIGNAL_CONFIG,
  RISK_DISCLAIMER,
  RISK_LEVELS,
  RISK_SIGNAL_CONFIG,
  RISK_SIGNAL_KEYS,
  classifyRiskLevel,
  computeGenericDescriptionSignal,
  computeJobRiskAssessment,
  computeMissingSalarySignal,
  computePostingAgeSignal,
  computeRepostCountSignal,
  computeRiskScore,
  computeStaleApplicantsSignal,
  isInsufficientRiskData,
  resolveRiskSignalConfig,
  type JobRiskInput,
} from '@bridge/core/risk';

const DAY_MS = 86_400_000;
const NOW = new Date('2026-12-30T02:00:00.000Z');

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_MS);
}

const GOOD_DESCRIPTION =
  'Merancang, mengembangkan, dan memelihara layanan backend REST API menggunakan TypeScript, Node.js, PostgreSQL, Redis, serta mengelola pipeline CI/CD dan observabilitas untuk tim produk.';
const GOOD_QUALIFICATIONS =
  'Menguasai SQL, pengujian otomatis, Git, Docker, dan komunikasi teknis yang jelas bersama lintas fungsi.';

function healthyInput(overrides: Partial<JobRiskInput> = {}): JobRiskInput {
  return {
    jobId: 'job-1',
    title: 'Backend Engineer',
    responsibilities: GOOD_DESCRIPTION,
    qualifications: GOOD_QUALIFICATIONS,
    salaryMin: 12_000_000,
    salaryMax: 18_000_000,
    createdAt: daysAgo(4),
    skills: [{ id: 'skill-1', name: 'TypeScript' }],
    repostCount: 0,
    applications: [],
    ...overrides,
  };
}

describe('T-GJR-02 konfigurasi sinyal & bobot Risk Score (O-21)', () => {
  it('memuat semua bobot, ambang, disclaimer, dan dapat di-override tanpa memutasi default', () => {
    expect(RISK_SIGNAL_KEYS).toEqual([
      'posting_age',
      'repost_count',
      'stale_applicants',
      'missing_salary',
      'generic_description',
    ]);
    expect(CALCULATED_RISK_SIGNAL_KEYS).toEqual([...RISK_SIGNAL_KEYS]);
    expect(RISK_LEVELS).toEqual(['low', 'medium', 'high', 'insufficient_data']);
    expect(DEFAULT_RISK_SIGNAL_CONFIG).toBe(RISK_SIGNAL_CONFIG);
    expect(RISK_SIGNAL_CONFIG.weights).toEqual({
      posting_age: 20,
      repost_count: 20,
      stale_applicants: 25,
      missing_salary: 15,
      generic_description: 20,
    });
    expect(
      Object.values(RISK_SIGNAL_CONFIG.weights).reduce((sum, value) => sum + value, 0),
    ).toBe(100);
    expect(RISK_SIGNAL_CONFIG.maxScore).toBe(100);
    expect(RISK_SIGNAL_CONFIG.postingAge).toEqual({ linearDays: 30, maxDays: 60 });
    expect(RISK_SIGNAL_CONFIG.repostCount).toEqual({
      oneRepostPoints: 10,
      maxCountedReposts: 2,
      windowDays: 90,
    });
    expect(RISK_SIGNAL_CONFIG.staleApplicants.staleDays).toBe(30);
    expect(RISK_SIGNAL_CONFIG.missingSalary.oneMissingPoints).toBe(5);
    expect(RISK_SIGNAL_CONFIG.genericDescription.minCharacters).toBe(120);
    expect(RISK_SIGNAL_CONFIG.insufficientData.minPostingAgeDays).toBe(3);
    expect(RISK_SIGNAL_CONFIG.levelThresholds).toEqual({
      lowMaxExclusive: 30,
      highMinInclusive: 60,
    });
    expect(RISK_SIGNAL_CONFIG.disclaimer).toBe(RISK_DISCLAIMER);
    expect(RISK_DISCLAIMER).toContain('indikator');
    expect(RISK_DISCLAIMER).toContain('bukan tuduhan');
    expect(Object.isFrozen(RISK_SIGNAL_CONFIG)).toBe(true);
    expect(Object.isFrozen(RISK_SIGNAL_CONFIG.weights)).toBe(true);

    const custom = resolveRiskSignalConfig({
      weights: { posting_age: 35 },
      postingAge: { linearDays: 10 },
      genericDescription: { genericPhrases: ['kalimat uji'] },
      levelThresholds: { lowMaxExclusive: 20, highMinInclusive: 50 },
    });
    expect(custom.weights.posting_age).toBe(35);
    expect(custom.weights.missing_salary).toBe(15);
    expect(custom.postingAge.linearDays).toBe(10);
    expect(custom.postingAge.maxDays).toBe(60);
    expect(custom.genericDescription.genericPhrases).toEqual(['kalimat uji']);
    expect(custom.genericDescription.minCharacters).toBe(120);
    expect(custom.levelThresholds).toEqual({
      lowMaxExclusive: 20,
      highMinInclusive: 50,
    });
    expect(RISK_SIGNAL_CONFIG.weights.posting_age).toBe(20);
    expect(RISK_SIGNAL_CONFIG.postingAge.linearDays).toBe(30);
    expect(RISK_SIGNAL_CONFIG.genericDescription.genericPhrases).not.toContain(
      'kalimat uji',
    );
  });
});

describe('T-GJR-02 unit test tiap sinyal Risk Score (FR-GJR-01, FR-GJR-02)', () => {
  it('posting_age: 0–30 hari linear 0→20 poin, lalu maksimum; menerima fallback publishedAt', () => {
    const config = resolveRiskSignalConfig();

    expect(
      computePostingAgeSignal({ createdAt: daysAgo(0) }, NOW, config),
    ).toMatchObject({ key: 'posting_age', value: 0, points: 0 });
    expect(
      computePostingAgeSignal({ createdAt: daysAgo(15) }, NOW, config),
    ).toMatchObject({ key: 'posting_age', value: 15, points: 10 });
    expect(
      computePostingAgeSignal({ createdAt: daysAgo(30) }, NOW, config),
    ).toMatchObject({ key: 'posting_age', value: 30, points: 20 });
    expect(
      computePostingAgeSignal({ createdAt: daysAgo(60) }, NOW, config),
    ).toMatchObject({ key: 'posting_age', value: 60, points: 20 });
    expect(
      computePostingAgeSignal({ createdAt: daysAgo(120) }, NOW, config),
    ).toMatchObject({ key: 'posting_age', value: 120, points: 20 });
    expect(
      computePostingAgeSignal({ createdAt: new Date(NOW.getTime() + DAY_MS) }, NOW, config),
    ).toMatchObject({ key: 'posting_age', value: 0, points: 0 });

    const fallback = computePostingAgeSignal(
      { createdAt: '', publishedAt: daysAgo(15) },
      NOW,
      config,
    );
    expect(fallback.value).toBe(15);
    expect(fallback.points).toBe(10);

    const custom = resolveRiskSignalConfig({
      weights: { posting_age: 30 },
      postingAge: { linearDays: 10, maxDays: 20 },
    });
    expect(
      computePostingAgeSignal({ createdAt: daysAgo(5) }, NOW, custom).points,
    ).toBe(15);
    expect(
      computePostingAgeSignal({ createdAt: daysAgo(25) }, NOW, custom),
    ).toMatchObject({ points: 30, reason: expect.stringContaining('25 hari') });
  });

  it('repost_count: 0x=0, 1x=10, ≥2x=20 poin dan mengikuti konfigurasi', () => {
    const config = resolveRiskSignalConfig();

    expect(computeRepostCountSignal(0, config)).toMatchObject({
      key: 'repost_count',
      value: 0,
      points: 0,
      reason: 'Tidak ada riwayat publikasi ulang',
    });
    expect(computeRepostCountSignal(1, config)).toMatchObject({
      value: 1,
      points: 10,
    });
    expect(computeRepostCountSignal(2, config)).toMatchObject({
      value: 2,
      points: 20,
    });
    expect(computeRepostCountSignal(5, config)).toMatchObject({
      value: 5,
      points: 20,
    });
    expect(computeRepostCountSignal(undefined, config).points).toBe(0);
    expect(computeRepostCountSignal(-3, config).points).toBe(0);

    const custom = resolveRiskSignalConfig({
      weights: { repost_count: 30 },
      repostCount: { oneRepostPoints: 15, maxCountedReposts: 2 },
    });
    expect(computeRepostCountSignal(1, custom).points).toBe(15);
    expect(computeRepostCountSignal(2, custom).points).toBe(30);
  });

  it('stale_applicants: proporsi pelamar submitted > 30 hari (maks 25 poin)', () => {
    const config = resolveRiskSignalConfig();

    expect(computeStaleApplicantsSignal([], NOW, config)).toMatchObject({
      key: 'stale_applicants',
      value: 0,
      points: 0,
      reason: 'Belum ada pelamar',
    });
    expect(
      computeStaleApplicantsSignal(
        [{ status: 'submitted', appliedAt: daysAgo(10) }],
        NOW,
        config,
      ),
    ).toMatchObject({ value: 0, points: 0 });

    // Tepat 30 hari belum dianggap lebih tua; 30 hari + 1 ms sudah stagnan.
    expect(
      computeStaleApplicantsSignal(
        [{ status: 'submitted', appliedAt: daysAgo(30) }],
        NOW,
        config,
      ).points,
    ).toBe(0);
    expect(
      computeStaleApplicantsSignal(
        [{ status: 'submitted', appliedAt: new Date(daysAgo(30).getTime() - 1) }],
        NOW,
        config,
      ).points,
    ).toBe(25);

    // 1 dari 1 pelamar stagnan → 25 poin.
    expect(
      computeStaleApplicantsSignal(
        [{ status: 'submitted', appliedAt: daysAgo(31) }],
        NOW,
        config,
      ),
    ).toMatchObject({ value: 1, points: 25 });

    // 1 dari 2 pelamar stagnan → 12.5 poin.
    expect(
      computeStaleApplicantsSignal(
        [
          { status: 'submitted', appliedAt: daysAgo(31) },
          { status: 'submitted', appliedAt: daysAgo(5) },
        ],
        NOW,
        config,
      ),
    ).toMatchObject({ value: 1, points: 12.5 });

    // Status selain submitted tidak dihitung stagnan, tetapi tetap penyebut proporsi.
    expect(
      computeStaleApplicantsSignal(
        [
          { status: 'submitted', appliedAt: daysAgo(45) },
          { status: 'screening', appliedAt: daysAgo(45) },
          { status: 'rejected', appliedAt: daysAgo(45) },
          { status: 'interview', appliedAt: daysAgo(45) },
        ],
        NOW,
        config,
      ),
    ).toMatchObject({ value: 1, points: 6.25 });

    expect(
      computeStaleApplicantsSignal(
        [
          { status: 'submitted', appliedAt: daysAgo(40) },
          { status: 'submitted', appliedAt: daysAgo(40) },
        ],
        NOW,
        config,
      ).points,
    ).toBe(25);
  });

  it('missing_salary: keduanya kosong=15, salah satu=5, keduanya terisi=0', () => {
    const config = resolveRiskSignalConfig();

    expect(computeMissingSalarySignal({ salaryMin: null, salaryMax: null }, config)).toEqual({
      key: 'missing_salary',
      value: true,
      points: 15,
      reason: 'Rentang gaji tidak dicantumkan',
    });
    expect(computeMissingSalarySignal({}, config)).toMatchObject({
      value: true,
      points: 15,
    });
    expect(
      computeMissingSalarySignal({ salaryMin: null, salaryMax: 15_000_000 }, config),
    ).toMatchObject({ value: true, points: 5 });
    expect(
      computeMissingSalarySignal({ salaryMin: 10_000_000, salaryMax: null }, config),
    ).toMatchObject({ value: true, points: 5 });
    expect(
      computeMissingSalarySignal({ salaryMin: 10_000_000, salaryMax: 15_000_000 }, config),
    ).toEqual({
      key: 'missing_salary',
      value: false,
      points: 0,
      reason: 'Rentang gaji dicantumkan',
    });
    // Nilai 0 adalah batas gaji yang dicantumkan (bukan kosong).
    expect(
      computeMissingSalarySignal({ salaryMin: 0, salaryMax: 0 }, config).points,
    ).toBe(0);

    const custom = resolveRiskSignalConfig({
      weights: { missing_salary: 30 },
      missingSalary: { oneMissingPoints: 7 },
    });
    expect(computeMissingSalarySignal({}, custom).points).toBe(30);
    expect(
      computeMissingSalarySignal({ salaryMin: null, salaryMax: 1 }, custom).points,
    ).toBe(7);
  });

  it('generic_description: heuristik panjang (<120), skill, rasio kata unik, dan frasa generik (maks 20)', () => {
    const config = resolveRiskSignalConfig();

    expect(
      computeGenericDescriptionSignal(
        {
          responsibilities: GOOD_DESCRIPTION,
          qualifications: GOOD_QUALIFICATIONS,
          skills: [{ name: 'TypeScript' }],
        },
        config,
      ),
    ).toEqual({
      key: 'generic_description',
      value: false,
      points: 0,
      reason: 'Deskripsi lowongan cukup spesifik dan memuat keterampilan',
    });

    // Terlalu pendek tetapi punya skill → hanya poin terlalu pendek.
    const shortOnly = computeGenericDescriptionSignal(
      {
        responsibilities: 'Membuat website.',
        qualifications: 'Bisa bekerja.',
        skills: [{ name: 'HTML' }],
      },
      config,
    );
    expect(shortOnly.points).toBe(10);
    expect(shortOnly.value).toBe(true);
    expect(shortOnly.reason).toContain('terlalu pendek');

    // Panjang & unik tetapi tanpa skill → poin noSkills.
    const noSkill = computeGenericDescriptionSignal(
      {
        responsibilities: GOOD_DESCRIPTION,
        qualifications: GOOD_QUALIFICATIONS,
        skills: [],
      },
      config,
    );
    expect(noSkill.points).toBe(6);
    expect(noSkill.reason).toContain('keterampilan spesifik');

    // Terlalu pendek + tanpa skill + frasa generik → total 20 (cap).
    const allBad = computeGenericDescriptionSignal(
      {
        responsibilities: 'Melakukan pekerjaan lain yang ditentukan.',
        qualifications: '',
        skills: [],
      },
      config,
    );
    expect(allBad.points).toBe(20);
    expect(allBad.reason).toContain('terlalu pendek');
    expect(allBad.reason).toContain('keterampilan spesifik');
    expect(allBad.reason).toContain('terlalu umum');

    // Deskripsi kosong tanpa skill → 20 poin.
    expect(
      computeGenericDescriptionSignal(
        { responsibilities: null, qualifications: null, skills: [] },
        config,
      ).points,
    ).toBe(20);

    // Teks panjang berulang (rasio kata unik rendah) → +4 poin.
    const repetitive = `${'mengelola '.repeat(30)}`;
    const lowUnique = computeGenericDescriptionSignal(
      {
        responsibilities: repetitive,
        qualifications: '',
        skills: [{ name: 'Manajemen' }],
      },
      config,
    );
    expect(lowUnique.points).toBe(4);
    expect(lowUnique.reason).toContain('terlalu umum');

    // Frasa generik pada teks panjang dengan skill → +4 poin.
    const phrase = computeGenericDescriptionSignal(
      {
        responsibilities: `${GOOD_DESCRIPTION} dan lain-lain`,
        qualifications: GOOD_QUALIFICATIONS,
        skills: [{ name: 'TypeScript' }],
      },
      config,
    );
    expect(phrase.points).toBe(4);

    const custom = resolveRiskSignalConfig({
      weights: { generic_description: 50 },
      genericDescription: {
        minCharacters: 50,
        tooShortPoints: 3,
        noSkillsPoints: 2,
        genericPhrasingPoints: 1,
        minUniqueWordRatio: 0.1,
        genericPhrases: ['frasa khusus'],
      },
    });
    const customSignal = computeGenericDescriptionSignal(
      {
        responsibilities: 'Kalimat dengan frasa khusus yang cukup panjang untuk tes.',
        qualifications: '',
        skills: [{ name: 'Skill' }],
      },
      custom,
    );
    expect(customSignal.points).toBe(1);
  });
});

describe('T-GJR-02 agregasi Risk Score, level, dan AC-19/AC-20', () => {
  it('menjumlahkan sinyal, membatasi skor 0–100, dan mengklasifikasikan level', () => {
    const healthy = computeJobRiskAssessment(healthyInput(), { now: NOW });
    expect(healthy.riskLevel).toBe('low');
    expect(healthy.riskScore).toBe(2.67);
    expect(healthy.signals.map((signal) => signal.key)).toEqual([
      'posting_age',
      'repost_count',
      'stale_applicants',
      'missing_salary',
      'generic_description',
    ]);
    expect(healthy.computedAt).toEqual(NOW);
    expect(healthy.disclaimer).toBe(RISK_DISCLAIMER);

    const medium = computeRiskScore(
      {
        createdAt: daysAgo(30),
        salaryMin: null,
        salaryMax: null,
        responsibilities: 'Terlalu pendek dan lain-lain',
        qualifications: '',
        skills: [{ name: 'Skill' }],
        repostCount: 0,
        applications: [],
      },
      { now: NOW },
    );
    // posting_age 20 + missing_salary 15 + generic 14 = 49.
    expect(medium.riskScore).toBe(49);
    expect(medium.riskLevel).toBe('medium');

    const high = computeJobRiskAssessment(
      {
        createdAt: daysAgo(30),
        salaryMin: null,
        salaryMax: null,
        responsibilities: 'Terlalu pendek dan lain-lain',
        qualifications: '',
        skills: [],
        repostCount: 2,
        applications: [{ status: 'submitted', appliedAt: daysAgo(31) }],
      },
      { now: NOW },
    );
    // 20 + 20 + 25 + 15 + 20 = 100.
    expect(high.riskScore).toBe(100);
    expect(high.riskLevel).toBe('high');

    const capped = computeJobRiskAssessment(healthyInput({ salaryMin: null, salaryMax: null }), {
      now: NOW,
      config: {
        weights: {
          posting_age: 50,
          repost_count: 50,
          stale_applicants: 50,
          missing_salary: 50,
          generic_description: 50,
        },
        postingAge: { linearDays: 1 },
      },
    });
    expect(capped.riskScore).toBe(100);
    expect(capped.riskLevel).toBe('high');

    const config = resolveRiskSignalConfig();
    expect(classifyRiskLevel(0, config)).toBe('low');
    expect(classifyRiskLevel(29.99, config)).toBe('low');
    expect(classifyRiskLevel(30, config)).toBe('medium');
    expect(classifyRiskLevel(59.99, config)).toBe('medium');
    expect(classifyRiskLevel(60, config)).toBe('high');
    expect(classifyRiskLevel(100, config)).toBe('high');

    const customConfig = resolveRiskSignalConfig({
      levelThresholds: { lowMaxExclusive: 10, highMinInclusive: 20 },
    });
    expect(classifyRiskLevel(9, customConfig)).toBe('low');
    expect(classifyRiskLevel(10, customConfig)).toBe('medium');
    expect(classifyRiskLevel(20, customConfig)).toBe('high');

    // Deterministik & tidak memutasi input.
    const input = healthyInput({ responsibilities: GOOD_DESCRIPTION });
    const snapshot = JSON.stringify(input);
    const first = computeJobRiskAssessment(input, { now: NOW });
    const second = computeJobRiskAssessment(input, { now: NOW });
    expect(second).toEqual(first);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('AC-20: lowongan baru <3 hari tanpa pelamar/riwayat → insufficient_data (bukan low) dan reason "data belum cukup"', () => {
    const newJob: JobRiskInput = {
      createdAt: daysAgo(1),
      salaryMin: null,
      salaryMax: null,
      responsibilities: null,
      qualifications: null,
      skills: [],
      repostCount: 0,
      applications: [],
    };
    const config = resolveRiskSignalConfig();
    expect(isInsufficientRiskData(newJob, NOW, config)).toBe(true);

    const result = computeJobRiskAssessment(newJob, { now: NOW });
    expect(result.riskScore).toBeNull();
    expect(result.riskLevel).toBe('insufficient_data');
    expect(result.signals).toHaveLength(5);
    expect(result.signals.map((signal) => signal.key)).toEqual([
      'posting_age',
      'repost_count',
      'stale_applicants',
      'missing_salary',
      'generic_description',
    ]);
    // Sinyal yang belum dapat dinilai bertanda "data belum cukup".
    const unknownSignals = result.signals.filter((signal) =>
      ['posting_age', 'repost_count', 'stale_applicants'].includes(signal.key),
    );
    expect(unknownSignals).toHaveLength(3);
    expect(
      unknownSignals.every(
        (signal) => signal.reason === 'data belum cukup' && signal.points === 0,
      ),
    ).toBe(true);
    // Sinyal yang sudah diketahui tetap disertakan.
    expect(
      result.signals.find((signal) => signal.key === 'missing_salary'),
    ).toMatchObject({ value: true, points: 15 });
    expect(
      result.signals.find((signal) => signal.key === 'generic_description'),
    ).toMatchObject({ value: true, points: 20 });

    // Bukan insufficient bila ada pelamar atau riwayat repost.
    expect(
      computeJobRiskAssessment(
        {
          ...newJob,
          applications: [{ status: 'submitted', appliedAt: daysAgo(1) }],
        },
        { now: NOW },
      ).riskLevel,
    ).not.toBe('insufficient_data');
    expect(
      computeJobRiskAssessment({ ...newJob, repostCount: 1 }, { now: NOW }).riskLevel,
    ).not.toBe('insufficient_data');
    // Sudah 3 hari (tidak < 3) → dihitung normal.
    expect(
      computeJobRiskAssessment({ ...newJob, createdAt: daysAgo(3) }, { now: NOW })
        .riskLevel,
    ).not.toBe('insufficient_data');
    // Tanpa createdAt valid & belum ada riwayat → tetap insufficient.
    expect(
      computeJobRiskAssessment({ createdAt: 'bukan-tanggal' }, { now: NOW }).riskLevel,
    ).toBe('insufficient_data');
    // Ambang insufficient dapat dikonfigurasi.
    const customConfig = resolveRiskSignalConfig({
      insufficientData: { minPostingAgeDays: 1, minApplicants: 1, minReposts: 1 },
    });
    expect(
      computeJobRiskAssessment(newJob, { now: NOW, config: customConfig }).riskLevel,
    ).toBe('medium');
  });

  it('AC-19: Risk Score terpisah dari Fit Score dan modul risk tidak menyentuh tabel/bobot matching', () => {
    const items: ScoreInput[] = [
      {
        criterionId: 'c-1',
        description: 'Keterampilan teknis',
        weight: 30,
        isMandatory: true,
        score: 85,
        reason: 'Menguasai TypeScript',
        evidence: 'CV',
      },
      {
        criterionId: 'c-2',
        description: 'Pengalaman kerja',
        weight: 70,
        isMandatory: false,
        score: 70,
        reason: '3 tahun relevan',
        evidence: 'CV',
      },
    ];
    const itemsSnapshot = JSON.stringify(items);
    const fitBefore = computeWeightedScore(items);

    const risk = computeJobRiskAssessment(
      {
        createdAt: daysAgo(60),
        salaryMin: null,
        salaryMax: null,
        responsibilities: '',
        qualifications: '',
        skills: [],
        repostCount: 2,
        applications: [{ status: 'submitted', appliedAt: daysAgo(60) }],
      },
      { now: NOW },
    );
    expect(risk.riskLevel).toBe('high');
    expect(risk.riskScore).toBe(100);

    const fitAfter = computeWeightedScore(items);
    expect(fitAfter).toEqual(fitBefore);
    expect(JSON.stringify(items)).toBe(itemsSnapshot);
    expect(risk).not.toHaveProperty('totalScore');
    expect(risk).not.toHaveProperty('coverage');
    expect(risk).not.toHaveProperty('fitScore');
    expect(risk).not.toHaveProperty('mandatoryStatus');

    // Modul risk murni deterministik: tidak mengimpor matching/DB dan tidak
    // mereferensikan tabel atau bobot milik proses matching.
    const riskRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../../packages/core/risk',
    );
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts')) files.push(full);
      }
    };
    walk(riskRoot);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/match_results|match_criterion_scores|job_criteria/);
      expect(source).not.toContain('@bridge/core/matching');
      expect(source).not.toContain('@bridge/database');
      expect(source).not.toContain('@prisma/client');
    }
  });
});
