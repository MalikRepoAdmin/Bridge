import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore, type DiscoveryJob, type JobRiskSignalItem } from "@/mocks/mockStore";

type RecommendationList = components["schemas"]["RecommendationList"];
type RiskAssessment = components["schemas"]["RiskAssessment"];

const DEFAULT_DISCLAIMER =
  "Skor risiko adalah indikator awal berbasis data publik dan aktivitas lowongan, bukan tuduhan hukum. Lowongan tetap dapat dilihat.";

function formatSalaryLabel(min?: number | null, max?: number | null): string {
  if (!min && !max) return "Gaji tidak dicantumkan";
  const fmt = (val: number) => `${Math.round(val / 1_000_000)}`;
  if (min && max) return `Rp ${fmt(min)}–${fmt(max)} jt / bln`;
  if (min) return `Mulai Rp ${fmt(min)} jt / bln`;
  return `Hingga Rp ${fmt(max!)} jt / bln`;
}

function daysSince(isoDate: string): number {
  const diff = Date.now() - new Date(isoDate).getTime();
  return Math.max(0, Math.floor(diff / 86_400_000));
}

function mapRiskSignalLabel(key: string): string {
  const labels: Record<string, string> = {
    posting_age_repost: "Usia & Repost Posting",
    stale_applicants: "Respons Pelamar",
    generic_jd_salary: "Deskripsi Pekerjaan & Gaji",
    company_verified: "Verifikasi Perusahaan",
  };
  return labels[key] ?? key.replace(/_/g, " ");
}

/**
 * Mengambil daftar lowongan beserta skor kecocokan (`GET /me/recommendations`)
 * dan audit risiko (`GET /public/jobs/{id}/risk`) sesuai kontrak openapi.d.ts.
 * Aksi Simpan / Tandai & Lewati dikelola di state klien (Zustand) karena belum
 * ada endpoint bookmark/dismiss di backend.openapi.yaml.
 */
export function useJobsDiscovery() {
  const mockJobs = useMockStore((s) => s.jobs);
  const savedJobIds = useMockStore((s) => s.savedJobIds);
  const dismissedJobIds = useMockStore((s) => s.dismissedJobIds);

  const query = useQuery<DiscoveryJob[]>({
    queryKey: ["seeker-jobs-discovery"],
    enabled: !IS_MOCK_MODE,
    queryFn: async () => {
      const recRes = await apiClient.get<RecommendationList>("/me/recommendations");
      const items = recRes.data ?? [];

      const enriched = await Promise.all(
        items.map(async (item): Promise<DiscoveryJob> => {
          let risk: RiskAssessment | null = null;
          try {
            risk = await apiClient.get<RiskAssessment>(
              `/public/jobs/${encodeURIComponent(item.job.id)}/risk`,
              { silentErrorToast: true },
            );
          } catch {
            risk = null;
          }

          const days = daysSince(item.job.created_at);
          const skills = (item.job.skills ?? []).map((s) => s.name ?? s.skill_id);
          const signals: JobRiskSignalItem[] = (risk?.signals ?? []).map((sig) => ({
            ...sig,
            label: mapRiskSignalLabel(sig.key),
            positive: (sig.points ?? 0) <= 10 && risk?.risk_level === "low",
          }));

          const companyName = item.job.company_name || "Perusahaan";
          const lowerBrand = companyName.toLowerCase();
          const companyBrand: DiscoveryJob["companyBrand"] = lowerBrand.includes("google")
            ? "google"
            : lowerBrand.includes("aws") || lowerBrand.includes("amazon")
              ? "aws"
              : lowerBrand.includes("nusantara")
                ? "nusantara"
                : lowerBrand.includes("goto")
                  ? "goto"
                  : "generic";

          return {
            id: item.job.id,
            company_id: item.job.company_id,
            title: item.job.title,
            company: companyName,
            companyBrand,
            verifiedCompany: Boolean(item.job.company_verified),
            location: item.job.is_remote
              ? item.job.location || "Remote (Indonesia)"
              : item.job.location || "Indonesia",
            is_remote: item.job.is_remote,
            job_type: item.job.job_type,
            salary_min: item.job.salary_min ?? null,
            salary_max: item.job.salary_max ?? null,
            salaryLabel: formatSalaryLabel(item.job.salary_min, item.job.salary_max),
            postedLabel: days === 0 ? "Diposting hari ini" : `Diposting ${days} hari lalu`,
            daysPosted: days,
            isStaleWarning: days >= 45,
            created_at: item.job.created_at,
            fitScore: Math.round(item.total_score),
            coverage: Math.round(item.coverage),
            riskScore: risk?.risk_score ?? null,
            riskLevel: risk?.risk_level ?? "insufficient_data",
            riskSignals: signals,
            riskDisclaimer: risk?.disclaimer || DEFAULT_DISCLAIMER,
            skillsMatched: skills,
            skillsMissing: [],
            recommendation:
              item.summary || "Tinjau rincian sinyal risiko dan kecocokan sebelum mengirim lamaran.",
            saved: Boolean(item.is_saved),
            dismissed: Boolean(item.is_dismissed),
          };
        }),
      );

      return enriched;
    },
  });

  const rawJobs = IS_MOCK_MODE ? mockJobs : (query.data ?? []);
  const jobs = rawJobs.map((job) => ({
    ...job,
    saved: savedJobIds[job.id] ?? job.saved,
    dismissed: dismissedJobIds[job.id] ?? job.dismissed,
  }));

  return {
    jobs,
    isLoading: !IS_MOCK_MODE && query.isLoading,
    isError: !IS_MOCK_MODE && query.isError,
    refetch: query.refetch,
  };
}
