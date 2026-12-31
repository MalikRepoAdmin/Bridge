import { AppError } from '@bridge/shared';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import { AgentProposeResponseSchema } from './schemas.js';
import { listAgentToolMetadata, validateAgentToolArguments } from '../tools/registry.js';
import {
  AGENT_ACTION_STATES,
  AGENT_APPROVAL_TTL_MS,
  AGENT_STEP_LIMIT,
  type AgentActionListQuery,
  type AgentActionListResponse,
  type AgentActionRecord,
  type AgentActionResponse,
  type AgentActionState,
  type AgentRunContext,
  type AgentRunRecord,
  type AgentRunRequest,
  type AgentRunResponse,
  type AgentRunStatus,
  type AgentService,
  type AgentServiceConfig,
  type AgentToolContext,
} from './types.js';

function iso(value: Date): string {
  return value.toISOString();
}

function isoOrNull(value: Date | null): string | null {
  return value ? iso(value) : null;
}

function toActionResponse(record: AgentActionRecord): AgentActionResponse {
  return {
    id: record.id,
    run_id: record.runId,
    tool_name: record.toolName,
    risk_class: record.riskClass,
    arguments: record.arguments,
    state: record.state,
    result: record.result,
    decided_by: record.decidedBy,
    decided_at: isoOrNull(record.decidedAt),
    expires_at: isoOrNull(record.expiresAt),
    created_at: iso(record.createdAt),
  };
}

function errorCodeOf(error: unknown, fallback = 'AGENT_ACTION_FAILED'): string {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return fallback;
}

function errorMessageOf(error: unknown, fallback = 'Aksi agen gagal'): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }
  return fallback;
}

function approvalExpiredError(): AppError {
  return new AppError('APPROVAL_EXPIRED', 'Persetujuan aksi telah kedaluwarsa', {
    status: 410,
    details: [
      {
        field: 'actionId',
        code: 'APPROVAL_EXPIRED',
        message: 'Persetujuan berlaku paling lama 24 jam',
      },
    ],
  });
}

function assertKnownState(state: string): state is AgentActionState {
  return (AGENT_ACTION_STATES as readonly string[]).includes(state);
}

/**
 * Orkestrasi agen dan HITL (TRD-12, TRD-16 §4.3, T-AGT-04/05, T-ORC-11):
 * - usulan backend-ai divalidasi allowlist + Zod + otorisasi;
 * - read/draft langsung PROPOSED → EXECUTING → SUCCEEDED/FAILED;
 * - sensitive → PENDING_APPROVAL (expires 24 jam) + notifikasi pemilik;
 * - hanya pemilik yang dapat approve/reject; approve enqueue `agent_action`
 *   dengan taskId deterministik.
 */
export function createAgentService(config: AgentServiceConfig): AgentService {
  const repository = config.repository;
  const now = config.now ?? (() => new Date());
  const stepLimit = config.stepLimit ?? AGENT_STEP_LIMIT;
  const approvalTtlMs = config.approvalTtlMs ?? AGENT_APPROVAL_TTL_MS;

  async function expireStaleActions(): Promise<void> {
    await repository.expirePendingActions(now());
  }

  async function executeReadOrDraftTool(
    toolName: string,
    args: Record<string, unknown>,
    userId: string,
    role: string,
    context: AgentToolContext,
  ): Promise<Record<string, unknown>> {
    const services = config.toolServices;
    switch (toolName) {
      case 'get_my_profile':
        return services.getMyProfile(userId);
      case 'get_cv_summary':
        return services.getCvSummary(userId, args as unknown as { cv_id: string });
      case 'search_open_jobs':
        return services.searchOpenJobs(
          args as unknown as { query?: string; location?: string; job_type?: string },
        );
      case 'get_job_detail':
        return services.getJobDetail(args as unknown as { job_id: string });
      case 'get_skill_gap':
        return services.getSkillGap(userId, args as unknown as { job_id: string });
      case 'get_my_applications':
        return services.getMyApplications(userId);
      case 'get_match_summary':
        return services.getMatchSummary(userId, args as unknown as { job_id: string });
      case 'create_cover_letter_draft':
        return services.createCoverLetterDraft(
          userId,
          args as unknown as { job_id: string; cv_id: string },
          context,
        );
      case 'create_application_draft':
        return services.createApplicationDraft(
          userId,
          args as unknown as { job_id: string; cv_id: string },
        );
      case 'create_evidence_request_draft':
        return services.createEvidenceRequestDraft(
          userId,
          args as unknown as {
            claim_id: string;
            reference_name: string;
            reference_email: string;
            message?: string;
          },
        );
      default:
        throw AppError.forbidden(`Alat "${toolName}" tidak dapat dieksekusi langsung`);
    }
  }

  async function authorizeSensitiveTool(
    toolName: string,
    args: Record<string, unknown>,
    userId: string,
  ): Promise<void> {
    if (toolName === 'send_application') {
      await config.toolServices.authorizeSendApplication(
        userId,
        args as unknown as {
          job_id: string;
          cv_id: string;
          cover_letter?: string;
          draft_id?: string;
        },
      );
      return;
    }
    if (toolName === 'send_evidence_request') {
      await config.toolServices.authorizeSendEvidenceRequest(
        userId,
        args as unknown as { evidence_request_id: string },
      );
      return;
    }
    throw AppError.forbidden(`Alat "${toolName}" tidak diizinkan`);
  }

  async function reloadAction(actionId: string) {
    const action = await repository.findActionById(actionId);
    if (!action) throw AppError.notFound('Aksi agen tidak ditemukan');
    return action;
  }

  return {
    async createRun(userId, role, input: AgentRunRequest, context: AgentRunContext = {}) {
      const purpose = input.purpose.trim();
      const message = input.message.trim();
      if (!purpose || !message) {
        throw AppError.validation('Validasi input gagal', [
          ...(purpose
            ? []
            : [{ field: 'purpose', code: 'too_small', message: 'purpose wajib diisi' }]),
          ...(message
            ? []
            : [{ field: 'message', code: 'too_small', message: 'message wajib diisi' }]),
        ]);
      }

      const requestId = context.requestId?.trim() || 'agent-run';
      const startedAt = now();
      let run: AgentRunRecord = await repository.createRun({
        userId,
        purpose,
        status: 'RUNNING',
        modelVersion: 'pending',
        startedAt,
      });

      let aiResult;
      const aiStartedAt = Date.now();
      try {
        aiResult = await config.ai.propose(
          {
            message,
            context: { purpose, role },
            tools: listAgentToolMetadata(),
            step_limit: stepLimit,
          },
          {
            requestId,
            ...(context.signal ? { signal: context.signal } : {}),
          },
        );
        config.onAiUsage?.({
          taskName: 'agent_propose',
          userId,
          requestId,
          success: true,
          durationMs: Math.max(0, Date.now() - aiStartedAt),
          ...(aiResult.usage ?? {}),
        });
      } catch (error) {
        config.onAiUsage?.({
          taskName: 'agent_propose',
          userId,
          requestId,
          success: false,
          durationMs: Math.max(0, Date.now() - aiStartedAt),
          errorCode: errorCodeOf(error, 'AI_UNAVAILABLE'),
        });
        await repository
          .updateRun(run.id, {
            status: 'FAILED',
            modelVersion: 'unavailable',
            finishedAt: now(),
          })
          .catch(() => undefined);
        throw error;
      }

      const parsed = AgentProposeResponseSchema.safeParse(aiResult.data);
      if (!parsed.success) {
        await repository
          .updateRun(run.id, {
            status: 'FAILED',
            modelVersion: 'unavailable',
            finishedAt: now(),
          })
          .catch(() => undefined);
        throw new AppError(
          'AI_OUTPUT_INVALID',
          'Keluaran layanan AI tidak sesuai skema (agent_propose)',
          {
            status: 422,
            details: parsed.error.issues.slice(0, 5).map((issue) => ({
              field: ['ai', ...issue.path.map(String)].join('.'),
              code: issue.code,
              message: issue.message,
            })),
          },
        );
      }

      const modelVersion = parsed.data.model_version;
      run = await repository.updateRun(run.id, { modelVersion });

      config.logger?.info?.(
        {
          event: 'ai_usage_recorded',
          task_name: 'agent_propose',
          request_id: requestId,
          user_id: userId,
          model_version: modelVersion,
          ...(aiResult.usage?.inputTokens !== undefined
            ? { input_tokens: aiResult.usage.inputTokens }
            : {}),
          ...(aiResult.usage?.outputTokens !== undefined
            ? { output_tokens: aiResult.usage.outputTokens }
            : {}),
          ...(aiResult.usage?.costUsd !== undefined
            ? { cost_usd: aiResult.usage.costUsd }
            : {}),
        },
        'ai_usage_recorded',
      );

      const rawProposals = parsed.data.proposals;
      const limitExceeded = rawProposals.length > stepLimit;
      const proposals = rawProposals.slice(0, stepLimit);
      const actions: AgentActionResponse[] = [];

      for (const proposal of proposals) {
        const validation = validateAgentToolArguments(
          proposal.tool_name,
          proposal.arguments,
        );
        if (!validation.ok) {
          config.logger?.warn?.(
            {
              event: 'agent_tool_proposal_rejected',
              run_id: run.id,
              request_id: requestId,
              tool_name: proposal.tool_name,
              reason: validation.code,
            },
            'Usulan alat agen ditolak',
          );
          await config.audit.record({
            userId,
            action: AUDIT_ACTIONS.AGENT_ACTION_PROPOSED,
            entity: 'agent_actions',
            entityId: run.id,
            metadata: {
              run_id: run.id,
              tool_name: proposal.tool_name.slice(0, 255),
              accepted: false,
              reason: validation.code,
            },
          });
          continue;
        }

        const { tool, args } = validation;

        if (tool.riskClass === 'sensitive') {
          try {
            await authorizeSensitiveTool(tool.name, args, userId);
          } catch (error) {
            const errorCode = errorCodeOf(error, 'FORBIDDEN');
            config.logger?.warn?.(
              {
                event: 'agent_sensitive_proposal_rejected',
                run_id: run.id,
                request_id: requestId,
                tool_name: tool.name,
                reason: errorCode,
              },
              'Usulan aksi sensitif ditolak otorisasi',
            );
            await config.audit.record({
              userId,
              action: AUDIT_ACTIONS.AGENT_ACTION_PROPOSED,
              entity: 'agent_actions',
              entityId: run.id,
              metadata: {
                run_id: run.id,
                tool_name: tool.name,
                accepted: false,
                reason: 'AUTHORIZATION_FAILED',
                error_code: errorCode,
              },
            });
            continue;
          }

          const expiresAt = new Date(now().getTime() + approvalTtlMs);
          const action = await repository.createAction({
            runId: run.id,
            toolName: tool.name,
            riskClass: tool.riskClass,
            arguments: args,
            state: 'PENDING_APPROVAL',
            result: null,
            expiresAt,
            createdAt: now(),
          });

          await config.audit.record({
            userId,
            action: AUDIT_ACTIONS.AGENT_ACTION_PROPOSED,
            entity: 'agent_actions',
            entityId: action.id,
            metadata: {
              action_id: action.id,
              run_id: run.id,
              tool_name: tool.name,
              risk_class: tool.riskClass,
              state: action.state,
              accepted: true,
              expires_at: iso(expiresAt),
            },
          });

          if (config.notifier) {
            try {
              await config.notifier.actionPendingApproval({
                userId,
                actionId: action.id,
                runId: run.id,
                toolName: tool.name,
                riskClass: tool.riskClass,
                expiresAt: iso(expiresAt),
                ...(context.requestId ? { requestId: context.requestId } : {}),
              });
            } catch {
              // Kegagalan notifikasi tidak boleh menggagalkan sesi agen.
            }
          }

          actions.push(toActionResponse(action));
          continue;
        }

        let action = await repository.createAction({
          runId: run.id,
          toolName: tool.name,
          riskClass: tool.riskClass,
          arguments: args,
          state: 'PROPOSED',
          result: null,
          createdAt: now(),
        });

        await config.audit.record({
          userId,
          action: AUDIT_ACTIONS.AGENT_ACTION_PROPOSED,
          entity: 'agent_actions',
          entityId: action.id,
          metadata: {
            action_id: action.id,
            run_id: run.id,
            tool_name: tool.name,
            risk_class: tool.riskClass,
            state: action.state,
            accepted: true,
          },
        });

        action = await repository.updateActionState(action.id, { state: 'EXECUTING' });

        try {
          const result = await executeReadOrDraftTool(tool.name, args, userId, role, {
            ...(context.requestId ? { requestId: context.requestId } : {}),
            role,
          });
          action = await repository.updateActionState(action.id, {
            state: 'SUCCEEDED',
            result,
          });
          await config.audit.record({
            userId,
            action: AUDIT_ACTIONS.AGENT_ACTION_EXECUTED,
            entity: 'agent_actions',
            entityId: action.id,
            metadata: {
              action_id: action.id,
              run_id: run.id,
              tool_name: tool.name,
              outcome: 'succeeded',
            },
          });
        } catch (error) {
          const errorCode = errorCodeOf(error);
          const errorMessage = errorMessageOf(error).slice(0, 500);
          action = await repository.updateActionState(action.id, {
            state: 'FAILED',
            result: { error_code: errorCode, error_message: errorMessage },
          });
          await config.audit.record({
            userId,
            action: AUDIT_ACTIONS.AGENT_ACTION_EXECUTED,
            entity: 'agent_actions',
            entityId: action.id,
            metadata: {
              action_id: action.id,
              run_id: run.id,
              tool_name: tool.name,
              outcome: 'failed',
              error_code: errorCode,
            },
          });
        }

        actions.push(toActionResponse(action));
      }

      const finalStatus: AgentRunStatus = limitExceeded ? 'STOPPED' : 'COMPLETED';
      run = await repository.updateRun(run.id, {
        status: finalStatus,
        finishedAt: now(),
      });

      return {
        run_id: run.id,
        status: run.status,
        model_version: run.modelVersion,
        actions,
      };
    },

    async listActions(userId, role, query: AgentActionListQuery) {
      await expireStaleActions();
      const result = await repository.listActions({
        ...(role === 'admin' ? {} : { userId }),
        ...(query.state ? { state: query.state } : {}),
        ...(query.run_id ? { runId: query.run_id } : {}),
        page: query.page,
        limit: query.limit,
      });
      return {
        data: result.data.map(toActionResponse),
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    },

    async getAction(userId, role, actionId) {
      await expireStaleActions();
      const action = await reloadAction(actionId);
      if (role !== 'admin' && action.run.userId !== userId) {
        throw AppError.forbidden('Anda tidak memiliki akses ke aksi agen ini');
      }
      return toActionResponse(action);
    },

    async approveAction(userId, role, actionId, context: AgentRunContext = {}) {
      const action = await reloadAction(actionId);
      if (action.run.userId !== userId) {
        throw AppError.forbidden('Hanya pemilik tindakan yang dapat menyetujui aksi agen');
      }

      const currentTime = now();
      const isExpiredPending =
        action.state === 'PENDING_APPROVAL' &&
        action.expiresAt !== null &&
        action.expiresAt.getTime() < currentTime.getTime();

      if (isExpiredPending) {
        await repository.updateActionState(action.id, {
          state: 'EXPIRED',
          result: { error_code: 'APPROVAL_EXPIRED' },
        });
        throw approvalExpiredError();
      }
      if (action.state === 'EXPIRED') {
        throw approvalExpiredError();
      }
      if (action.state !== 'PENDING_APPROVAL') {
        throw AppError.conflict(`Aksi berstatus ${action.state} tidak dapat disetujui`);
      }

      const decided = await repository.decideAction(action.id, {
        fromState: 'PENDING_APPROVAL',
        toState: 'APPROVED',
        decidedBy: userId,
        decidedAt: currentTime,
      });
      if (!decided) {
        const latest = await repository.findActionById(actionId);
        if (
          latest &&
          latest.run.userId === userId &&
          (latest.state === 'EXPIRED' ||
            (latest.state === 'PENDING_APPROVAL' &&
              latest.expiresAt !== null &&
              latest.expiresAt.getTime() < currentTime.getTime()))
        ) {
          if (latest.state === 'PENDING_APPROVAL') {
            await repository
              .updateActionState(latest.id, { state: 'EXPIRED' })
              .catch(() => undefined);
          }
          throw approvalExpiredError();
        }
        throw AppError.conflict('Aksi sudah diproses atau status berubah');
      }

      try {
        await config.taskQueue.enqueue({
          name: 'agent_action',
          payload: {
            actionId: action.id,
            toolName: action.toolName,
            arguments: action.arguments,
          },
          userId,
          role: context.role ?? role,
          requestId: context.requestId?.trim() || 'agent-action',
          taskId: `agent_action_${action.id}`,
          idempotencyKey: `agent_action:${action.id}`,
        });
      } catch {
        await repository.revertApprovedAction(action.id, userId).catch(() => undefined);
        throw AppError.internal('Gagal menjadwalkan eksekusi aksi agen');
      }

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.AGENT_ACTION_APPROVED,
        entity: 'agent_actions',
        entityId: action.id,
        metadata: {
          action_id: action.id,
          run_id: action.runId,
          tool_name: action.toolName,
          risk_class: action.riskClass,
          state_from: 'PENDING_APPROVAL',
          state_to: 'APPROVED',
        },
      });

      const updated = await reloadAction(action.id);
      if (!assertKnownState(updated.state)) {
        throw AppError.internal('Status aksi agen tidak dikenal');
      }
      return toActionResponse(updated);
    },

    async rejectAction(userId, role, actionId) {
      const action = await reloadAction(actionId);
      if (action.run.userId !== userId) {
        throw AppError.forbidden('Hanya pemilik tindakan yang dapat menolak aksi agen');
      }

      const currentTime = now();
      if (
        action.state === 'PENDING_APPROVAL' &&
        action.expiresAt !== null &&
        action.expiresAt.getTime() < currentTime.getTime()
      ) {
        await repository
          .updateActionState(action.id, { state: 'EXPIRED' })
          .catch(() => undefined);
        throw AppError.conflict('Aksi sudah kedaluwarsa');
      }
      if (action.state !== 'PENDING_APPROVAL') {
        throw AppError.conflict(`Aksi berstatus ${action.state} tidak dapat ditolak`);
      }

      const decided = await repository.decideAction(action.id, {
        fromState: 'PENDING_APPROVAL',
        toState: 'REJECTED',
        decidedBy: userId,
        decidedAt: currentTime,
      });
      if (!decided) {
        throw AppError.conflict('Aksi sudah diproses atau status berubah');
      }

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.AGENT_ACTION_REJECTED,
        entity: 'agent_actions',
        entityId: action.id,
        metadata: {
          action_id: action.id,
          run_id: action.runId,
          tool_name: action.toolName,
          risk_class: action.riskClass,
          state_from: 'PENDING_APPROVAL',
          state_to: 'REJECTED',
        },
      });

      const updated = await reloadAction(action.id);
      if (!assertKnownState(updated.state)) {
        throw AppError.internal('Status aksi agen tidak dikenal');
      }
      void role;
      return toActionResponse(updated);
    },
  };
}
