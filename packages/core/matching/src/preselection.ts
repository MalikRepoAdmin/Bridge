export interface MatchPreselectionInput {
  jobId: string;
  eligibleSeekerIds: string[];
  applicantSeekerIds: string[];
  limit: number;
  similarityThreshold: number;
}

export interface MatchPreselectionResult {
  /** False bila lowongan belum memiliki embedding; embed_job akan memicu match ulang. */
  embeddingReady: boolean;
  seekerIds: string[];
  similarities: Record<string, number>;
}

export const DEFAULT_PRESELECT_N = 50;
/** Ambang awal cosine similarity; dapat dikalibrasi melalui SIMILARITY_THRESHOLD. */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.35;
