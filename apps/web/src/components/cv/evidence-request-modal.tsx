import { useState } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from "@bridge/ui";
import { approveEvidenceRequest } from "@/lib/api/cv-api";
import type { MockCvClaim } from "@/mocks/mockStore";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

const DEFAULT_RECIPIENT = "Bangkit (Tech Lead Magang) — bangkit@tokokita.id";

const DEFAULT_MESSAGE = `Halo Mas Bangkit,

Saya Deco Akbar, eks-intern backend di proyek e-commerce TokoKita. Saat ini saya menyiapkan lamaran kerja dan ingin memastikan data di CV tetap akurat.

Boleh minta konfirmasi singkat terkait peningkatan konversi checkout sebesar 40%? Mas cukup membalas lewat tautan sekali pakai di bawah (berlaku 7 hari, tanpa perlu membuat akun).

Terima kasih banyak atas bantuannya, Mas.

Salam,
Deco Akbar`;

interface EvidenceRequestModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  claim: MockCvClaim;
}

export function EvidenceRequestModal({ open, onOpenChange, claim }: EvidenceRequestModalProps) {
  const navigate = useNavigate();
  const [recipient, setRecipient] = useState(DEFAULT_RECIPIENT);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [recipientError, setRecipientError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function extractRecipientInfo(raw: string) {
    const emailMatch = raw.match(EMAIL_PATTERN);
    const email = emailMatch?.[0] ?? "";
    const namePart = raw
      .replace(email, "")
      .replace(/[—–-]\s*$/, "")
      .trim();
    const referenceName = namePart.split("(")[0]?.trim() || "Referensi";
    return { email, referenceName };
  }

  async function handleCopyMessage() {
    const previewLink = `${window.location.origin}/evidence/${claim.evidenceToken ?? "pratinjau"}`;
    const fullText = `${message.trim()}\n\nTautan verifikasi sekali pakai: ${previewLink}`;
    try {
      await navigator.clipboard.writeText(fullText);
      toast.success("Draf pesan disalin ke papan klip");
    } catch {
      toast.error("Gagal menyalin pesan", {
        description: "Salin teks secara manual dari kolom pesan.",
      });
    }
  }

  async function handleApproveAndSend() {
    const { email, referenceName } = extractRecipientInfo(recipient);
    if (!email) {
      setRecipientError("Masukkan alamat email referensi yang valid (contoh: bangkit@tokokita.id).");
      return;
    }
    setRecipientError(null);
    setSubmitting(true);

    try {
      const created = await approveEvidenceRequest({
        claimId: claim.id,
        referenceLabel: recipient.trim(),
        referenceName,
        referenceEmail: email,
        message: message.trim(),
      });

      onOpenChange(false);
      toast.success("Permintaan bukti disetujui & dikirim", {
        description: `Tautan sekali pakai untuk ${referenceName} berlaku 7 hari.`,
        action: {
          label: "Buka Tautan Bukti",
          onClick: () => navigate(`/evidence/${created.token}`),
        },
      });
    } catch {
      toast.error("Gagal mengirim permintaan bukti", {
        description: "Silakan coba kembali beberapa saat lagi.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[580px] gap-0 overflow-hidden p-0">
        {/* Header Modal */}
        <DialogHeader className="flex-row items-center gap-2.5 border-b border-border px-6 py-4 pr-12">
          <DialogTitle className="text-lg font-bold tracking-tight text-foreground">
            Buat Draf Permintaan Bukti
          </DialogTitle>
          <Badge variant="warning">
            <AlertTriangle /> Perlu Bukti
          </Badge>
          <DialogDescription className="sr-only">
            Tinjau penerima dan draf pesan permintaan konfirmasi bukti sebelum disetujui dan dikirim.
          </DialogDescription>
        </DialogHeader>

        {/* Body Modal */}
        <div className="flex flex-col gap-4 px-6 py-5">
          {/* Callout Klaim */}
          <div className="flex flex-col gap-1 rounded-xl border border-amber-300/80 bg-amber-50/70 p-4">
            <span className="text-xs font-semibold text-amber-700">
              Klaim yang Memerlukan Bukti
            </span>
            <p className="text-sm leading-relaxed font-medium text-foreground">
              &ldquo;{claim.quote}&rdquo;
            </p>
          </div>

          {/* Field Penerima / Referensi */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="evidence-recipient" className="text-xs font-semibold text-foreground">
              Penerima / Referensi
            </Label>
            <Input
              id="evidence-recipient"
              value={recipient}
              onChange={(e) => {
                setRecipient(e.target.value);
                if (recipientError) setRecipientError(null);
              }}
              aria-invalid={Boolean(recipientError)}
              placeholder="Nama (Jabatan) — email@perusahaan.id"
            />
            {recipientError ? (
              <p className="text-xs text-destructive-text">{recipientError}</p>
            ) : null}
          </div>

          {/* Field Draf Pesan Siap Kirim */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="evidence-message" className="text-xs font-semibold text-foreground">
                Draf Pesan Siap Kirim
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Tautan sekali pakai • berlaku 7 hari, tanpa akun
              </span>
            </div>
            <Textarea
              id="evidence-message"
              rows={9}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="leading-relaxed"
            />
          </div>

          {/* Banner Privasi & Audit */}
          <div className="flex items-start gap-2.5 text-xs leading-5 text-text-secondary">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-text-secondary"
              strokeWidth={1.5}
              aria-hidden
            />
            <span>
              Data kontak referensi hanya dipakai untuk permintaan bukti ini, referensi berhak
              menolak, dan proses tercatat otomatis di riwayat audit.
            </span>
          </div>
        </div>

        {/* Footer Modal */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background/60 px-6 py-4">
          <Button
            type="button"
            variant="ghost"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => void handleCopyMessage()}
            >
              Salin Pesan
            </Button>
            <Button
              type="button"
              variant="ai"
              disabled={submitting}
              onClick={() => void handleApproveAndSend()}
            >
              {submitting ? "Mengirim…" : "Setujui & Kirim Permintaan"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
