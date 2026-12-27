import { ArrowLeft, Lock, ShieldAlert, SearchX } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@bridge/ui";
import { ROLE_DEFAULT_HOME, useAuthStore } from "@/stores/auth-store";

type ErrorCode = 401 | 403 | 404;

const ERROR_COPY: Record<
  ErrorCode,
  { title: string; description: string; icon: typeof Lock; showLogin?: boolean }
> = {
  401: {
    title: "Sesi Anda belum aktif",
    description:
      "Silakan masuk terlebih dahulu untuk mengakses halaman ini. Jika sesi Anda baru saja berakhir, masuk kembali untuk melanjutkan.",
    icon: Lock,
    showLogin: true,
  },
  403: {
    title: "Akses halaman dibatasi",
    description:
      "Akun Anda saat ini tidak memiliki izin untuk membuka area ini. Kembali ke ruang kerja sesuai peran Anda.",
    icon: ShieldAlert,
  },
  404: {
    title: "Halaman tidak ditemukan",
    description:
      "Tautan yang Anda buka mungkin telah dipindahkan atau tidak tersedia di Bridge.",
    icon: SearchX,
  },
};

export function ErrorPage({ code }: { code: ErrorCode }) {
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.role);
  const { title, description, icon: Icon, showLogin } = ERROR_COPY[code];
  const homePath = ROLE_DEFAULT_HOME[role];

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-8 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-md border border-border bg-muted text-text-secondary">
            <Icon className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <span className="font-mono text-xs font-medium text-muted-foreground">
            HTTP {code}
          </span>
        </div>

        <h1 className="mt-5 text-[22px] leading-7 font-semibold text-foreground">{title}</h1>
        <p className="mt-2 text-sm text-text-secondary">{description}</p>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          {showLogin ? (
            <Button asChild variant="ai">
              <Link to="/login">Masuk ke Bridge</Link>
            </Button>
          ) : (
            <Button asChild>
              <Link to={homePath}>Kembali ke Beranda</Link>
            </Button>
          )}
          <Button variant="secondary" onClick={() => navigate(-1)}>
            <ArrowLeft data-icon="inline-start" strokeWidth={1.5} />
            Kembali
          </Button>
        </div>
      </div>
    </main>
  );
}
