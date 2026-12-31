import { createHash, randomBytes } from 'node:crypto';
import type { Logger } from 'pino';
import { AppError } from '@bridge/shared';
import type { SendEvidenceRequestPayload, TaskContext } from '@bridge/queue';
import { renderEmailTemplate, type EmailProvider } from '@bridge/notifications';
import { permanentTaskError } from './errors.js';
import type { WorkerTaskRepository } from './ports.js';

const EVIDENCE_TOKEN_TTL_MS = 7 * 86_400_000;

export interface SendEvidenceRequestHandlerDeps {
  repo: Pick<WorkerTaskRepository, 'findEvidenceRequestById' | 'markEvidenceRequestSent'>;
  emailProvider?: EmailProvider;
  frontendUrl?: string;
  logger?: Logger;
  now?: () => Date;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export interface SendEvidenceCoreInput {
  evidenceRequestId: string;
  /** Token mentah bila disediakan pemanggil (mis. dari approval API). */
  token?: string;
  logContext?: {
    taskId?: string;
    requestId?: string;
  };
}

export interface SendEvidenceCoreResult {
  evidenceRequestId: string;
  status: string;
  skipped: boolean;
  sentAt: string | null;
}

/**
 * Inti pengiriman permintaan bukti referensi (FR-CLM-04, TRD-11 §4.3):
 * - idempoten: status responded/declined/expired dilewati;
 * - token acak 32 byte hanya dikirim di email, DB menyimpan hash SHA-256;
 * - email dirender template `evidence_request` (Bahasa Indonesia, escaping HTML)
 *   dan dikirim via `packages/notifications` (Brevo) setelah approval.
 */
export async function executeSendEvidenceRequest(
  input: SendEvidenceCoreInput,
  deps: SendEvidenceRequestHandlerDeps,
): Promise<SendEvidenceCoreResult> {
  const evidenceRequestId = input.evidenceRequestId.trim();
  if (!evidenceRequestId) {
    throw AppError.validation('Validasi permintaan bukti gagal', [
      { field: 'evidenceRequestId', code: 'required', message: 'evidenceRequestId wajib diisi' },
    ]);
  }

  const request = await deps.repo.findEvidenceRequestById(evidenceRequestId);
  if (!request) {
    throw AppError.notFound('Permintaan bukti tidak ditemukan');
  }

  if (request.status === 'responded' || request.status === 'declined' || request.status === 'expired') {
    return {
      evidenceRequestId: request.id,
      status: request.status,
      skipped: true,
      sentAt: request.sentAt ? request.sentAt.toISOString() : null,
    };
  }

  if (!deps.emailProvider) {
    throw permanentTaskError(
      'EMAIL_PROVIDER_NOT_CONFIGURED',
      'Penyedia email belum dikonfigurasi untuk mengirim permintaan bukti',
    );
  }

  const now = (deps.now ?? (() => new Date()))();
  const providedToken =
    typeof input.token === 'string' && input.token.trim().length > 0
      ? input.token.trim()
      : null;
  const token = providedToken ?? randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const expiresAt = request.expiresAt ?? new Date(now.getTime() + EVIDENCE_TOKEN_TTL_MS);
  const sentAt = request.sentAt ?? now;
  const link = `${(deps.frontendUrl ?? 'http://localhost:5173').replace(/\/+$/, '')}/evidence/${token}`;

  const seekerName = request.claim.cv.seekerName.trim() || 'Kandidat';
  const claimText = request.claim.claimText.trim();
  const referenceName = request.referenceName.trim() || 'Bapak/Ibu';
  const note = request.message?.trim();

  const rendered = renderEmailTemplate('evidence_request', {
    referenceName,
    seekerName,
    claimText,
    ...(note ? { message: note } : {}),
    evidenceUrl: link,
    expiresAt: expiresAt.toISOString(),
  });

  await deps.emailProvider.sendEmail({
    to: request.referenceEmail,
    toName: request.referenceName,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    type: 'claim.evidence_requested',
  });

  await deps.repo.markEvidenceRequestSent(request.id, {
    tokenHash,
    expiresAt,
    sentAt,
  });

  deps.logger?.info(
    {
      event: 'send_evidence_request_sent',
      ...(input.logContext?.taskId ? { task_id: input.logContext.taskId } : {}),
      ...(input.logContext?.requestId ? { request_id: input.logContext.requestId } : {}),
      evidence_request_id: request.id,
      claim_id: request.claimId,
      status: 'sent',
    },
    'Permintaan bukti referensi dikirim',
  );

  return {
    evidenceRequestId: request.id,
    status: 'sent',
    skipped: false,
    sentAt: sentAt.toISOString(),
  };
}

/**
 * Handler `send_evidence_request` (T-CLM-04, T-NOT-04, TRD-11 §4.3).
 */
export async function runSendEvidenceRequest(
  payload: SendEvidenceRequestPayload,
  context: TaskContext<'send_evidence_request'>,
  deps: SendEvidenceRequestHandlerDeps,
): Promise<Record<string, unknown>> {
  const rawToken =
    payload.token ?? (payload as unknown as Record<string, unknown>).token;
  const result = await executeSendEvidenceRequest(
    {
      evidenceRequestId:
        typeof payload.evidenceRequestId === 'string' ? payload.evidenceRequestId : '',
      ...(typeof rawToken === 'string' ? { token: rawToken } : {}),
      logContext: { taskId: context.taskId, requestId: context.requestId },
    },
    deps,
  );

  return {
    evidence_request_id: result.evidenceRequestId,
    status: result.status,
    skipped: result.skipped,
    sent_at: result.sentAt,
  };
}
