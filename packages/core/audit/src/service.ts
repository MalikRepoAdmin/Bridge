import type {
  AuditEntryInput,
  AuditLogRecord,
  AuditRecorder,
  AuditRepository,
} from './types.js';
import { validateAuditEntryInput } from './validation.js';

export type AuditService = AuditRecorder;

/**
 * Membuat layanan audit core yang memvalidasi input, menyaring metadata sensitif,
 * dan menulis entri append-only melalui port `AuditRepository`.
 *
 * Kegagalan validasi maupun penulisan repository diteruskan ke pemanggil agar
 * tidak gagal diam-diam (TRD-08 §3.1).
 */
export function createAuditService(repository: AuditRepository): AuditService {
  return {
    async record(input: AuditEntryInput): Promise<AuditLogRecord> {
      const normalized = validateAuditEntryInput(input);
      return repository.create(normalized);
    },
  };
}
