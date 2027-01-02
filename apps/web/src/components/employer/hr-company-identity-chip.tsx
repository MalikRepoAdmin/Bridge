import { useQuery } from "@tanstack/react-query";
import { fetchCompanyProfile } from "@/lib/api/employer-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

function getCompanyInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function MiniGoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/**
 * Kapsul identitas perusahaan pasif untuk topbar HR (/hr/*).
 * Menampilkan logo mini + nama perusahaan | dot status verifikasi.
 */
export function HrCompanyIdentityChip() {
  const mockCompany = useMockStore((s) => s.companyProfile);
  const { data: remoteCompany } = useQuery({
    queryKey: ["employer-company-profile"],
    queryFn: fetchCompanyProfile,
    enabled: !IS_MOCK_MODE,
    staleTime: 60_000,
  });
  const company = IS_MOCK_MODE ? mockCompany : (remoteCompany ?? { ...mockCompany, name: "Perusahaan", logoDataUrl: null, verificationStatus: "unverified" as const });
  const isVerified = company.verificationStatus === "verified";
  const isGoogle = company.name.trim().toLowerCase() === "google";

  return (
    <div className="hidden items-center gap-2 rounded-full border border-slate-200/80 bg-slate-50/80 px-2.5 py-1 select-none sm:inline-flex">
      {company.logoDataUrl ? (
        <img
          src={company.logoDataUrl}
          alt=""
          className="h-5 w-5 shrink-0 rounded-full border border-slate-200/70 bg-white object-contain p-0.5"
        />
      ) : isGoogle ? (
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-200/70 bg-white p-0.5">
          <MiniGoogleMark />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-200/70 bg-white font-sans text-[10px] font-bold text-slate-700"
        >
          {getCompanyInitials(company.name)}
        </span>
      )}

      <span className="text-xs font-semibold whitespace-nowrap text-slate-800">
        {company.name}
      </span>

      <span aria-hidden="true" className="h-3.5 w-px bg-slate-200" />

      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={
            isVerified
              ? "h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
              : "h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
          }
        />
        <span
          className={
            isVerified
              ? "text-xs font-medium whitespace-nowrap text-emerald-700"
              : "text-xs font-medium whitespace-nowrap text-amber-700"
          }
        >
          {isVerified
            ? "Terverifikasi"
            : company.verificationStatus === "pending"
              ? "Menunggu Verifikasi"
              : "Belum Terverifikasi"}
        </span>
      </span>
    </div>
  );
}
