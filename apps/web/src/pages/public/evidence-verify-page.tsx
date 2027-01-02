import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  FileCheck2,
  Info,
  Lock,
  MessageSquareText,
  XCircle,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Badge, Button, Label, Separator, Textarea, cn } from "@bridge/ui";
import { fetchPublicEvidence, submitPublicEvidenceResponse } from "@/lib/api/cv-api";
import { IS_MOCK_MODE } from "@/lib/env";
import type { EvidenceDecision } from "@/mocks/mockStore";

const DECISION_OPTIONS: {
  value: EvidenceDecision;
  title: string;
  description: string;
  icon: typeof CheckCircle2;
  activeBorder: string;
}[] = [
  {
    value: "VERIFIED",
    title: "Konfirmasi Akurat",
    description: "Data klaim sesuai dengan pengalaman dan kontribusi pelamar.",
    icon: CheckCircle2,
    activeBorder: "border-success bg-success-bg/50",
  },
  {
    value: "CLARIFIED",
    title: "Konfirmasi dengan Catatan / Revisi",
    description: "Benar secara garis besar, dengan penyesuaian konteks atau angka di catatan.",
    icon: MessageSquareText,
    activeBorder: "border-primary bg-primary-soft/50",
  },
  {
    value: "DECLINED",
    title: "Tolak / Tidak Dapat Mengonfirmasi",
    description: "Saya memilih tidak mengonfirmasi klaim ini (referensi berhak menolak tanpa paksaan).",
    icon: XCircle,
    activeBorder: "border-destructive bg-destructive-bg/50",
  },
];

export function EvidenceVerifyPage() {
  const { token = "" } = useParams<{ token: string }>();
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<EvidenceDecision>("VERIFIED");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const { data, isLoading: loading } = useQuery({
    queryKey: ["public-evidence", token],
    queryFn: () => fetchPublicEvidence(token),
  });

  const request = data?.request ?? null;
  const errorStatus = data?.errorStatus ?? null;
  const isGone = errorStatus === "gone";
  const isNotFound = errorStatus === "not_found" || (!request && !isGone);

  async function handleSubmit() {
    if (!request) return;
    setSubmitting(true);
    try {
      const res = await submitPublicEvidenceResponse(token, decision, note);
      if (res.ok) {
        await queryClient.invalidateQueries({ queryKey: ["public-evidence", token] });
        toast.success("Respons verifikasi telah direkam");
      }
    } catch {
      toast.error("Gagal mengirim respons verifikasi");
    } finally {
      setSubmitting(false);
    }
  }

  const isConsumed = request?.status === "responded" || request?.status === "declined";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 sm:px-6">
      <div className="w-full max-w-xl rounded-2xl border border-border bg-card shadow-card">
        {/* Header Portal Verifikasi */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <img
              src="/bridge-logo-mark.png"
              alt="Bridge"
              className="size-9 shrink-0 rounded-lg object-cover"
            />
            <span className="text-base font-bold tracking-tight text-foreground">Bridge</span>
          </div>
          <Badge variant="info">
            <Clock /> Tautan Verifikasi Sekali Pakai • Berlaku 7 Hari
          </Badge>
        </header>

        <div className="p-6">
          {loading ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Memuat permintaan verifikasi…
            </p>
          ) : isGone ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <div className="flex size-11 items-center justify-center rounded-xl border border-amber-300/80 bg-amber-50 text-amber-700">
                <Clock className="size-5" strokeWidth={1.5} aria-hidden />
              </div>
              <div className="flex max-w-md flex-col gap-1">
                <h1 className="text-lg font-semibold text-foreground">
                  Tautan Verifikasi Sudah Digunakan atau Kedaluwarsa
                </h1>
                <p className="text-sm leading-relaxed text-text-secondary">
                  Tautan verifikasi sekali pakai ini telah direspons sebelumnya atau masa berlakunya
                  (7 hari) telah berakhir. Hubungi pelamar jika diperlukan tautan baru.
                </p>
              </div>
              {IS_MOCK_MODE ? (
                <Button asChild variant="secondary" size="sm" className="mt-2">
                  <Link to="/seeker/cv">Kembali ke CV &amp; Claim Guard</Link>
                </Button>
              ) : null}
            </div>
          ) : isNotFound || !request ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <div className="flex size-11 items-center justify-center rounded-xl border border-destructive-border bg-destructive-bg text-destructive-text">
                <AlertCircle className="size-5" strokeWidth={1.5} aria-hidden />
              </div>
              <div className="flex max-w-md flex-col gap-1">
                <h1 className="text-lg font-semibold text-foreground">
                  Tautan Verifikasi Tidak Ditemukan
                </h1>
                <p className="text-sm leading-relaxed text-text-secondary">
                  Tautan verifikasi yang Anda buka tidak valid atau tidak terdaftar di sistem
                  Bridge. Pastikan alamat tautan sudah lengkap dan benar.
                </p>
              </div>
              {IS_MOCK_MODE ? (
                <Button asChild variant="secondary" size="sm" className="mt-2">
                  <Link to="/seeker/cv">Kembali ke CV &amp; Claim Guard</Link>
                </Button>
              ) : null}
            </div>
          ) : isConsumed ? (
            <div className="flex flex-col items-center gap-3.5 py-8 text-center">
              <div className="flex size-11 items-center justify-center rounded-xl border border-success-border bg-success-bg text-success-text">
                <FileCheck2 className="size-5" strokeWidth={1.5} aria-hidden />
              </div>
              <div className="flex max-w-md flex-col gap-1">
                <h1 className="text-lg font-semibold text-foreground">
                  Respons Sudah Diterima
                </h1>
                <p className="text-sm text-text-secondary">
                  Tautan sekali pakai ini telah digunakan untuk merespons permintaan konfirmasi dari{" "}
                  <span className="font-medium text-foreground">{request.requesterName}</span>.
                </p>
              </div>
              {request.decision === "DECLINED" ? (
                <Badge variant="destructive">
                  <XCircle /> Status: Ditolak Referensi
                </Badge>
              ) : request.decision === "CLARIFIED" ? (
                <Badge variant="info">
                  <Info /> Status: Dikonfirmasi dengan Catatan
                </Badge>
              ) : (
                <Badge variant="success">
                  <BadgeCheck /> Status: Dikonfirmasi Akurat
                </Badge>
              )}
              {request.responseNote ? (
                <p className="w-full rounded-xl border border-border bg-background px-4 py-3 text-left text-xs text-text-secondary">
                  Catatan Anda: &ldquo;{request.responseNote}&rdquo;
                </p>
              ) : null}
              {IS_MOCK_MODE ? (
                <Button asChild variant="ai" size="sm" className="mt-2">
                  <Link to="/seeker/cv">Lihat Pembaruan di CV &amp; Claim Guard</Link>
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-1">
                <h1 className="text-xl font-bold tracking-tight text-foreground">
                  Konfirmasi Klaim Pengalaman
                </h1>
                <p className="text-sm text-text-secondary">
                  Tidak perlu membuat akun. Respons Anda hanya digunakan untuk memverifikasi akurasi
                  klaim di bawah ini.
                </p>
              </div>

              {/* Info Pelamar & Referensi */}
              <dl className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-background p-4 text-xs sm:grid-cols-2">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">Nama Pelamar</dt>
                  <dd className="text-sm font-semibold text-foreground">{request.requesterName}</dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">Referensi</dt>
                  <dd className="text-sm font-semibold text-foreground">
                    {request.referenceLabel}
                  </dd>
                </div>
              </dl>

              {/* Kotak Kutipan Klaim */}
              <div className="flex flex-col gap-1 rounded-xl border border-amber-300/80 bg-amber-50/70 p-4">
                <span className="text-xs font-semibold text-amber-700">
                  Klaim yang Dimintakan Konfirmasi
                </span>
                <p className="text-sm leading-relaxed font-medium text-foreground">
                  &ldquo;{request.claimQuote}&rdquo;
                </p>
              </div>

              <Separator />

              {/* 3 Pilihan Respons Referensi */}
              <div role="radiogroup" aria-label="Pilihan respons referensi" className="flex flex-col gap-2.5">
                <Label className="text-xs font-semibold text-foreground">
                  Pilih Respons Anda
                </Label>
                {DECISION_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const selected = decision === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setDecision(opt.value)}
                      className={cn(
                        "flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors",
                        selected
                          ? opt.activeBorder
                          : "border-border bg-card hover:border-border-strong",
                      )}
                    >
                      <Icon
                        className={cn(
                          "mt-0.5 size-4 shrink-0",
                          selected ? "text-foreground" : "text-muted-foreground",
                        )}
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-semibold text-foreground">{opt.title}</span>
                        <span className="text-xs leading-4 text-text-secondary">
                          {opt.description}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Catatan Tambahan */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="evidence-note" className="text-xs font-semibold text-foreground">
                  Catatan Tambahan (Opsional)
                </Label>
                <Textarea
                  id="evidence-note"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Tambahkan konteks, angka revisi, atau alasan singkat bila perlu…"
                />
              </div>

              <Button
                type="button"
                variant="ai"
                className="w-full"
                disabled={submitting}
                onClick={() => void handleSubmit()}
              >
                {submitting ? "Mengirim respons…" : "Kirim Respons Verifikasi"}
              </Button>

              <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                <Lock className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
                Tautan ini hanya berlaku satu kali dan tercatat di riwayat audit Bridge.
              </p>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
