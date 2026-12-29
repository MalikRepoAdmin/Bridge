# `@bridge/core/profiles`

Modul core pengelolaan profil pencari kerja, katalog skill, visibilitas, profil perusahaan, dan verifikasi (TRD-02, T-PRF-01..05). Modul ini bebas adapter layanan luar (SRS §2.7.4): database diakses lewat port `ProfilesRepository`, audit lewat `@bridge/core/audit` (`AuditRecorder`), dan notifikasi keputusan verifikasi lewat port `CompanyVerificationNotifier`.

## Antarmuka publik

```ts
import {
  createProfilesService,
  SeekerProfileInputSchema,
  EducationInputSchema,
  SkillsUpdateSchema,
  VisibilityUpdateSchema,
  CompanyInputSchema,
  CompanyVerificationDecisionSchema,
  type ProfilesRepository,
  type ProfilesService,
} from '@bridge/core/profiles';
```

- `createProfilesService(repository, { audit, notifications?, frontendUrl?, now? })`.
- `initializeProfileForUser({ id, email, role })`: membuat profil kosong saat registrasi (dipanggil `@bridge/auth` lewat `ProfileInitializer` yang disambungkan di `apps/api`).
- `ProfilesRepository` mencakup profil pencari kerja, pendidikan, pengalaman, sertifikasi, katalog skill, `seeker_skills`, perusahaan, serta pengecekan lamaran kandidat untuk akses HR.
- Audit yang dicatat: `profile.visibility_changed` (`seeker_profiles`, metadata `old_value`/`new_value`), `company.verification_submitted`, dan `company.verification_decided` (`companies`).
- Validasi input Zod memakai nama field snake_case sesuai `packages/contracts/backend.openapi.yaml`.

## Implementasi adapter

- `apps/api/src/modules/profiles/prisma-repository.ts` — implementasi `ProfilesRepository` dengan Prisma.
- `apps/api/src/modules/profiles/notification-adapter.ts` — menyambungkan keputusan verifikasi perusahaan ke `createNotificationTriggers()` (`@bridge/notifications`).
- `apps/api/src/modules/profiles/profiles.routes.ts` — endpoint HTTP `/api/v1/me/profile`, `/me/educations`, `/me/experiences`, `/me/certifications`, `/me/skills`, `/me/visibility`, `/skills`, `/admin/skills`, `/company`, `/company/verification`, `/admin/verifications`, `/seekers/{id}`.
