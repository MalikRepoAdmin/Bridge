import {
  DEFAULT_CV_TEXT_MAX_CHARS,
  sanitizeCandidateForAi,
  type CandidateSanitizerOptions,
} from '@bridge/shared';

export interface IndicatorCriterionInput {
  criterionId: string;
  type: string;
  description: string;
  isMandatory: boolean;
  /** Diterima untuk kelengkapan data, tetapi TIDAK PERNAH dikirim ke AI. */
  weight?: number;
}

export interface IndicatorScoringPayload {
  job_id: string;
  criteria: Array<{
    criterion_id: string;
    type: string;
    description: string;
    is_mandatory: boolean;
  }>;
  candidate: Record<string, unknown>;
}

export interface BuildIndicatorScoringPayloadInput {
  jobId: string;
  criteria: readonly IndicatorCriterionInput[];
  candidate: Record<string, unknown>;
  sanitizerOptions?: CandidateSanitizerOptions;
}

/**
 * Menyusun payload `POST /internal/v1/match/evaluate-indicators` (TRD-05 §4.3):
 * - bobot kriteria tidak pernah disertakan;
 * - data kandidat disanitasi dari atribut dilindungi (FR-MAT-17, AC-16);
 * - `cv_text` dibatasi maks 20.000 karakter.
 */
export function buildIndicatorScoringPayload(
  input: BuildIndicatorScoringPayloadInput,
): IndicatorScoringPayload {
  const sanitizerOptions: CandidateSanitizerOptions = {
    maxTextChars: input.sanitizerOptions?.maxTextChars ?? DEFAULT_CV_TEXT_MAX_CHARS,
    ...(input.sanitizerOptions?.protectedKeys
      ? { protectedKeys: input.sanitizerOptions.protectedKeys }
      : {}),
  };
  const candidate = sanitizeCandidateForAi(input.candidate, sanitizerOptions);

  return {
    job_id: input.jobId,
    criteria: input.criteria.map((criterion) => ({
      criterion_id: criterion.criterionId,
      type: criterion.type,
      description: criterion.description,
      is_mandatory: criterion.isMandatory,
    })),
    candidate,
  };
}
