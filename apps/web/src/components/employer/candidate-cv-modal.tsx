import { AlertTriangle, BadgeCheck, FileText, Link2 } from "lucide-react";
import {
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Separator,
} from "@bridge/ui";
import type { MockCvClaim, MockHrCandidateDetail } from "@/mocks/mockStore";

interface CandidateCvModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidate: MockHrCandidateDetail;
  claims: MockCvClaim[];
}

export function CandidateCvModal({
  open,
  onOpenChange,
  candidate,
  claims,
}: CandidateCvModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>CV, Surat Lamaran &amp; Status Klaim — {candidate.name}</DialogTitle>
          <DialogDescription>
            {candidate.education} • {candidate.cvFileName} • {candidate.appliedDateLabel}
          </DialogDescription>
        </DialogHeader>

        <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1 text-xs">
          {/* Berkas CV */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3">
            <div className="flex items-center gap-2.5">
              <FileText className="size-4 text-primary" strokeWidth={1.5} aria-hidden />
              <div className="flex flex-col">
                <span className="font-mono text-xs font-semibold text-foreground">
                  {candidate.cvFileName}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Salinan CV terstruktur dari pelamar
                </span>
              </div>
            </div>
            <Badge variant="success" size="sm">
              <BadgeCheck /> Terverifikasi
            </Badge>
          </div>

          {/* Surat Lamaran */}
          <div className="flex flex-col gap-1.5">
            <h3 className="text-xs font-semibold text-foreground">Surat Lamaran (Cover Letter)</h3>
            <div className="rounded-xl border border-border bg-background p-4 leading-relaxed whitespace-pre-line text-foreground/90">
              {candidate.coverLetter}
            </div>
          </div>

          <Separator />

          {/* Status Klaim Claim Guard (FR-CLM-06) */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">
                Status Klaim CV (Claim Guard)
              </h3>
              <span className="text-[11px] text-muted-foreground">
                Klaim belum terverifikasi tidak otomatis dianggap palsu atau mengurangi skor
              </span>
            </div>

            {candidate.id === "usr_deco_01" ? (
              <ul className="flex flex-col gap-2">
                {claims.map((claim) => (
                  <li
                    key={claim.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-medium text-foreground">{claim.text}</span>
                      <span className="text-[11px] text-muted-foreground">{claim.source}</span>
                    </div>
                    {claim.status === "VERIFIED_CREDENTIAL" ? (
                      <Badge variant="success" size="sm">
                        <BadgeCheck /> Kredensial Terverifikasi
                      </Badge>
                    ) : claim.status === "PROOF_LINK" ? (
                      <Badge variant="info" size="sm">
                        <Link2 /> Tautan Bukti
                      </Badge>
                    ) : (
                      <Badge variant="warning" size="sm">
                        <AlertTriangle /> Belum Terverifikasi
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-border bg-background px-4 py-3 text-text-secondary">
                Seluruh klaim utama kandidat ini telah melampirkan bukti pendukung pada profil CV.
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
