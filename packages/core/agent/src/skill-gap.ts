export interface SkillResourceSuggestion {
  title: string;
  url?: string;
  type?: string;
}

export interface AgentSeekerSkill {
  skillId: string;
  name?: string;
  level: number | null;
  years?: number | null;
}

export interface AgentJobSkill {
  skillId: string;
  name: string;
  isRequired: boolean;
  minLevel: number | null;
}

export type SkillGapType = 'missing' | 'level_below_min' | 'level_unknown';

export interface SkillGapItem {
  skill_id: string;
  name: string;
  gap_type: SkillGapType;
  is_required: boolean;
  min_level: number | null;
  user_level: number | null;
  learning_suggestions: SkillResourceSuggestion[];
}

export interface SkillGapResult {
  job_id: string;
  gaps: SkillGapItem[];
  summary: {
    total_required: number;
    missing_required: number;
    matched: number;
  };
  note: string;
}

export function defaultLearningSuggestion(skillName: string): SkillResourceSuggestion[] {
  const name = skillName.trim() || 'keterampilan ini';
  return [
    {
      title: `Pelajari dasar ${name} dan bangun portofolio`,
      type: 'suggestion',
    },
  ];
}

/**
 * Analisis skill gap deterministik tanpa LLM (FR-AST-02, TRD-07 §3.2).
 * Membandingkan keterampilan seeker (`seeker_skills`) dengan syarat lowongan
 * (`job_skills`).
 */
export function computeSkillGap(input: {
  jobId: string;
  seekerSkills: readonly AgentSeekerSkill[];
  jobSkills: readonly AgentJobSkill[];
  learningResourcesBySkillId?: Record<string, readonly SkillResourceSuggestion[]>;
}): SkillGapResult {
  const seekerMap = new Map<string, AgentSeekerSkill>();
  for (const skill of input.seekerSkills) {
    seekerMap.set(skill.skillId, skill);
  }

  const gaps: SkillGapItem[] = [];
  for (const jobSkill of input.jobSkills) {
    const seeker = seekerMap.get(jobSkill.skillId);
    if (!seeker) {
      gaps.push({
        skill_id: jobSkill.skillId,
        name: jobSkill.name,
        gap_type: 'missing',
        is_required: jobSkill.isRequired,
        min_level: jobSkill.minLevel,
        user_level: null,
        learning_suggestions: [],
      });
    } else if (
      jobSkill.minLevel !== null &&
      seeker.level !== null &&
      seeker.level < jobSkill.minLevel
    ) {
      gaps.push({
        skill_id: jobSkill.skillId,
        name: jobSkill.name,
        gap_type: 'level_below_min',
        is_required: jobSkill.isRequired,
        min_level: jobSkill.minLevel,
        user_level: seeker.level,
        learning_suggestions: [],
      });
    } else if (jobSkill.minLevel !== null && seeker.level === null) {
      gaps.push({
        skill_id: jobSkill.skillId,
        name: jobSkill.name,
        gap_type: 'level_unknown',
        is_required: jobSkill.isRequired,
        min_level: jobSkill.minLevel,
        user_level: null,
        learning_suggestions: [],
      });
    }
  }

  gaps.sort(
    (a, b) =>
      Number(b.is_required) - Number(a.is_required) ||
      (b.min_level ?? 0) - (a.min_level ?? 0) ||
      a.name.localeCompare(b.name, 'id'),
  );

  const resolved = gaps.map((gap) => {
    const resources = input.learningResourcesBySkillId?.[gap.skill_id];
    return {
      ...gap,
      learning_suggestions:
        resources && resources.length > 0
          ? resources.map((item) => ({ ...item }))
          : defaultLearningSuggestion(gap.name),
    };
  });

  return {
    job_id: input.jobId,
    gaps: resolved,
    summary: {
      total_required: input.jobSkills.filter((skill) => skill.isRequired).length,
      missing_required: resolved.filter((gap) => gap.is_required).length,
      matched: Math.max(0, input.jobSkills.length - resolved.length),
    },
    note: 'Analisis skill gap deterministik tanpa AI.',
  };
}
