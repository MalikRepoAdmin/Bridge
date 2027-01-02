import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Briefcase,
  Building2,
  FileCheck2,
  FilePlus2,
  KeyRound,
  LogIn,
  Send,
  ShieldCheck,
  ShieldAlert,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@bridge/ui";
import { ROLE_DEFAULT_HOME, useAuthStore, type UserRole } from "@/stores/auth-store";

export type ErrorCode = 401 | 403 | 404 | 500;

interface ErrorCopyConfig {
  title: string;
  description: string;
  centerLabel: string;
  showPathPill?: boolean;
}

const ERROR_COPY: Record<ErrorCode, ErrorCopyConfig> = {
  401: {
    title: "Sesi Anda belum aktif",
    description:
      "Silakan masuk terlebih dahulu untuk mengakses halaman ini atau lanjutkan sesi kerja Anda di Bridge.",
    centerLabel: "Silakan masuk untuk melanjutkan",
  },
  403: {
    title: "Akses halaman dibatasi",
    description:
      "Akun Anda saat ini tidak memiliki izin untuk membuka area ini. Kembali ke ruang kerja sesuai peran Anda.",
    centerLabel: "Peran akun Anda tidak memiliki izin",
    showPathPill: true,
  },
  404: {
    title: "Halaman tidak ditemukan",
    description:
      "Tautan yang Anda buka mungkin telah dipindahkan, kedaluwarsa, atau tidak tersedia di Bridge.",
    centerLabel: "Tautan tidak ditemukan di Bridge",
    showPathPill: true,
  },
  500: {
    title: "Terjadi gangguan tak terduga",
    description:
      "Sistem sedang mengalami kendala sementara saat memproses permintaan Anda. Silakan coba kembali beberapa saat lagi.",
    centerLabel: "Sistem mengalami kendala sementara",
  },
};

interface QuickShortcut {
  to: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

function getQuickShortcuts(role: UserRole, code: ErrorCode): QuickShortcut[] {
  if (code === 401 || role === "guest") {
    return [
      {
        to: "/login",
        title: "Masuk",
        description: "Akses ruang kerja Bridge Anda.",
        icon: LogIn,
      },
      {
        to: "/register",
        title: "Daftar Akun",
        description: "Buat akun Pelamar atau HR Perusahaan.",
        icon: UserPlus,
      },
      {
        to: "/forgot-password",
        title: "Lupa Kata Sandi",
        description: "Pulihkan akses akun Anda.",
        icon: KeyRound,
      },
    ];
  }

  if (role === "seeker") {
    return [
      {
        to: "/seeker/jobs",
        title: "Lowongan",
        description: "Jelajahi lowongan dan audit risiko.",
        icon: Briefcase,
      },
      {
        to: "/seeker/cv",
        title: "CV & Claim Guard",
        description: "Kelola CV dan verifikasi klaim.",
        icon: FileCheck2,
      },
      {
        to: "/seeker/applications",
        title: "Lamaran Saya",
        description: "Pantau status lamaran aktif.",
        icon: Send,
      },
    ];
  }

  if (role === "employer") {
    return [
      {
        to: "/hr/candidates",
        title: "Skor Kandidat",
        description: "Evaluasi kandidat dan kecocokan.",
        icon: Users,
      },
      {
        to: "/hr/jobs/new",
        title: "Buat Lowongan",
        description: "Susun lowongan dan bobot kriteria.",
        icon: FilePlus2,
      },
      {
        to: "/hr/company",
        title: "Profil Perusahaan",
        description: "Kelola identitas dan verifikasi.",
        icon: Building2,
      },
    ];
  }

  return [
    {
      to: "/admin/console",
      title: "Konsol Agen & HITL",
      description: "Pantau audit log dan aktivitas agen.",
      icon: Activity,
    },
    {
      to: "/admin/verifications",
      title: "Verifikasi Perusahaan",
      description: "Tinjau pengajuan verifikasi HR.",
      icon: ShieldCheck,
    },
    {
      to: "/admin/moderation",
      title: "Moderasi",
      description: "Kelola lowongan berisiko dan akun.",
      icon: ShieldAlert,
    },
  ];
}

export function ErrorPage({ code }: { code: ErrorCode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const role = useAuthStore((s) => s.role);

  const copy = ERROR_COPY[code];
  const homePath = ROLE_DEFAULT_HOME[role];
  const primaryHref = code === 401 ? "/login" : homePath;
  const primaryLabel = code === 401 || role === "guest" ? "Masuk ke Bridge" : "Ke Ruang Kerja";
  const shortcuts = getQuickShortcuts(role, code);
  const shortcutsHeading = code === 401 || role === "guest" ? "Langkah Cepat" : "Mungkin yang Anda cari";

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F4F6F9] px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-4xl space-y-6">
        {/* Baris Atas — Brand & Badge Status HTTP */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={homePath}
            className="inline-flex items-center gap-2.5 rounded-lg text-slate-900 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <img
              src="/bridge-logo-mark.png"
              alt="Bridge"
              className="size-8 shrink-0 rounded-lg object-cover"
            />
            <span className="text-base font-bold tracking-tight text-slate-900">Bridge</span>
          </Link>

          <span className="inline-flex h-8 items-center rounded-full border border-slate-200/80 bg-white px-3 font-sans text-xs font-semibold text-slate-700 tabular-nums">
            HTTP {code}
          </span>
        </header>

        {/* Header Split — Judul & Deskripsi Rata Kiri + Tombol Aksi Berdampingan di Kanan */}
        <section className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {copy.title}
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-slate-600">
              {copy.description}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-9 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              onClick={() => navigate(-1)}
            >
              <ArrowLeft data-icon="inline-start" strokeWidth={1.5} />
              Kembali
            </Button>
            <Button
              asChild
              variant="default"
              size="sm"
              className="h-9 bg-[#0F172A] px-4 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Link to={primaryHref}>{primaryLabel}</Link>
            </Button>
          </div>
        </section>

        {/* Panel Architectural Centerpiece */}
        <section
          aria-label={`Status HTTP ${code}`}
          className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center shadow-xs sm:py-16"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{
              backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)",
              backgroundSize: "20px 20px",
            }}
          />

          <div className="relative z-10 flex flex-col items-center">
            <span
              aria-hidden="true"
              className="font-sans text-8xl leading-none font-bold tracking-tighter text-transparent tabular-nums select-none sm:text-[132px]"
              style={{ WebkitTextStroke: "1.5px rgba(148, 163, 184, 0.7)" }}
            >
              {code}
            </span>
            <p className="mt-3 text-sm font-medium text-slate-600">{copy.centerLabel}</p>

            {copy.showPathPill ? (
              <span
                title={location.pathname}
                className="mt-4 inline-flex max-w-full items-center truncate rounded-full border border-slate-200/80 bg-slate-100 px-3 py-1 font-sans text-xs font-medium text-slate-600 tabular-nums"
              >
                {location.pathname}
              </span>
            ) : null}
          </div>
        </section>

        {/* Bagian Bawah — 3 Kartu Pintasan Dinamis Sesuai Role */}
        <section aria-label={shortcutsHeading}>
          <h2 className="mb-3 text-xs font-semibold tracking-wider text-slate-500 uppercase">
            {shortcutsHeading}
          </h2>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {shortcuts.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white p-4 transition-colors hover:border-slate-300 hover:bg-slate-50/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 transition-colors group-hover:bg-slate-200/70 group-hover:text-slate-900">
                      <Icon className="size-4" strokeWidth={1.5} aria-hidden />
                    </span>
                    <ArrowUpRight
                      className="size-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-slate-700"
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {item.title}
                    </span>
                    <span className="line-clamp-1 text-xs text-slate-600">
                      {item.description}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}
