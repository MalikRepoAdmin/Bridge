import type { Logger } from 'pino';
import type { AgentActionPayload, TaskContext } from '@bridge/queue';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import { enqueueMatchTrigger } from '@bridge/core/matching';
import {
  AppError,
  type TaskQueuePort,
} from '@bridge/shared';
import type { EmailProvider } from '@bridge/notifications';
import {
  errorCodeOf,
  errorMessageOf,
  isFinalAttempt,
  isPermanentTaskError,
  permanentTaskError,
} from './errors.js';
import type { WorkerTaskRepository } from './ports.js';
import { executeSendEvidenceRequest } from './send-evidence-request.js';

const EXECUTABLE_TOOLS = new Set(['send_application', 'send_evidence_request']);

export interface AgentActionHandlerDeps {
  repo: WorkerTaskRepository;
  taskQueue?: TaskQueuePort;
  emailProvider?: EmailProvider;
  frontendUrl?: string;
  logger?: Logger;
  now?: () => Date;
}

function requireArgString(
  args: Record<string, unknown>,
  field: string,
): string {
  const value = args[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw AppError.validation(`Argumen aksi agen tidak valid (${field})`, [
      { field, code: 'required', message: `${field} wajib diisi` },
    ]);
  }
  return value.trim();
}

function optionalArgString(
  args: Record<string, unknown>,
  field: string,
): string | null {
  const value = args[field];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function executeSendApplication(
  args: Record<string, unknown>,
  actionUserId: string,
  context: TaskContext<'agent_action'>,
  deps: AgentActionHandlerDeps,
): Promise<Record<string, unknown>> {
  const jobId = requireArgString(args, 'job_id');
  const cvId = requireArgString(args, 'cv_id');
  const draftId = optionalArgString(args, 'draft_id');
  const coverLetter = optionalArgString(args, 'cover_letter');
  const now = (deps.now ?? (() => new Date()))();

  const cv = await deps.repo.findCvOwnership(cvId);
  if (!cv || cv.deletedAt) {
    throw AppError.notFound('CV tidak ditemukan');
  }
  if (cv.seekerUserId !== actionUserId) {
    throw AppError.forbidden('CV bukan milik pengguna yang menyetujui aksi');
  }
  if (cv.parseStatus !== 'success') {
    throw AppError.validation('CV belum berhasil diproses', [
      { field: 'cv_id', code: 'CV_NOT_READY', message: 'CV harus berstatus success' },
    ]);
  }

  const job = await deps.repo.findJobDetailById(jobId);
  if (!job) {
    throw AppError.notFound('Lowongan tidak ditemukan');
  }
  if (job.status !== 'open') {
    throw AppError.conflict('Lowongan tidak berstatus open');
  }

  if (draftId) {
    const draft = await deps.repo.findApplicationDraftById(draftId);
    if (!draft) {
      throw AppError.notFound('Draf lamaran tidak ditemukan');
    }
    if (draft.seekerId !== cv.seekerId || draft.jobId !== job.id) {
      throw AppError.forbidden('Draf lamaran tidak sesuai dengan lowongan/CV');
    }
    if (draft.status !== 'approved' || !draft.approvedAt) {
      throw new AppError('DRAFT_NOT_APPROVED', 'Draf lamaran belum disetujui', {
        status: 422,
        details: [
          { field: 'draft_id', code: 'DRAFT_NOT_APPROVED', message: 'Draf belum disetujui' },
        ],
      });
    }
  }

  const existing = await deps.repo.findApplicationByJobAndSeeker(job.id, cv.seekerId);
  if (existing) {
    throw AppError.conflict('Lamaran untuk lowongan ini sudah pernah dikirim');
  }

  const application = await deps.repo.createApplicationWithHistory({
    jobId: job.id,
    seekerId: cv.seekerId,
    cvId,
    coverLetter,
    now,
  });

  if (deps.taskQueue) {
    await enqueueMatchTrigger(
      deps.taskQueue,
      {
        jobId: job.id,
        seekerId: cv.seekerId,
        trigger: 'application_created',
      },
      {
        userId: actionUserId,
        role: context.role,
        requestId: context.requestId,
      },
    );
  }

  return {
    application_id: application.id,
    application_status: application.status,
    job_id: job.id,
    cv_id: cvId,
  };
}

async function executeSendEvidenceForAction(
  args: Record<string, unknown>,
  actionUserId: string,
  context: TaskContext<'agent_action'>,
  deps: AgentActionHandlerDeps,
): Promise<Record<string, unknown>> {
  const evidenceRequestId = requireArgString(args, 'evidence_request_id');
  const request = await deps.repo.findEvidenceRequestById(evidenceRequestId);
  if (!request) {
    throw AppError.notFound('Permintaan bukti tidak ditemukan');
  }
  if (request.claim.cv.seekerUserId !== actionUserId) {
    throw AppError.forbidden('Permintaan bukti bukan milik pengguna yang menyetujui aksi');
  }

  const result = await executeSendEvidenceRequest(
    {
      evidenceRequestId,
      logContext: { taskId: context.taskId, requestId: context.requestId },
    },
    {
      repo: deps.repo,
      ...(deps.emailProvider ? { emailProvider: deps.emailProvider } : {}),
      ...(deps.frontendUrl ? { frontendUrl: deps.frontendUrl } : {}),
      ...(deps.logger ? { logger: deps.logger } : {}),
      ...(deps.now ? { now: deps.now } : {}),
    },
  );

  return {
    evidence_request_id: result.evidenceRequestId,
    status: result.status,
    skipped: result.skipped,
    sent_at: result.sentAt,
  };
}

/**
 * Handler `agent_action` (T-AGT-06, T-ORC-11, TRD-12 §5.1):
 * eksekusi aksi agen sensitif yang sudah APPROVED secara idempoten dengan
 * kunci atomik `APPROVED → EXECUTING`, validasi allowlist alat, dan audit
 * `agent.action_executed`.
 */
export async function runAgentAction(
  payload: AgentActionPayload,
  context: TaskContext<'agent_action'>,
  deps: AgentActionHandlerDeps,
): Promise<Record<string, unknown>> {
  const actionId = typeof payload.actionId === 'string' ? payload.actionId.trim() : '';
  if (!actionId) {
    throw AppError.validation('Validasi payload agent_action gagal', [
      { field: 'actionId', code: 'required', message: 'actionId wajib diisi' },
    ]);
  }

  const action = await deps.repo.findAgentActionById(actionId);
  if (!action) {
    throw AppError.notFound('Aksi agen tidak ditemukan');
  }

  if (
    typeof payload.toolName === 'string' &&
    payload.toolName.trim().length > 0 &&
    payload.toolName.trim() !== action.toolName
  ) {
    throw AppError.validation('Nama alat pada payload tidak sesuai aksi', [
      {
        field: 'toolName',
        code: 'tool_mismatch',
        message: 'toolName harus sama dengan aksi yang disetujui',
      },
    ]);
  }

  if (action.state === 'SUCCEEDED' || action.state === 'FAILED' || action.state === 'EXECUTING') {
    return {
      action_id: action.id,
      state: action.state,
      skipped: true,
    };
  }

  if (action.state !== 'APPROVED') {
    throw AppError.conflict(`Aksi berstatus ${action.state} tidak dapat dieksekusi`);
  }

  const now = (deps.now ?? (() => new Date()))();
  if (action.expiresAt && action.expiresAt.getTime() < now.getTime()) {
    await deps.repo.updateAgentActionState(action.id, {
      state: 'EXPIRED',
      result: { error_code: 'APPROVAL_EXPIRED', error_message: 'Persetujuan telah kedaluwarsa' },
    });
    throw new AppError('APPROVAL_EXPIRED', 'Persetujuan aksi telah kedaluwarsa', {
      status: 410,
      details: [{ field: 'actionId', code: 'APPROVAL_EXPIRED', message: 'Kedaluwarsa 24 jam' }],
    });
  }

  if (!EXECUTABLE_TOOLS.has(action.toolName)) {
    const error = permanentTaskError(
      'AGENT_TOOL_NOT_ALLOWED',
      `Alat "${action.toolName}" tidak diizinkan untuk dieksekusi worker`,
    );
    await deps.repo
      .updateAgentActionState(action.id, {
        state: 'FAILED',
        result: { error_code: error.code, error_message: error.message },
      })
      .catch(() => undefined);
    throw error;
  }

  const locked = await deps.repo.lockAgentActionForExecution(action.id);
  if (!locked) {
    return {
      action_id: action.id,
      state: 'EXECUTING',
      skipped: true,
    };
  }

  try {
    const args = action.arguments ?? {};
    let toolResult: Record<string, unknown>;
    if (action.toolName === 'send_evidence_request') {
      toolResult = await executeSendEvidenceForAction(
        args,
        action.run.userId,
        context,
        deps,
      );
    } else {
      toolResult = await executeSendApplication(args, action.run.userId, context, deps);
    }

    await deps.repo.updateAgentActionState(action.id, {
      state: 'SUCCEEDED',
      result: toolResult,
    });

    await deps.repo
      .recordAuditLog({
        userId: action.run.userId,
        action: AUDIT_ACTIONS.AGENT_ACTION_EXECUTED,
        entity: 'agent_actions',
        entityId: action.id,
        metadata: {
          tool_name: action.toolName,
          run_id: action.runId,
          outcome: 'succeeded',
          ...toolResult,
        },
      })
      .catch(() => undefined);

    deps.logger?.info(
      {
        event: 'agent_action_executed',
        task_id: context.taskId,
        request_id: context.requestId,
        action_id: action.id,
        tool_name: action.toolName,
        outcome: 'succeeded',
      },
      'Aksi agen berhasil dieksekusi',
    );

    return {
      action_id: action.id,
      state: 'SUCCEEDED',
      result: toolResult,
    };
  } catch (error) {
    const errorCode = errorCodeOf(error, 'AGENT_ACTION_FAILED');
    const errorMessage = errorMessageOf(error, 'Aksi agen gagal');
    const permanent = isPermanentTaskError(error) || isFinalAttempt(context);

    if (permanent) {
      await deps.repo
        .updateAgentActionState(action.id, {
          state: 'FAILED',
          result: { error_code: errorCode, error_message: errorMessage.slice(0, 1000) },
        })
        .catch(() => undefined);
    } else {
      // Kembalikan ke APPROVED agar retry worker dapat mengambil kunci atomik.
      await deps.repo
        .updateAgentActionState(action.id, { state: 'APPROVED' })
        .catch(() => undefined);
    }

    await deps.repo
      .recordAuditLog({
        userId: action.run.userId,
        action: AUDIT_ACTIONS.AGENT_ACTION_EXECUTED,
        entity: 'agent_actions',
        entityId: action.id,
        metadata: {
          tool_name: action.toolName,
          run_id: action.runId,
          outcome: permanent ? 'failed' : 'retrying',
          error_code: errorCode,
        },
      })
      .catch(() => undefined);

    deps.logger?.warn(
      {
        event: 'agent_action_failed',
        task_id: context.taskId,
        request_id: context.requestId,
        action_id: action.id,
        tool_name: action.toolName,
        error_code: errorCode,
        permanent,
      },
      'Eksekusi aksi agen gagal',
    );

    throw error;
  }
}
