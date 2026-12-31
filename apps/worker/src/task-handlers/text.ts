import {
  DEFAULT_CV_TEXT_MAX_CHARS,
  sanitizeCandidateForAi,
  sanitizeTextForAi,
} from '@bridge/shared';
import type {
  WorkerCertificationRecord,
  WorkerCvRecord,
  WorkerEducationRecord,
  WorkerExperienceRecord,
  WorkerJobRecord,
  WorkerSeekerProfile,
  WorkerSkillRecord,
} from './ports.js';

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function formatDateOnly(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const trimmed = value.trim();
    if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(trimmed)) return trimmed;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
  }
  return null;
}

function line(parts: Array<string | null | undefined>): string | null {
  const clean = parts.map((part) => (part ?? '').trim()).filter(Boolean);
  return clean.length > 0 ? clean.join(' | ') : null;
}

function formatEducationList(items: unknown[]): string[] {
  const lines: string[] = [];
  for (const item of items) {
    const row = asRecord(item);
    if (!row) continue;
    const institution = nonEmptyString(row.institution);
    if (!institution) continue;
    const period = [formatDateOnly(row.start_date ?? row.startDate), formatDateOnly(row.end_date ?? row.endDate)]
      .filter(Boolean)
      .join(' - ');
    const text = line([
      institution,
      nonEmptyString(row.degree),
      nonEmptyString(row.major),
      period || null,
    ]);
    if (text) lines.push(`- ${text}`);
  }
  return lines;
}

function formatExperienceList(items: unknown[]): string[] {
  const lines: string[] = [];
  for (const item of items) {
    const row = asRecord(item);
    if (!row) continue;
    const position = nonEmptyString(row.position);
    const company = nonEmptyString(row.company_name ?? row.companyName);
    if (!position && !company) continue;
    const period = [formatDateOnly(row.start_date ?? row.startDate), formatDateOnly(row.end_date ?? row.endDate)]
      .filter(Boolean)
      .join(' - ');
    const description = nonEmptyString(row.description);
    const head = line([position, company, period || null]);
    if (head) lines.push(`- ${head}`);
    if (description) lines.push(`  ${description}`);
  }
  return lines;
}

function formatSkillList(items: unknown[]): string[] {
  const lines: string[] = [];
  for (const item of items) {
    const row = asRecord(item);
    if (!row) continue;
    const name = nonEmptyString(row.name);
    if (!name) continue;
    const level = typeof row.level === 'number' ? `level ${row.level}` : null;
    const years = typeof row.years === 'number' ? `${row.years} tahun` : null;
    const detail = line([level, years]);
    lines.push(detail ? `- ${name} (${detail})` : `- ${name}`);
  }
  return lines;
}

function formatCertificationList(items: unknown[]): string[] {
  const lines: string[] = [];
  for (const item of items) {
    const row = asRecord(item);
    if (!row) continue;
    const name = nonEmptyString(row.name);
    if (!name) continue;
    const issuer = nonEmptyString(row.issuer);
    const issued = formatDateOnly(row.issued_date ?? row.issuedDate);
    const expiry = formatDateOnly(row.expiry_date ?? row.expiryDate);
    const period =
      issued || expiry ? [issued, expiry].filter(Boolean).join(' - ') : null;
    const text = line([name, issuer, period]);
    if (text) lines.push(`- ${text}`);
  }
  return lines;
}

function joinSections(sections: Array<{ heading: string; lines: string[] }>): string {
  const chunks: string[] = [];
  for (const section of sections) {
    if (section.lines.length === 0) continue;
    chunks.push(`${section.heading}:\n${section.lines.join('\n')}`);
  }
  return chunks.join('\n\n');
}

/**
 * Mengambil teks CV dari `parsed_data` hasil ekstraksi (atau field `cv_text`
 * bila tersedia, mis. hasil review). Dipakai `embed_cv`, `analyze_cv`,
 * `classify_claims`, dan `match`.
 */
export function composeCvTextFromParsedData(parsedData: unknown): string {
  const record = asRecord(parsedData);
  if (!record) return '';

  const direct = nonEmptyString(record.cv_text ?? record.source_text ?? record.text);
  if (direct) return direct;

  const builderSummary = nonEmptyString(record.summary);
  const builderSections = asArray(record.sections)
    .map((section) => {
      const row = asRecord(section);
      if (!row) return null;
      const heading = nonEmptyString(row.heading);
      const content = nonEmptyString(row.content);
      if (!heading || !content) return null;
      return `${heading}:\n${content}`;
    })
    .filter((section): section is string => Boolean(section));
  if (builderSummary || builderSections.length > 0) {
    return [builderSummary, ...builderSections].filter(Boolean).join('\n\n');
  }

  const education = asArray(record.education ?? record.educations);
  const experience = asArray(record.experience ?? record.experiences);
  const skills = asArray(record.skills);
  const certifications = asArray(record.certifications);

  const text = joinSections([
    { heading: 'Pendidikan', lines: formatEducationList(education) },
    { heading: 'Pengalaman', lines: formatExperienceList(experience) },
    { heading: 'Keterampilan', lines: formatSkillList(skills) },
    { heading: 'Sertifikasi', lines: formatCertificationList(certifications) },
  ]);
  return text;
}

export function composeCvTextFromProfile(profile: WorkerSeekerProfile): string {
  const headerParts = [
    profile.headline ? `Ringkasan: ${profile.headline}` : null,
    profile.location ? `Lokasi: ${profile.location}` : null,
    profile.preferredJobType ? `Preferensi pekerjaan: ${profile.preferredJobType}` : null,
  ].filter((part): part is string => Boolean(part));

  const text = joinSections([
    { heading: 'Profil', lines: headerParts.map((part) => `- ${part}`) },
    {
      heading: 'Pendidikan',
      lines: formatEducationList(
        profile.educations.map((item: WorkerEducationRecord) => ({
          institution: item.institution,
          degree: item.degree,
          major: item.major,
          start_date: item.startDate,
          end_date: item.endDate,
        })),
      ),
    },
    {
      heading: 'Pengalaman',
      lines: formatExperienceList(
        profile.experiences.map((item: WorkerExperienceRecord) => ({
          position: item.position,
          company_name: item.companyName,
          description: item.description,
          start_date: item.startDate,
          end_date: item.endDate,
        })),
      ),
    },
    {
      heading: 'Keterampilan',
      lines: formatSkillList(
        profile.skills.map((item: WorkerSkillRecord) => ({
          name: item.name,
          level: item.level,
          years: item.years,
        })),
      ),
    },
    {
      heading: 'Sertifikasi',
      lines: formatCertificationList(
        profile.certifications.map((item: WorkerCertificationRecord) => ({
          name: item.name,
          issuer: item.issuer,
          issued_date: item.issuedDate,
          expiry_date: item.expiryDate,
        })),
      ),
    },
  ]);
  return text;
}

export function selectCandidateCv(
  profile: WorkerSeekerProfile,
  preferredCvId?: string,
): WorkerSeekerProfile['cvs'][number] | undefined {
  if (preferredCvId) {
    const preferred = profile.cvs.find((cv) => cv.id === preferredCvId);
    if (preferred) return preferred;
  }
  return [...profile.cvs]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .find((cv) => cv.parseStatus === 'success' && cv.deletedAt === null) ?? profile.cvs[0];
}

export function composeCvTextFromRecord(cv: WorkerCvRecord): string {
  const fromParsed = composeCvTextFromParsedData(cv.parsedData);
  return fromParsed;
}

export function prepareTextForAi(text: string, maxChars = DEFAULT_CV_TEXT_MAX_CHARS): string {
  const sanitized = sanitizeTextForAi(text.replace(/\r\n/g, '\n')).trim();
  return sanitized.slice(0, maxChars).trim();
}

/**
 * Menyusun objek kandidat tersanitasi untuk `POST /internal/v1/match/evaluate-indicators`
 * (TRD-05 §4.3): hanya field yang diizinkan kontrak + `cv_text` (maks 20.000).
 */
export function composeCandidateForAi(
  profile: WorkerSeekerProfile,
  preferredCvId?: string,
): Record<string, unknown> {
  const cv = selectCandidateCv(profile, preferredCvId);
  const parsed = asRecord(cv?.parsedData);

  const education = Array.isArray(parsed?.education)
    ? parsed.education
    : profile.educations.map((item) => ({
        institution: item.institution,
        degree: item.degree,
        major: item.major,
        start_date: formatDateOnly(item.startDate),
        end_date: formatDateOnly(item.endDate),
      }));

  const experiences = Array.isArray(parsed?.experience)
    ? parsed.experience
    : Array.isArray(parsed?.experiences)
      ? parsed.experiences
      : profile.experiences.map((item) => ({
          company_name: item.companyName,
          position: item.position,
          description: item.description,
          start_date: formatDateOnly(item.startDate),
          end_date: formatDateOnly(item.endDate),
        }));

  const skills = Array.isArray(parsed?.skills)
    ? parsed.skills
    : profile.skills.map((item) => ({
        name: item.name,
        level: item.level,
        years: item.years,
      }));

  const certifications = Array.isArray(parsed?.certifications)
    ? parsed.certifications
    : profile.certifications.map((item) => ({
        name: item.name,
        issuer: item.issuer,
        issued_date: formatDateOnly(item.issuedDate),
        expiry_date: formatDateOnly(item.expiryDate),
      }));

  let cvText = composeCvTextFromParsedData(cv?.parsedData);
  if (!cvText) cvText = composeCvTextFromProfile(profile);
  if (!cvText && profile.fullName.trim().length > 0) {
    cvText = `Kandidat: ${profile.fullName.trim()}`;
  }
  if (!cvText) cvText = 'Kandidat tanpa data CV terstruktur';

  const candidate = {
    education,
    experiences,
    skills,
    certifications,
    cv_text: cvText,
  };

  return sanitizeCandidateForAi(candidate, {
    maxTextChars: DEFAULT_CV_TEXT_MAX_CHARS,
  }) as Record<string, unknown>;
}

/**
 * Menyusun teks lowongan untuk embedding (TRD-04 §5.4): judul, tanggung jawab,
 * kualifikasi, skill, lokasi/jenis pekerjaan (tanpa atribut sensitif).
 */
export function composeJobText(job: WorkerJobRecord): string {
  const skills = job.skills.map((skill) => skill.name).filter(Boolean);
  const parts: string[] = [job.title.trim()];

  if (job.responsibilities?.trim()) {
    parts.push(`Tanggung jawab:\n${job.responsibilities.trim()}`);
  }
  if (job.qualifications?.trim()) {
    parts.push(`Kualifikasi:\n${job.qualifications.trim()}`);
  }
  if (skills.length > 0) {
    parts.push(`Keterampilan: ${skills.join(', ')}`);
  }
  const meta = [
    job.location?.trim() ? `Lokasi: ${job.location.trim()}` : null,
    job.isRemote ? 'Remote: ya' : null,
    job.jobType ? `Jenis pekerjaan: ${job.jobType}` : null,
  ].filter((item): item is string => Boolean(item));
  if (meta.length > 0) parts.push(meta.join(' | '));

  return prepareTextForAi(parts.join('\n\n'));
}

export function composeJobForAi(job: WorkerJobRecord): Record<string, unknown> {
  return {
    title: job.title,
    responsibilities: job.responsibilities,
    qualifications: job.qualifications,
    location: job.location,
    is_remote: job.isRemote,
    job_type: job.jobType,
    salary_min: job.salaryMin,
    salary_max: job.salaryMax,
    skills: job.skills.map((skill) => skill.name),
  };
}

/**
 * Data profil yang dikirim ke `POST /internal/v1/cv/build` (TRD-03 §5.5).
 * Disanitasi sebelum dikirim (FR-MAT-17).
 */
export function composeProfileForCvBuild(profile: WorkerSeekerProfile): Record<string, unknown> {
  const raw = {
    full_name: profile.fullName,
    headline: profile.headline,
    location: profile.location,
    preferred_job_type: profile.preferredJobType,
    expected_salary: profile.expectedSalary,
    educations: profile.educations.map((item) => ({
      institution: item.institution,
      degree: item.degree,
      major: item.major,
      start_date: formatDateOnly(item.startDate),
      end_date: formatDateOnly(item.endDate),
    })),
    experiences: profile.experiences.map((item) => ({
      company_name: item.companyName,
      position: item.position,
      description: item.description,
      start_date: formatDateOnly(item.startDate),
      end_date: formatDateOnly(item.endDate),
    })),
    skills: profile.skills.map((item) => ({
      name: item.name,
      level: item.level,
      years: item.years,
    })),
    certifications: profile.certifications.map((item) => ({
      name: item.name,
      issuer: item.issuer,
      issued_date: formatDateOnly(item.issuedDate),
      expiry_date: formatDateOnly(item.expiryDate),
    })),
  };
  return sanitizeCandidateForAi(raw, {
    maxTextChars: DEFAULT_CV_TEXT_MAX_CHARS,
  }) as Record<string, unknown>;
}
