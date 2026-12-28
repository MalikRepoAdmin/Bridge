import type { ReactNode } from "react";
import { motion } from "motion/react";
import { FileCheck2, Lock, Scale, Search } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { cn } from "@bridge/ui";

const FEATURE_PILLARS = [
  {
    icon: Search,
    badgeClass: "bg-primary-soft text-primary",
    title: "Audit Risiko Lowongan",
    description: "Skor risiko terpisah dari skor kecocokan profil.",
  },
  {
    icon: FileCheck2,
    badgeClass: "bg-success-bg text-success-text",
    title: "Perlindungan Klaim CV",
    description: "Tidak ada klaim terkirim tanpa persetujuan Anda.",
  },
  {
    icon: Scale,
    badgeClass: "bg-muted text-text-secondary",
    title: "Penilaian Berbasis Bukti",
    description: "Skor transparan, keputusan selalu oleh manusia.",
  },
] as const;

interface AuthLayoutProps {
  /** Tampilkan tab terintegrasi Daftar Akun | Masuk di atas form. */
  activeTab?: "register" | "login";
  /** Kunci animasi transisi ringan saat berpindah antar-form. */
  transitionKey: string;
  children: ReactNode;
}

export function AuthLayout({ activeTab, transitionKey, children }: AuthLayoutProps) {
  const [searchParams] = useSearchParams();
  const roleQuery = searchParams.get("role");
  const querySuffix =
    roleQuery === "seeker" || roleQuery === "employer" ? `?role=${roleQuery}` : "";

  return (
    <div className="grid min-h-screen grid-cols-1 bg-card lg:grid-cols-2">
      {/* Panel Kiri 50% (Ice Cobalt lembut #EFF6FF, 1 blok utuh terpusat vertikal) */}
      <aside className="hidden items-center justify-center bg-primary-soft p-10 lg:flex xl:p-14">
        <div className="flex w-full max-w-[440px] flex-col gap-6">
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <img
                src="/bridge-logo-mark.png"
                alt="Bridge"
                className="size-9 shrink-0 rounded-lg object-cover"
              />
              <span className="text-xl font-bold tracking-tight text-foreground">Bridge</span>
            </div>

            <div className="flex flex-col gap-2">
              <p className="font-mono text-xs font-medium tracking-wider text-primary uppercase">
                PORTAL KARIER AI TERKENDALI
              </p>
              <h1 className="text-3xl leading-tight font-bold tracking-tight text-foreground">
                Rekrutmen dua arah yang transparan dan terkendali.
              </h1>
              <p className="text-sm leading-relaxed text-text-secondary">
                Membantu fresh graduate dan tim HR mengambil keputusan karier berbasis bukti yang
                dapat diaudit.
              </p>
            </div>
          </div>

          <ul className="divide-y divide-border/70 rounded-2xl border border-border/80 bg-card shadow-card">
            {FEATURE_PILLARS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3.5 p-4">
                  <div
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-lg",
                      item.badgeClass,
                    )}
                  >
                    <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-semibold text-foreground">{item.title}</span>
                    <span className="text-xs leading-5 text-text-secondary">
                      {item.description}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Lock className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
            <span>Kepatuhan pemrosesan data sesuai UU PDP No. 27 Tahun 2022.</span>
          </div>
        </div>
      </aside>

      {/* Panel Kanan 50% (Latar putih bersih tanpa bingkai luar) */}
      <div className="flex flex-col bg-card">
        {/* Header Brand Ringkas Mobile & Tablet (< 1024px) */}
        <header className="flex items-center justify-between border-b border-border px-5 py-3.5 lg:hidden">
          <div className="flex items-center gap-2.5">
            <img
              src="/bridge-logo-mark.png"
              alt="Bridge"
              className="size-8 shrink-0 rounded-lg object-cover"
            />
            <span className="text-base font-bold tracking-tight text-foreground">Bridge</span>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">UU PDP 2022</span>
        </header>

        <main className="flex flex-1 items-center justify-center px-6 py-10 sm:px-10">
          <div className="mx-auto w-full max-w-[400px]">
            {activeTab ? (
              <nav
                aria-label="Navigasi autentikasi"
                className="mb-6 flex items-center gap-6 border-b border-border"
              >
                <Link
                  to={`/register${querySuffix}`}
                  className={cn(
                    "relative pb-3 text-sm font-medium transition-colors",
                    activeTab === "register"
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Daftar Akun
                  {activeTab === "register" ? (
                    <motion.span
                      layoutId="auth-tab-underline"
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground"
                    />
                  ) : null}
                </Link>
                <Link
                  to={`/login${querySuffix}`}
                  className={cn(
                    "relative pb-3 text-sm font-medium transition-colors",
                    activeTab === "login"
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Masuk
                  {activeTab === "login" ? (
                    <motion.span
                      layoutId="auth-tab-underline"
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground"
                    />
                  ) : null}
                </Link>
              </nav>
            ) : null}

            <motion.div
              key={transitionKey}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {children}
            </motion.div>
          </div>
        </main>
      </div>
    </div>
  );
}
