import { AppError } from '@bridge/shared';
import type { DraftUpdateRequest } from './schemas.js';
import type {
  ApplicationCvRecord,
  ApplicationDraftContent,
  ApplicationProfileRecord,
  CvClaimRecord,
  DraftDiffEntry,
  DraftFieldValue,
  SeekerIdentityRecord,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isPresent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return true;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function formatDate(value: Date | string | null): string | null {
  if (value === null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  return value;
}

const CLAIM_FIELD_BY_TYPE: Record<string, string> = {
  skill: 'skills',
  experience: 'experience',
  education: 'education',
  certification: 'certifications',
};

function claimSnapshot(claim: CvClaimRecord): Record<string, unknown> {
  return {
    id: claim.id,
    cv_id: claim.cvId,
    claim_type: claim.claimType,
    claim_text: claim.claimText,
    status: claim.status,
    status_label:
      claim.status === 'UNVERIFIED_CLAIM' ? 'belum terverifikasi' : String(claim.status),
    proof_url: claim.proofUrl,
    verified_at: claim.verifiedAt ? claim.verifiedAt.toISOString() : null,
    created_at: claim.createdAt.toISOString(),
  };
}

export function normalizeDraftFieldValue(raw: unknown, defaultSource = 'user'): DraftFieldValue {
  if (
    isRecord(raw) &&
    Object.prototype.hasOwnProperty.call(raw, 'value') &&
    (Object.prototype.hasOwnProperty.call(raw, 'held_claims') ||
      Object.prototype.hasOwnProperty.call(raw, 'source'))
  ) {
    const held = Array.isArray(raw.held_claims)
      ? raw.held_claims.filter((id): id is string => typeof id === 'string')
      : [];
    return {
      ...raw,
      value: raw.value ?? null,
      source: typeof raw.source === 'string' && raw.source.length > 0 ? raw.source : defaultSource,
      held_claims: [...new Set(held)],
    };
  }
  return {
    value: raw ?? null,
    source: defaultSource,
    held_claims: [],
  };
}

export function normalizeDraftContent(raw: unknown): ApplicationDraftContent {
  if (!isRecord(raw)) return {};
  const content: ApplicationDraftContent = {};
  for (const [field, value] of Object.entries(raw)) {
    content[field] = normalizeDraftFieldValue(value, 'profile');
  }
  return content;
}

export function normalizeDraftDiff(raw: unknown): DraftDiffEntry[] {
  if (!Array.isArray(raw)) return [];
  const diff: DraftDiffEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.field !== 'string') continue;
    if (item.op !== '+' && item.op !== '~' && item.op !== '-') continue;
    const heldClaimIds = Array.isArray(item.held_claim_ids)
      ? item.held_claim_ids.filter((id): id is string => typeof id === 'string')
      : [];
    diff.push({
      ...item,
      field: item.field,
      op: item.op,
      before: item.before ?? null,
      after: item.after ?? null,
      source: typeof item.source === 'string' ? item.source : null,
      held_claim_ids: [...new Set(heldClaimIds)],
      ...(heldClaimIds.length > 0 ? { held: true } : {}),
    });
  }
  return diff;
}

export function collectHeldClaimIds(content: ApplicationDraftContent): string[] {
  const ids = new Set<string>();
  for (const field of Object.values(content)) {
    for (const id of field.held_claims) ids.add(id);
  }
  return [...ids];
}

function diffEntry(
  field: string,
  op: DraftDiffEntry['op'],
  before: unknown,
  after: unknown,
  source: string,
  heldClaimIds: string[],
): DraftDiffEntry {
  return {
    field,
    op,
    before: before ?? null,
    after: after ?? null,
    source,
    held_claim_ids: [...new Set(heldClaimIds)],
    ...(heldClaimIds.length > 0 ? { held: true } : {}),
  };
}

/**
 * Safe Template Autofill (FR-AFL-01..03, AC-23): hanya mengubah fakta yang
 * tersedia dari profil + `parsed_data` CV; klaim `UNVERIFIED_CLAIM` ditahan
 * otomatis dan tidak masuk ke nilai `after` final.
 */
export function buildAutofillDraft(
  profile: ApplicationProfileRecord,
  identity: SeekerIdentityRecord,
  cv: ApplicationCvRecord,
  claims: CvClaimRecord[],
): { content: ApplicationDraftContent; diff: DraftDiffEntry[] } {
  const parsed = isRecord(cv.parsedData) ? cv.parsedData : {};
  const content: ApplicationDraftContent = {};
  const diff: DraftDiffEntry[] = [];

  const heldClaims = claims.filter((claim) => claim.status === 'UNVERIFIED_CLAIM');
  const includedClaims = claims.filter((claim) => claim.status !== 'UNVERIFIED_CLAIM');

  function heldForField(field: string): string[] {
    return heldClaims
      .filter((claim) => CLAIM_FIELD_BY_TYPE[claim.claimType] === field)
      .map((claim) => claim.id);
  }

  function addField(
    field: string,
    profileValue: unknown,
    cvValue: unknown,
    fallbackSource: string,
  ): void {
    const hasProfile = isPresent(profileValue);
    const hasCv = isPresent(cvValue);
    if (!hasProfile && !hasCv) return;

    const useCv = hasCv;
    const value = useCv ? cvValue : profileValue;
    const source = useCv ? 'cv' : fallbackSource;
    const heldIds = heldForField(field);

    content[field] = {
      value,
      source,
      held_claims: heldIds,
    };

    if (hasProfile && hasCv && !sameValue(profileValue, cvValue)) {
      diff.push(diffEntry(field, '~', profileValue, cvValue, source, heldIds));
    } else {
      diff.push(diffEntry(field, '+', null, value, source, heldIds));
    }
  }

  const parsedEducation = parsed.education ?? parsed.educations;
  const parsedExperience = parsed.experience ?? parsed.experiences;
  const parsedSkills = parsed.skills;
  const parsedCertifications = parsed.certifications;

  addField(
    'full_name',
    nonEmptyString(profile.fullName) ?? nonEmptyString(identity.fullName),
    nonEmptyString(parsed.full_name ?? parsed.fullName ?? parsed.name),
    'profile',
  );
  addField('email', nonEmptyString(identity.email), nonEmptyString(parsed.email), 'profile');
  addField('phone', nonEmptyString(profile.phone), nonEmptyString(parsed.phone), 'profile');
  addField('location', nonEmptyString(profile.location), nonEmptyString(parsed.location), 'profile');
  addField(
    'summary',
    nonEmptyString(profile.headline),
    nonEmptyString(parsed.summary ?? parsed.headline),
    'profile',
  );
  addField('expected_salary', profile.expectedSalary, parsed.expected_salary, 'profile');
  addField(
    'preferred_job_type',
    nonEmptyString(profile.preferredJobType),
    nonEmptyString(parsed.preferred_job_type),
    'profile',
  );

  addField(
    'education',
    profile.educations.map((item) => ({
      institution: item.institution,
      degree: item.degree,
      major: item.major,
      start_date: formatDate(item.startDate),
      end_date: formatDate(item.endDate),
    })),
    parsedEducation,
    'profile',
  );
  addField(
    'experience',
    profile.experiences.map((item) => ({
      company_name: item.companyName,
      position: item.position,
      description: item.description,
      start_date: formatDate(item.startDate),
      end_date: formatDate(item.endDate),
    })),
    parsedExperience,
    'profile',
  );
  addField(
    'skills',
    profile.skills.map((item) => ({
      name: item.name,
      level: item.level,
      years: item.years,
    })),
    parsedSkills,
    'profile',
  );
  addField(
    'certifications',
    profile.certifications.map((item) => ({
      name: item.name,
      issuer: item.issuer,
      issued_date: formatDate(item.issuedDate),
      expiry_date: formatDate(item.expiryDate),
    })),
    parsedCertifications,
    'profile',
  );

  if (claims.length > 0) {
    const heldIds = heldClaims.map((claim) => claim.id);
    const includedValues = includedClaims.map(claimSnapshot);
    content.claims = {
      value: includedValues,
      source: 'cv_claims',
      held_claims: heldIds,
    };
    diff.push(diffEntry('claims', '+', null, includedValues, 'cv_claims', heldIds));
  }

  return { content, diff };
}

function findDiff(diff: DraftDiffEntry[], field: string): DraftDiffEntry | undefined {
  return diff.find((entry) => entry.field === field);
}

function upsertDiff(diff: DraftDiffEntry[], entry: DraftDiffEntry): void {
  const index = diff.findIndex((item) => item.field === entry.field);
  if (index >= 0) {
    diff[index] = { ...entry };
  } else {
    diff.push(entry);
  }
}

function appendClaimToClaimsField(
  content: ApplicationDraftContent,
  claim: CvClaimRecord,
): DraftFieldValue {
  const existing =
    content.claims ??
    ({
      value: [],
      source: 'cv_claims',
      held_claims: [],
    } satisfies DraftFieldValue);
  const current = Array.isArray(existing.value) ? [...existing.value] : [];
  const snapshot = claimSnapshot(claim);
  if (
    !current.some(
      (item) => isRecord(item) && item.id === claim.id,
    )
  ) {
    current.push(snapshot);
  }
  const next: DraftFieldValue = {
    ...existing,
    value: current,
    source: 'cv_claims',
    held_claims: existing.held_claims.filter((id) => id !== claim.id),
  };
  content.claims = next;
  return next;
}

/**
 * Menerapkan aksi review draf (accept/edit/reject, lepas klaim satu per satu,
 * edit content langsung). `changed` true bila isi berubah sehingga approval
 * sebelumnya harus dibatalkan (FR-AFL-04, FR-AFL-05, AC-24).
 */
export function applyDraftChanges(
  draft: { content: ApplicationDraftContent; diff: DraftDiffEntry[] },
  input: DraftUpdateRequest,
  claims: CvClaimRecord[],
): { content: ApplicationDraftContent; diff: DraftDiffEntry[]; changed: boolean } {
  let content = normalizeDraftContent(cloneJson(draft.content));
  let diff = normalizeDraftDiff(cloneJson(draft.diff));
  let changed = false;

  const existingHeld = new Set(collectHeldClaimIds(content));
  const releaseIds = [...new Set(input.release_claim_ids ?? [])];
  if (releaseIds.length > 1) {
    throw AppError.validation('Klaim ditahan hanya dapat dilepas satu per satu', [
      {
        field: 'release_claim_ids',
        code: 'RELEASE_ONE_AT_A_TIME',
        message: 'Lepas satu klaim per permintaan',
      },
    ]);
  }
  for (const id of releaseIds) {
    if (!existingHeld.has(id)) {
      throw AppError.validation('Klaim yang diminta tidak sedang ditahan pada draf', [
        {
          field: 'release_claim_ids',
          code: 'CLAIM_NOT_HELD',
          message: `Klaim ${id} tidak sedang ditahan`,
        },
      ]);
    }
  }
  const releasedIds = new Set(releaseIds);

  if (input.content) {
    for (const [field, rawValue] of Object.entries(input.content)) {
      const previous = content[field];
      const normalized = normalizeDraftFieldValue(rawValue, 'user');
      const preservedHeld = previous
        ? previous.held_claims.filter((id) => !releasedIds.has(id))
        : normalized.held_claims.filter((id) => !releasedIds.has(id));
      const next: DraftFieldValue = {
        ...normalized,
        held_claims: preservedHeld,
      };
      const valueChanged = !previous || !sameValue(previous.value, next.value);
      if (!previous || valueChanged || previous.source !== next.source) {
        changed = true;
      }
      content[field] = next;
      if (!previous) {
        upsertDiff(
          diff,
          diffEntry(field, '+', null, next.value, next.source, preservedHeld),
        );
      } else {
        upsertDiff(
          diff,
          diffEntry(field, '~', previous.value, next.value, next.source, preservedHeld),
        );
      }
    }
  }

  for (const action of input.field_actions ?? []) {
    const field = action.field.trim();
    if (!field) continue;
    const previous = content[field];
    const previousDiff = findDiff(diff, field);

    if (action.action === 'accept') {
      if (previousDiff) {
        upsertDiff(diff, { ...previousDiff, accepted: true });
      }
      continue;
    }

    if (action.action === 'edit') {
      if (!Object.prototype.hasOwnProperty.call(action, 'value')) {
        throw AppError.validation('Nilai edit field wajib disertakan', [
          {
            field: `field_actions.${field}.value`,
            code: 'required',
            message: 'value wajib disertakan untuk action edit',
          },
        ]);
      }
      const held = previous?.held_claims.filter((id) => !releasedIds.has(id)) ?? [];
      const next: DraftFieldValue = {
        value: action.value ?? null,
        source: 'user',
        held_claims: held,
      };
      if (!previous || !sameValue(previous.value, next.value)) changed = true;
      content[field] = next;
      upsertDiff(
        diff,
        diffEntry(
          field,
          previous ? '~' : '+',
          previous?.value ?? null,
          next.value,
          'user',
          held,
        ),
      );
      continue;
    }

    // reject
    if (previous || previousDiff) {
      const before = previousDiff?.after ?? previousDiff?.before ?? previous?.value ?? null;
      const held = previous?.held_claims.filter((id) => !releasedIds.has(id)) ?? [];
      delete content[field];
      upsertDiff(diff, diffEntry(field, '-', before, null, 'user', held));
      changed = true;
    }
  }

  for (const id of releaseIds) {
    const claim = claims.find((item) => item.id === id);
    if (!claim) {
      throw AppError.validation('Klaim tidak ditemukan pada CV draf', [
        {
          field: 'release_claim_ids',
          code: 'CLAIM_NOT_FOUND',
          message: `Klaim ${id} tidak ditemukan`,
        },
      ]);
    }
    for (const [field, value] of Object.entries(content)) {
      if (!value.held_claims.includes(id)) continue;
      const nextHeld = value.held_claims.filter((claimId) => claimId !== id);
      content[field] = { ...value, held_claims: nextHeld };
      const entry = findDiff(diff, field);
      if (entry) {
        const nextEntry: DraftDiffEntry = {
          ...entry,
          held_claim_ids: entry.held_claim_ids.filter((claimId) => claimId !== id),
        };
        if (nextEntry.held_claim_ids.length === 0) delete nextEntry.held;
        upsertDiff(diff, nextEntry);
      }
      changed = true;
    }

    const claimsField = appendClaimToClaimsField(content, claim);
    const existingDiff = findDiff(diff, 'claims');
    const heldIds = claimsField.held_claims;
    const nextDiff: DraftDiffEntry = {
      field: 'claims',
      op: existingDiff && existingDiff.op !== '-' ? existingDiff.op : '+',
      before: existingDiff?.before ?? null,
      after: claimsField.value,
      source: 'cv_claims',
      held_claim_ids: heldIds,
      ...(heldIds.length > 0 ? { held: true } : {}),
    };
    upsertDiff(diff, nextDiff);
    changed = true;
  }

  return { content, diff, changed };
}
