import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BadgeCheck,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FilePenLine,
  Link2,
  Lock,
  Mail,
  Plus,
  RotateCcw,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import {
  Badge,
  Button,
  Input,
  Label,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
} from "@bridge/ui";
import { CvDocumentPreview } from "@/components/cv/cv-document-preview";
import { CvUploadModal } from "@/components/cv/cv-upload-modal";
import { EvidenceRequestModal } from "@/components/cv/evidence-request-modal";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import {
  approveAndSyncCv,
  submitProofLink,
  updateProfileVisibility,
} from "@/lib/api/cv-api";
import { useMockStore } from "@/mocks/mockStore";

type InspectorTab = "needs-evidence" | "empty-fields" | "verified" | "profile-data";

const profileEditorSchema = z.object({
  fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter."),
  headline: z.string().trim().min(2, "Headline wajib diisi."),
  location: z.string().trim().min(2, "Lokasi wajib diisi."),
  summary: z.string().trim().min(10, "Ringkasan minimal 10 karakter."),
  internshipRole: z.string().trim().min(2, "Judul pengalaman wajib diisi."),
  educationTitle: z.string().trim().min(2, "Pendidikan wajib diisi."),
});

type ProfileEditorValues = z.infer<typeof profileEditorSchema>;

const proofLinkSchema = z.object({
  title: z.string().trim().min(3, "Judul proyek minimal 3 karakter."),
  url: z
    .string()
    .trim()
    .url("Masukkan URL bukti yang valid (diawali https://)."),
});

type ProofLinkValues = z.infer<typeof proofLinkSchema>;

export function SeekerCvPage() {
  const cvData = useMockStore((s) => s.cvData);
  const cvClaims = useMockStore((s) => s.cvClaims);
  const emptyFields = useMockStore((s) => s.emptyFields);
  const evidenceRequests = useMockStore((s) => s.evidenceRequests);
  const isDiscoverable = useMockStore((s) => s.isDiscoverable);
  const updateCvData = useMockStore((s) => s.updateCvData);
  const toggleIgnoreClaim = useMockStore((s) => s.toggleIgnoreClaim);
  const fillEmptyField = useMockStore((s) => s.fillEmptyField);
  const dismissEmptyField = useMockStore((s) => s.dismissEmptyField);

  const [activeTab, setActiveTab] = useState<InspectorTab>("needs-evidence");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [evidenceModalClaimId, setEvidenceModalClaimId] = useState<string | null>(null);
  const [highlightedClaimId, setHighlightedClaimId] = useState<string | null>(null);
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, string>>({});
  const [showAddProof, setShowAddProof] = useState(false);
  const [newSkill, setNewSkill] = useState("");
  const [syncing, setSyncing] = useState(false);

  const unverifiedClaims = useMemo(
    () => cvClaims.filter((c) => c.status === "UNVERIFIED_CLAIM"),
    [cvClaims],
  );
  const verifiedClaims = useMemo(
    () => cvClaims.filter((c) => c.status !== "UNVERIFIED_CLAIM"),
    [cvClaims],
  );
  const pendingEmptyFields = useMemo(
    () => emptyFields.filter((f) => !f.value && !f.dismissed),
    [emptyFields],
  );

  const checkoutClaim = useMemo(
    () => cvClaims.find((c) => c.id === "clm_deco_03"),
    [cvClaims],
  );
  const checkoutEvidence = checkoutClaim?.evidenceToken
    ? evidenceRequests[checkoutClaim.evidenceToken]
    : undefined;

  const activeEvidenceModalClaim = useMemo(
    () => cvClaims.find((c) => c.id === evidenceModalClaimId) ?? null,
    [cvClaims, evidenceModalClaimId],
  );

  const profileForm = useForm<ProfileEditorValues>({
    resolver: zodResolver(profileEditorSchema),
    defaultValues: {
      fullName: cvData.fullName,
      headline: cvData.headline,
      location: cvData.location,
      summary: cvData.summary,
      internshipRole: cvData.internshipRole,
      educationTitle: cvData.educationTitle,
    },
  });

  const proofForm = useForm<ProofLinkValues>({
    resolver: zodResolver(proofLinkSchema),
    defaultValues: { title: "", url: "" },
  });

  const watchedProfile = useWatch({ control: profileForm.control });

  // Sinkronkan form editor manual secara real-time ke pratinjau kertas CV sebelah kiri
  useEffect(() => {
    updateCvData({
      fullName: watchedProfile.fullName ?? cvData.fullName,
      headline: watchedProfile.headline ?? cvData.headline,
      location: watchedProfile.location ?? cvData.location,
      summary: watchedProfile.summary ?? cvData.summary,
      internshipRole: watchedProfile.internshipRole ?? cvData.internshipRole,
      educationTitle: watchedProfile.educationTitle ?? cvData.educationTitle,
    });
  }, [
    watchedProfile.fullName,
    watchedProfile.headline,
    watchedProfile.location,
    watchedProfile.summary,
    watchedProfile.internshipRole,
    watchedProfile.educationTitle,
    updateCvData,
    cvData.fullName,
    cvData.headline,
    cvData.location,
    cvData.summary,
    cvData.internshipRole,
    cvData.educationTitle,
  ]);

  async function handleVisibilityToggle(checked: boolean) {
    try {
      await updateProfileVisibility(checked);
      toast.success(
        checked ? "Profil aktif di pencarian HR" : "Profil disembunyikan dari pencarian HR",
      );
    } catch {
      toast.error("Gagal memperbarui visibilitas profil");
    }
  }

  const isManualMode = activeTab === "profile-data";

  const headerConfig = useMemo(
    () => ({
      title: "CV & Claim Guard",
      customCanvas: true,
      leftSlot: (
        <>
          {cvData.parseStatus === "pending" || cvData.parseStatus === "processing" ? (
            <Badge variant="info">
              <Clock /> Memproses Ekstraksi…
            </Badge>
          ) : cvData.parseStatus === "failed" ? (
            <Badge variant="destructive">
              <XCircle /> Ekstraksi Gagal
            </Badge>
          ) : isManualMode ? (
            <Badge variant="info">
              <FilePenLine /> CV Builder Manual
            </Badge>
          ) : (
            <Badge variant="success">
              <BadgeCheck /> Ekstraksi CV Berhasil
            </Badge>
          )}
        </>
      ),
      rightSlot: (
        <div className="flex items-center gap-2">
          <div className="hidden h-8 items-center gap-2 rounded-full border border-border bg-background px-3 md:flex">
            <Switch
              id="topbar-discoverable"
              checked={isDiscoverable}
              onCheckedChange={(checked) => void handleVisibilityToggle(checked)}
            />
            <Label
              htmlFor="topbar-discoverable"
              className="cursor-pointer text-xs font-medium text-foreground"
            >
              Profil dapat dicari HR
            </Label>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-8 text-xs"
            onClick={() => setUploadOpen(true)}
          >
            <Upload data-icon="inline-start" strokeWidth={1.5} />
            Unggah CV
          </Button>

          <Button
            type="button"
            variant={isManualMode ? "default" : "secondary"}
            size="sm"
            className="hidden h-8 text-xs sm:inline-flex"
            onClick={() =>
              setActiveTab((prev) => (prev === "profile-data" ? "needs-evidence" : "profile-data"))
            }
          >
            CV Builder Manual
          </Button>
        </div>
      ),
    }),
    [cvData.parseStatus, isDiscoverable, isManualMode],
  );

  useAppShellHeader(headerConfig);

  function focusUnverifiedClaim() {
    setActiveTab("needs-evidence");
    setHighlightedClaimId("clm_deco_03");
    window.setTimeout(() => setHighlightedClaimId(null), 1600);
  }

  function handleAddSkill() {
    const trimmed = newSkill.trim();
    if (!trimmed) return;
    if (cvData.skills.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      toast.warning("Skill tersebut sudah ada di daftar");
      return;
    }
    updateCvData({ skills: [...cvData.skills, trimmed] });
    setNewSkill("");
  }

  function handleRemoveSkill(skill: string) {
    updateCvData({ skills: cvData.skills.filter((s) => s !== skill) });
  }

  async function handleAddProofLink(values: ProofLinkValues) {
    try {
      await submitProofLink(cvData.id, values.url, values.title);
      proofForm.reset();
      setShowAddProof(false);
      toast.success("Tautan bukti ditambahkan", {
        description: `${values.title} masuk daftar Terverifikasi sebagai Tautan Bukti.`,
      });
    } catch {
      toast.error("Gagal menambahkan tautan bukti");
    }
  }

  function handleSaveDraft() {
    toast.success("Draft ekstraksi CV disimpan", {
      description: "Data belum disinkronkan ke profil utama hingga Anda menyetujuinya.",
    });
  }

  async function handleApproveAndSync() {
    setSyncing(true);
    try {
      await approveAndSyncCv(cvData.id);
      toast.success("CV disetujui & disinkronkan ke profil", {
        description: "Perubahan tercatat otomatis di riwayat audit dan siap untuk pencocokan.",
      });
    } catch {
      toast.error("Gagal menyinkronkan CV ke profil");
    } finally {
      setSyncing(false);
    }
  }

  async function copyEvidenceLink(token: string) {
    const url = `${window.location.origin}/evidence/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Tautan verifikasi disalin", { description: url });
    } catch {
      toast.error("Gagal menyalin tautan");
    }
  }

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      {/* Layout 2 Kolom (Kiri: Pratinjau CV | Kanan: Inspektor Claim Guard lebih lega) */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(500px,0.95fr)]">
        {/* Kolom Kiri — Panel Pratinjau Dokumen CV */}
        <CvDocumentPreview
          cvData={cvData}
          checkoutClaim={checkoutClaim}
          checkoutEvidence={checkoutEvidence}
          dockerFieldValue={emptyFields.find((f) => f.id === "field_docker")?.value}
          highlightedClaimId={highlightedClaimId}
          onClickUnverifiedClaim={focusUnverifiedClaim}
          onClickVerifiedClaim={() => setActiveTab("verified")}
        />

        {/* Kolom Kanan — Panel Inspektor Claim Guard & Review Ekstraksi */}
        <section
          aria-label="Inspektor Claim Guard dan ekstraksi CV"
          className="flex flex-col rounded-2xl border border-border/80 bg-card p-5"
        >
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as InspectorTab)}
            className="w-full"
          >
            <TabsList className="w-full gap-4 overflow-x-auto overflow-y-hidden whitespace-nowrap">
              <TabsTrigger value="needs-evidence" className="shrink-0 text-xs sm:text-sm">
                <span>Perlu Bukti</span>
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-warning-bg px-1.5 font-mono text-[11px] font-semibold text-warning-text tabular-nums">
                  {unverifiedClaims.length}
                </span>
              </TabsTrigger>

              <TabsTrigger value="empty-fields" className="shrink-0 text-xs sm:text-sm">
                <span>Bidang Kosong</span>
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 font-mono text-[11px] font-semibold text-text-secondary tabular-nums">
                  {pendingEmptyFields.length}
                </span>
              </TabsTrigger>

              <TabsTrigger value="verified" className="shrink-0 text-xs sm:text-sm">
                <span>Terverifikasi</span>
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-success-bg px-1.5 font-mono text-[11px] font-semibold text-success-text tabular-nums">
                  {verifiedClaims.length}
                </span>
              </TabsTrigger>

              <TabsTrigger value="profile-data" className="shrink-0 text-xs sm:text-sm">
                Data Profil
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: PERLU BUKTI */}
            <TabsContent value="needs-evidence" className="flex flex-col gap-5 pt-4">
              {unverifiedClaims.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-success-border bg-success-bg/60 p-5 text-center">
                  <BadgeCheck className="size-6 text-success-text" strokeWidth={1.5} aria-hidden />
                  <p className="text-sm font-semibold text-foreground">
                    Semua klaim utama telah didukung bukti
                  </p>
                  <p className="text-xs text-text-secondary">
                    Tidak ada klaim tertahan saat ini. Anda siap menyetujui dan menyinkronkan CV.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {unverifiedClaims.map((claim) => {
                    const req = claim.evidenceToken
                      ? evidenceRequests[claim.evidenceToken]
                      : undefined;
                    const isWaitingRef = req?.status === "sent";
                    const isDeclined = req?.status === "declined";

                    return (
                      <div
                        key={claim.id}
                        className={cn(
                          "flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-xs transition-colors",
                          isWaitingRef
                            ? "border-l-4 border-l-primary"
                            : "border-l-4 border-l-amber-500",
                          highlightedClaimId === claim.id && "ring-2 ring-amber-400/60",
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {isWaitingRef ? (
                            <Badge variant="info">
                              <Clock /> Menunggu Referensi
                            </Badge>
                          ) : isDeclined ? (
                            <Badge variant="destructive">
                              <XCircle /> Ditolak Referensi
                            </Badge>
                          ) : (
                            <Badge variant="warning">
                              <AlertTriangle /> Perlu Bukti
                            </Badge>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {claim.contextLabel}
                          </span>
                        </div>

                        <div className="flex flex-col gap-1">
                          <h3 className="text-sm leading-snug font-semibold text-foreground">
                            {claim.text}
                          </h3>
                          <p className="text-xs leading-relaxed text-text-secondary">
                            {isDeclined && claim.verificationNote
                              ? claim.verificationNote
                              : "Klaim metrik 40% belum didukung bukti kuantitatif atau konfirmasi atasan. Klaim ini otomatis ditahan saat melamar agar profilmu tetap akurat."}
                          </p>
                        </div>

                        {claim.ignored ? (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs text-text-secondary">
                            <span>Klaim diabaikan sementara (tetap tidak dikirim otomatis).</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-primary"
                              onClick={() => {
                                toggleIgnoreClaim(claim.id, false);
                                toast("Klaim dipulihkan ke daftar Perlu Bukti");
                              }}
                            >
                              <RotateCcw data-icon="inline-start" strokeWidth={1.5} />
                              Pulihkan
                            </Button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <Button
                              type="button"
                              variant="ai"
                              size="sm"
                              onClick={() => setEvidenceModalClaimId(claim.id)}
                            >
                              <Mail data-icon="inline-start" strokeWidth={1.5} />
                              {isWaitingRef ? "Buat Ulang Draft Request" : "Draft Evidence Request"}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                toggleIgnoreClaim(claim.id, true);
                                toast("Klaim ditandai diabaikan", {
                                  description: "Anda dapat memulihkannya kapan saja.",
                                });
                              }}
                            >
                              Abaikan klaim
                            </Button>
                          </div>
                        )}

                        {req && isWaitingRef ? (
                          <div className="flex flex-col gap-2 rounded-lg border border-primary-border bg-primary-soft/60 p-3 text-xs">
                            <p className="font-medium text-foreground">
                              Menunggu konfirmasi {req.referenceName} ({req.referenceEmail}) ·
                              Berlaku 7 hari
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                onClick={() => void copyEvidenceLink(req.token)}
                              >
                                <Copy data-icon="inline-start" strokeWidth={1.5} />
                                Salin Tautan
                              </Button>
                              <Button
                                asChild
                                variant="secondary"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                              >
                                <Link to={`/evidence/${req.token}`}>
                                  <ExternalLink data-icon="inline-start" strokeWidth={1.5} />
                                  Buka Pratinjau /evidence
                                </Link>
                              </Button>
                            </div>
                          </div>
                        ) : null}

                        <p className="text-[11px] text-muted-foreground">
                          Draf konfirmasi akan tercatat otomatis di riwayat audit.
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Seksi Sudah Terverifikasi */}
              <div className="flex flex-col gap-2.5">
                <h3 className="text-xs font-semibold text-text-secondary">
                  Sudah Terverifikasi ({verifiedClaims.length})
                </h3>
                <div className="flex flex-col gap-2">
                  {verifiedClaims.map((claim) => {
                    const isCred = claim.status === "VERIFIED_CREDENTIAL";
                    return (
                      <button
                        key={claim.id}
                        type="button"
                        onClick={() => setActiveTab("verified")}
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-3 text-left transition-colors hover:border-border-strong hover:bg-background/60"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {isCred ? (
                            <BadgeCheck
                              className="size-4 shrink-0 text-success-text"
                              strokeWidth={1.5}
                              aria-hidden
                            />
                          ) : (
                            <Link2
                              className="size-4 shrink-0 text-primary"
                              strokeWidth={1.5}
                              aria-hidden
                            />
                          )}
                          <span className="text-sm leading-snug font-medium text-foreground">
                            {claim.text}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge variant={isCred ? "success" : "info"}>
                            {isCred ? <BadgeCheck /> : <Link2 />}
                            {isCred ? "Kredensial Terverifikasi" : "Tautan Bukti"}
                          </Badge>
                          <ChevronRight
                            className="size-4 text-muted-foreground"
                            strokeWidth={1.5}
                            aria-hidden
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Banner Bidang Kosong */}
              {pendingEmptyFields.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-4 py-3 text-xs">
                  <span className="text-text-secondary">
                    {pendingEmptyFields.length} bidang kosong (
                    {pendingEmptyFields.map((f) => f.label.split(" / ")[0]).join(" & ")}) menunggu
                    dilengkapi
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("empty-fields")}
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                  >
                    Buka tab <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden />
                  </button>
                </div>
              ) : null}
            </TabsContent>

            {/* TAB 2: BIDANG KOSONG */}
            <TabsContent value="empty-fields" className="flex flex-col gap-3 pt-4">
              <p className="text-xs leading-relaxed text-text-secondary">
                Bidang yang tidak terdeteksi di CV ditandai sebagai{" "}
                <span className="font-mono font-medium text-foreground">null ≠ 0</span> — tidak
                dianggap nol oleh sistem pencocokan sampai Anda melengkapinya.
              </p>

              {emptyFields.map((field) => {
                const draftVal = fieldDrafts[field.id] ?? field.value ?? "";
                const isCompleted = Boolean(field.value);
                return (
                  <div
                    key={field.id}
                    className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Label
                        htmlFor={`empty-${field.id}`}
                        className="text-sm font-semibold text-foreground"
                      >
                        {field.label}
                      </Label>
                      {isCompleted ? (
                        <Badge variant="success">
                          <BadgeCheck /> Dilengkapi
                        </Badge>
                      ) : field.dismissed ? (
                        <Badge variant="neutral">
                          <Archive /> Dibiarkan kosong
                        </Badge>
                      ) : (
                        <Badge variant="neutral">
                          <Archive /> Informasi Belum Tersedia
                        </Badge>
                      )}
                    </div>

                    <p className="text-xs text-text-secondary">{field.description}</p>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        id={`empty-${field.id}`}
                        value={draftVal}
                        onChange={(e) =>
                          setFieldDrafts((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                        className="h-9 text-sm"
                      />
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="default"
                          className="h-9"
                          onClick={() => {
                            const cleaned = draftVal.trim();
                            if (!cleaned) {
                              toast.warning("Isi nilai bidang terlebih dahulu");
                              return;
                            }
                            fillEmptyField(field.id, cleaned);
                            toast.success(`${field.label} disimpan`);
                          }}
                        >
                          Simpan Bidang
                        </Button>
                        {!isCompleted && !field.dismissed ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-9 text-xs"
                            onClick={() => {
                              dismissEmptyField(field.id);
                              toast(`${field.label} dibiarkan kosong`);
                            }}
                          >
                            Biarkan kosong
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </TabsContent>

            {/* TAB 3: TERVERIFIKASI */}
            <TabsContent value="verified" className="flex flex-col gap-3 pt-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-text-secondary">
                  Klaim dengan kredensial terverifikasi atau tautan bukti publik.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs"
                  onClick={() => setShowAddProof((v) => !v)}
                >
                  <Plus data-icon="inline-start" strokeWidth={1.5} />
                  Tambah Tautan Bukti
                </Button>
              </div>

              {showAddProof ? (
                <form
                  onSubmit={proofForm.handleSubmit(handleAddProofLink)}
                  className="flex flex-col gap-3 rounded-xl border border-primary-border bg-primary-soft/40 p-4"
                >
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="proof-title">Judul Proyek / Bukti</Label>
                    <Input
                      id="proof-title"
                      placeholder="Contoh: Layanan Pembayaran API"
                      className="h-9 bg-card"
                      aria-invalid={Boolean(proofForm.formState.errors.title)}
                      {...proofForm.register("title")}
                    />
                    {proofForm.formState.errors.title ? (
                      <p className="text-xs text-destructive-text">
                        {proofForm.formState.errors.title.message}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="proof-url">URL Bukti</Label>
                    <Input
                      id="proof-url"
                      placeholder="https://github.com/deco-akbar/..."
                      className="h-9 bg-card"
                      aria-invalid={Boolean(proofForm.formState.errors.url)}
                      {...proofForm.register("url")}
                    />
                    {proofForm.formState.errors.url ? (
                      <p className="text-xs text-destructive-text">
                        {proofForm.formState.errors.url.message}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowAddProof(false)}
                    >
                      Batal
                    </Button>
                    <Button type="submit" size="sm" variant="ai">
                      Simpan Tautan
                    </Button>
                  </div>
                </form>
              ) : null}

              <div className="flex flex-col gap-2.5">
                {verifiedClaims.map((claim) => {
                  const isCred = claim.status === "VERIFIED_CREDENTIAL";
                  return (
                    <div
                      key={claim.id}
                      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge variant={isCred ? "success" : "info"}>
                          {isCred ? <BadgeCheck /> : <Link2 />}
                          {isCred ? "Kredensial Terverifikasi" : "Tautan Bukti"}
                        </Badge>
                        <span className="text-xs text-muted-foreground">{claim.contextLabel}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-foreground">{claim.text}</h3>
                      <p className="text-xs text-text-secondary">{claim.source}</p>
                      {claim.credentialId ? (
                        <p className="font-mono text-xs text-muted-foreground">
                          ID Kredensial: {claim.credentialId}
                        </p>
                      ) : null}
                      {claim.evidenceUrl ? (
                        <a
                          href={claim.evidenceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex w-fit items-center gap-1.5 font-mono text-xs font-medium text-primary hover:underline"
                        >
                          {claim.evidenceUrl}
                          <ExternalLink className="size-3.5" strokeWidth={1.5} aria-hidden />
                        </a>
                      ) : null}
                      {claim.verificationNote ? (
                        <p className="rounded-lg border border-success-border bg-success-bg/50 px-3 py-2 text-xs text-success-text">
                          Catatan referensi: &ldquo;{claim.verificationNote}&rdquo;
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </TabsContent>

            {/* TAB 4: DATA PROFIL (CV BUILDER MANUAL) */}
            <TabsContent value="profile-data" className="flex flex-col gap-4 pt-4">
              <p className="text-xs text-text-secondary">
                Sunting hasil ekstraksi secara manual. Setiap perubahan langsung tampil pada
                pratinjau kertas CV di sebelah kiri.
              </p>

              <form className="flex flex-col gap-3.5" onSubmit={(e) => e.preventDefault()}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="cv-fullname">Nama Lengkap</Label>
                    <Input id="cv-fullname" {...profileForm.register("fullName")} />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="cv-location">Lokasi</Label>
                    <Input id="cv-location" {...profileForm.register("location")} />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="cv-headline">Headline</Label>
                  <Input id="cv-headline" {...profileForm.register("headline")} />
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="cv-summary">Ringkasan</Label>
                  <Textarea id="cv-summary" rows={3} {...profileForm.register("summary")} />
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="cv-exp">Pengalaman Utama</Label>
                  <Input id="cv-exp" {...profileForm.register("internshipRole")} />
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="cv-edu">Pendidikan</Label>
                  <Input id="cv-edu" {...profileForm.register("educationTitle")} />
                </div>

                {/* Skill Chips */}
                <div className="flex flex-col gap-2">
                  <Label htmlFor="cv-new-skill">Keahlian Teknis</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {cvData.skills.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground"
                      >
                        {skill}
                        <button
                          type="button"
                          aria-label={`Hapus skill ${skill}`}
                          onClick={() => handleRemoveSkill(skill)}
                          className="rounded-xs text-muted-foreground hover:text-destructive-text"
                        >
                          <X className="size-3" strokeWidth={1.75} aria-hidden />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      id="cv-new-skill"
                      value={newSkill}
                      onChange={(e) => setNewSkill(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddSkill();
                        }
                      }}
                      placeholder="Tambah skill baru (mis. Docker)…"
                      className="h-9 text-sm"
                    />
                    <Button type="button" variant="secondary" size="sm" className="h-9" onClick={handleAddSkill}>
                      <Plus data-icon="inline-start" strokeWidth={1.5} />
                      Tambah
                    </Button>
                  </div>
                </div>
              </form>
            </TabsContent>
          </Tabs>
        </section>
      </div>

      {/* Sticky Bottom HITL Bar */}
      <div className="sticky bottom-3 z-10 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card/95 px-5 py-3.5 shadow-card backdrop-blur">
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <Lock className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
          <span>AI tidak menyinkronkan data ke profil tanpa persetujuanmu.</span>
          {cvData.cvSyncedAt ? (
            <Badge variant="success" className="hidden sm:inline-flex">
              <BadgeCheck /> Tersinkron
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="button" variant="secondary" size="sm" onClick={handleSaveDraft}>
            Simpan Draft
          </Button>
          <Button
            type="button"
            variant="ai"
            size="sm"
            disabled={syncing}
            onClick={() => void handleApproveAndSync()}
          >
            {syncing ? "Menyinkronkan…" : "Setujui & Sinkronkan ke Profil"}
          </Button>
        </div>
      </div>

      {/* Modal Unggah CV */}
      <CvUploadModal
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onFallbackManual={() => setActiveTab("profile-data")}
      />

      {/* Modal 03b — Draft Evidence Request */}
      {activeEvidenceModalClaim ? (
        <EvidenceRequestModal
          open={Boolean(activeEvidenceModalClaim)}
          onOpenChange={(open) => {
            if (!open) setEvidenceModalClaimId(null);
          }}
          claim={activeEvidenceModalClaim}
        />
      ) : null}
    </div>
  );
}
