import { AppError, type ErrorDetail } from '@bridge/shared';
import {
  DEFAULT_MANDATORY_THRESHOLD,
  type MissingInfoItem,
  type ScoreInput,
  type WeightedScoreResult,
} from './types.js';

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function resolveThreshold(item: ScoreInput, fallback: number): number {
  const threshold = item.thresholdMandatory ?? fallback;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
    throw AppError.validation('Validasi ambang syarat wajib gagal', [
      {
        field: 'thresholdMandatory',
        code: 'invalid_threshold',
        message: 'thresholdMandatory harus 0–100',
      },
    ]);
  }
  return threshold;
}

function validateItems(items: ScoreInput[]): void {
  if (!Array.isArray(items)) {
    throw AppError.validation('Daftar indikator penilaian tidak valid');
  }

  const details: ErrorDetail[] = [];
  items.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      details.push({
        field: `items.${index}`,
        code: 'invalid_item',
        message: 'Indikator penilaian tidak valid',
      });
      return;
    }
    if (
      typeof item.weight !== 'number' ||
      !Number.isFinite(item.weight) ||
      item.weight < 0 ||
      item.weight > 100
    ) {
      details.push({
        field: `items.${index}.weight`,
        code: 'invalid_weight',
        message: 'Bobot indikator harus 0–100',
      });
    }
    if (
      item.score !== null &&
      (typeof item.score !== 'number' ||
        !Number.isFinite(item.score) ||
        item.score < 0 ||
        item.score > 100)
    ) {
      details.push({
        field: `items.${index}.score`,
        code: 'invalid_score',
        message: 'Skor indikator harus 0–100 atau null',
      });
    }
    if (
      item.thresholdMandatory !== undefined &&
      (typeof item.thresholdMandatory !== 'number' ||
        !Number.isFinite(item.thresholdMandatory) ||
        item.thresholdMandatory < 0 ||
        item.thresholdMandatory > 100)
    ) {
      details.push({
        field: `items.${index}.thresholdMandatory`,
        code: 'invalid_threshold',
        message: 'thresholdMandatory harus 0–100',
      });
    }
  });

  if (details.length > 0) {
    throw AppError.validation('Validasi skor indikator gagal', details);
  }
}

export interface ComputeWeightedScoreOptions {
  /** Ambang default syarat wajib bila item tidak mengisi `thresholdMandatory`. */
  thresholdMandatory?: number;
}

/**
 * Perhitungan skor akhir deterministik di backend-api (FR-MAT-09/10/11,
 * TRD-05 §4.4):
 * - `total = Σ(skor × bobot) ÷ Σ bobot indikator terisi` (0–100, 2 desimal)
 * - `score === null` dikeluarkan dari perhitungan; `score === 0` tetap dihitung
 * - `coverage` = persen bobot yang terisi
 * - `mandatoryStatus`: `not_met` bila ada syarat wajib < ambang; selain itu
 *   `unknown` bila ada syarat wajib null; selain itu `all_met`
 */
export function computeWeightedScore(
  items: ScoreInput[],
  options: ComputeWeightedScoreOptions = {},
): WeightedScoreResult {
  validateItems(items);
  const defaultThreshold =
    options.thresholdMandatory ?? DEFAULT_MANDATORY_THRESHOLD;
  if (
    !Number.isFinite(defaultThreshold) ||
    defaultThreshold < 0 ||
    defaultThreshold > 100
  ) {
    throw AppError.validation('Validasi ambang syarat wajib gagal', [
      {
        field: 'thresholdMandatory',
        code: 'invalid_threshold',
        message: 'thresholdMandatory harus 0–100',
      },
    ]);
  }

  const totalWeightKnown = items.reduce((total, item) => total + item.weight, 0);
  const filled = items.filter((item) => item.score !== null);
  const weightFilled = filled.reduce((total, item) => total + item.weight, 0);

  const coverage =
    totalWeightKnown === 0 ? 0 : round2((weightFilled / totalWeightKnown) * 100);

  const rawTotal =
    weightFilled === 0
      ? 0
      : filled.reduce((total, item) => total + (item.score as number) * item.weight, 0) /
        weightFilled;
  const totalScore = round2(rawTotal);

  const mandatory = items.filter((item) => item.isMandatory);
  let mandatoryStatus: WeightedScoreResult['mandatoryStatus'] = 'all_met';
  if (
    mandatory.some(
      (item) =>
        item.score !== null &&
        (item.score as number) < resolveThreshold(item, defaultThreshold),
    )
  ) {
    mandatoryStatus = 'not_met';
  } else if (mandatory.some((item) => item.score === null)) {
    mandatoryStatus = 'unknown';
  }

  const missingInfo: MissingInfoItem[] = items
    .filter((item) => item.score === null)
    .map((item) => ({
      criterion_id: item.criterionId,
      description: item.description,
      reason: item.reason,
    }));

  return {
    totalScore,
    coverage,
    mandatoryStatus,
    missingInfo,
  };
}

/**
 * Ringkasan deterministik buatan backend-api (bukan LLM) untuk disimpan di
 * `match_results.summary` (TRD-05 §4.4).
 */
export function buildMatchSummary(
  items: ScoreInput[],
  result: WeightedScoreResult,
  options: ComputeWeightedScoreOptions = {},
): string {
  const defaultThreshold =
    options.thresholdMandatory ?? DEFAULT_MANDATORY_THRESHOLD;
  const totalCount = items.length;
  const missingCount = result.missingInfo.length;
  const filledCount = totalCount - missingCount;
  const mandatory = items.filter((item) => item.isMandatory);
  const mandatoryMet = mandatory.filter(
    (item) =>
      item.score !== null &&
      (item.score as number) >= resolveThreshold(item, defaultThreshold),
  ).length;
  const mandatoryNotMet = mandatory.filter(
    (item) =>
      item.score !== null &&
      (item.score as number) < resolveThreshold(item, defaultThreshold),
  ).length;
  const mandatoryUnknown = mandatory.filter((item) => item.score === null).length;
  const withEvidence = items.filter(
    (item) => item.score !== null && Boolean(item.evidence?.trim()),
  ).length;

  const parts: string[] = [
    `${filledCount}/${totalCount} indikator terisi (cakupan ${result.coverage}%).`,
  ];

  if (mandatory.length === 0) {
    parts.push('Tidak ada syarat wajib.');
  } else if (result.mandatoryStatus === 'all_met') {
    parts.push(`Semua ${mandatory.length} syarat wajib terpenuhi.`);
  } else if (result.mandatoryStatus === 'not_met') {
    parts.push(
      `${mandatoryMet}/${mandatory.length} syarat wajib terpenuhi; ${mandatoryNotMet} tidak terpenuhi${mandatoryUnknown > 0 ? `; ${mandatoryUnknown} belum diketahui` : ''}.`,
    );
  } else {
    parts.push(
      `${mandatoryMet}/${mandatory.length} syarat wajib terpenuhi; ${mandatoryUnknown} belum diketahui.`,
    );
  }

  if (withEvidence > 0) {
    parts.push(`${withEvidence} indikator memiliki bukti.`);
  }
  if (missingCount > 0) {
    parts.push(`${missingCount} informasi belum tersedia.`);
  }

  return parts.join(' ');
}
