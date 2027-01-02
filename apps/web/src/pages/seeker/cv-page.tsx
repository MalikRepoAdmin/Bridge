import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useForm, useWatch } from "react-hook-form";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BadgeCheck,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FilePenLine,
  FilePlus2,
  FileText,
  Link2,
  Lock,
  Mail,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  UserCheck,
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
import { DecimalInput } from "@/components/ui/formatted-inputs";
import {
  approveAndSyncCv,
  exportCvPdfApi,
  fetchCvClaimsApi,
  fetchCvListApi,
  fetchCvReviewApi,
  isValidUuid,
  saveManualCvBuilderApi,
  submitProofLink,
  updateCvReviewApi,
  updateProfileVisibility,
} from "@/lib/api/cv-api";
import { fetchMyProfile } from "@/lib/api/seeker-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { formatDecimalId } from "@/lib/number-format";
import {
  useMockStore,
  type MockCvCertificationItem,
  type MockCvData,
  type MockCvExperienceItem,
  type MockEmptyField,
  type MockEvidenceRequest,
} from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

const EMPTY_LIVE_CV_DATA: MockCvData = {
  id: "",
  fileName: "Draf CV Manual (Tanpa Berkas)",
  parseStatus: "success",
  fullName: "",
  headline: "",
  email: "",
  phone: "",
  location: "",
  linkedin: "",
  summary: "",
  internshipRole: "",
  internshipPeriod: "",
  internshipBullet1: "",
  internshipBullet2Claim: "",
  internshipBullet2Suffix: "",
  experiences: [],
  certifications: [],
  projectTitle: "",
  projectPeriod: "",
  projectDescription: "",
  projectProofLink: "",
  certificationTitle: "",
  certificationIssuer: "",
  educationTitle: "",
  educationInstitution: "",
  educationDegree: "",
  educationPeriod: "",
  gpa: null,
  skills: [],
  cvSyncedAt: null,
  isManualBlankDraft: true,
};

type InspectorTab = "needs-evidence" | "empty-fields" | "verified" | "profile-data";

const profileEditorSchema = z.object({
  fullName: z.string().trim(),
  headline: z.string().trim(),
  email: z.string().trim(),
  phone: z.string().trim(),
  location: z.string().trim(),
  linkedin: z.string().trim(),
  summary: z.string().trim(),
  educationInstitution: z.string().trim(),
  educationDegree: z.string().trim(),
  educationPeriod: z.string().trim(),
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
  const queryClient = useQueryClient();
  const authUser = useAuthStore((s) => s.user);

  const mockCvData = useMockStore((s) => s.cvData);
  const mockCvClaims = useMockStore((s) => s.cvClaims);
  const mockEmptyFields = useMockStore((s) => s.emptyFields);
  const mockEvidenceRequests = useMockStore((s) => s.evidenceRequests);
  const mockIsDiscoverable = useMockStore((s) => s.isDiscoverable);
  const mockUpdateCvData = useMockStore((s) => s.updateCvData);
  const startManualCvDraft = useMockStore((s) => s.startManualCvDraft);
  const toggleIgnoreClaim = useMockStore((s) => s.toggleIgnoreClaim);
  const mockFillEmptyField = useMockStore((s) => s.fillEmptyField);
  const mockDismissEmptyField = useMockStore((s) => s.dismissEmptyField);

  // Live API queries (hanya aktif saat VITE_USE_MOCK=false)
  const { data: liveCvList = [], isLoading: loadingLiveCvs } = useQuery({
    queryKey: ["me", "cvs", "raw"],
    queryFn: fetchCvListApi,
    enabled: !IS_MOCK_MODE,
  });

  const { data: liveProfile } = useQuery({
    queryKey: ["me", "profile"],
    queryFn: fetchMyProfile,
    enabled: !IS_MOCK_MODE,
  });

  const [liveCvData, setLiveCvData] = useState<MockCvData>(EMPTY_LIVE_CV_DATA);
  const [manualStartedInLive, setManualStartedInLive] = useState(false);
  const [liveDismissedFields, setLiveDismissedFields] = useState<Record<string, boolean>>({});
  const [liveFilledFields, setLiveFilledFields] = useState<Record<string, string>>({});
  const [liveEvidenceMap] = useState<Record<string, MockEvidenceRequest>>({});
  const [exportingPdf, setExportingPdf] = useState(false);

  const activeLiveCvId = useMemo(() => {
    if (IS_MOCK_MODE) return "";
    if (isValidUuid(liveCvData.id)) return liveCvData.id;
    return liveCvList[0]?.id ?? "";
  }, [liveCvData.id, liveCvList]);

  const { data: liveReview } = useQuery({
    queryKey: ["cv", "review", activeLiveCvId],
    queryFn: () => fetchCvReviewApi(activeLiveCvId),
    enabled: !IS_MOCK_MODE && isValidUuid(activeLiveCvId),
  });

  const { data: liveClaims = [] } = useQuery({
    queryKey: ["cv", "claims", activeLiveCvId],
    queryFn: () => fetchCvClaimsApi(activeLiveCvId),
    enabled: !IS_MOCK_MODE && isValidUuid(activeLiveCvId),
  });

  const cvData = IS_MOCK_MODE ? mockCvData : liveCvData;
  const cvClaims = IS_MOCK_MODE ? mockCvClaims : liveClaims;
  const evidenceRequests = IS_MOCK_MODE ? mockEvidenceRequests : liveEvidenceMap;
  const isDiscoverable = IS_MOCK_MODE
    ? mockIsDiscoverable
    : (liveProfile?.isSearchable ?? false);

  const emptyFields: MockEmptyField[] = useMemo(() => {
    if (IS_MOCK_MODE) return mockEmptyFields;
    const rawNames = liveReview?.empty_fields ?? [];
    if (rawNames.length === 0) return [];
    return rawNames.map((name) => ({
      id: `live_${name}`,
      label: name.replace(/_/g, " "),
      description:
        "Tidak ditemukan pada hasil ekstraksi CV. Lengkapi bila relevan untuk profil Anda.",
      placeholder: `Isi ${name.replace(/_/g, " ")}…`,
      value: liveFilledFields[`live_${name}`] ?? null,
      dismissed: Boolean(liveDismissedFields[`live_${name}`]),
    }));
  }, [mockEmptyFields, liveReview?.empty_fields, liveFilledFields, liveDismissedFields]);

  const updateCvData = useCallback(
    (partial: Partial<MockCvData>) => {
      if (IS_MOCK_MODE) {
        mockUpdateCvData(partial);
      } else {
        setLiveCvData((prev) => ({ ...prev, ...partial }));
      }
    },
    [mockUpdateCvData],
  );

  const fillEmptyField = useCallback(
    (fieldId: string, value: string) => {
      if (IS_MOCK_MODE) mockFillEmptyField(fieldId, value);
      else setLiveFilledFields((prev) => ({ ...prev, [fieldId]: value }));
    },
    [mockFillEmptyField],
  );

  const dismissEmptyField = useCallback(
    (fieldId: string) => {
      if (IS_MOCK_MODE) mockDismissEmptyField(fieldId);
      else setLiveDismissedFields((prev) => ({ ...prev, [fieldId]: true }));
    },
    [mockDismissEmptyField],
  );

  const [activeTab, setActiveTab] = useState<InspectorTab>(
    IS_MOCK_MODE ? "needs-evidence" : "profile-data",
  );
  const [uploadOpen, setUploadOpen] = useState(false);
  const [evidenceModalClaimId, setEvidenceModalClaimId] = useState<string | null>(null);
  const [highlightedClaimId, setHighlightedClaimId] = useState<string | null>(null);
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, string>>({});
  const [gpaDraft, setGpaDraft] = useState<number | null>(cvData.gpa ?? null);
  const [gpaError, setGpaError] = useState<string | null>(null);
  const [showAddProof, setShowAddProof] = useState(false);
  const [newSkill, setNewSkill] = useState("");
  const [syncing, setSyncing] = useState(false);

  // Hidrasi live CV pertama dari API saat ditemukan
  useEffect(() => {
    if (IS_MOCK_MODE) return;
    const first = liveCvList[0];
    if (!first) return;
    const timer = window.setTimeout(() => {
      setLiveCvData((prev) => {
      if (prev.id === first.id) {
        return { ...prev, parseStatus: first.parse_status };
      }
      const parsed = (liveReview?.parsed_data ?? first.parsed_data) as
        | {
            education?: Array<{
              institution?: string;
              degree?: string | null;
              major?: string | null;
              start_date?: string | null;
              end_date?: string | null;
            }>;
            experience?: Array<{
              company?: string;
              title?: string;
              start_date?: string | null;
              end_date?: string | null;
              description?: string | null;
            }>;
            skills?: string[];
          }
        | null
        | undefined;
      const firstEdu = parsed?.education?.[0];
      const mappedExperiences: MockCvExperienceItem[] = (parsed?.experience ?? []).map(
        (exp, idx) => ({
          id: `exp_api_${idx}`,
          role: exp.title ?? "",
          organization: exp.company ?? "",
          period: [exp.start_date, exp.end_date].filter(Boolean).join(" – "),
          description: exp.description ?? "",
        }),
      );
      return {
        ...EMPTY_LIVE_CV_DATA,
        id: first.id,
        fileName:
          first.source === "builder" ? "Draf CV Manual" : `CV_${first.id.slice(0, 6)}.pdf`,
        parseStatus: first.parse_status,
        fullName: liveProfile?.name || prev.fullName,
        headline: liveProfile?.headline || prev.headline,
        location: liveProfile?.location || prev.location,
        email: authUser?.email || prev.email,
        educationInstitution: firstEdu?.institution ?? "",
        educationDegree: [firstEdu?.degree, firstEdu?.major].filter(Boolean).join(" "),
        educationPeriod: [firstEdu?.start_date, firstEdu?.end_date].filter(Boolean).join(" – "),
        experiences: mappedExperiences,
        skills: parsed?.skills ?? [],
        isManualBlankDraft: first.source === "builder",
      };
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [liveCvList, liveReview, liveProfile, authUser?.email]);

  // Drag-resize panel kanan (desktop lg+)
  const DEFAULT_PANEL_WIDTH = 456;
  const MIN_PANEL_WIDTH = 456;
  const studioRef = useRef<HTMLDivElement | null>(null);
  const [inspectorWidth, setInspectorWidth] = useState(DEFAULT_PANEL_WIDTH);
  const [isResizing, setIsResizing] = useState(false);

  useEffect(() => {
    if (!isResizing) return;

    function handleMouseMove(e: MouseEvent) {
      if (!studioRef.current) return;
      const rect = studioRef.current.getBoundingClientRect();
      const rawWidth = rect.right - e.clientX;
      const maxWidth = Math.min(620, Math.floor(rect.width * 0.55));
      const clamped = Math.max(MIN_PANEL_WIDTH, Math.min(maxWidth, rawWidth));
      setInspectorWidth(clamped);
    }

    function handleMouseUp() {
      setIsResizing(false);
    }

    document.body.classList.add("select-none");
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.body.classList.remove("select-none");
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing]);

  // Mode Buat CV Manual aktif jika pengguna membuka Buat CV Manual / Mulai dari Nol / tab Data Profil
  const isManualMode = Boolean(cvData.isManualBlankDraft) || activeTab === "profile-data";

  // Pisahkan data Claim Guard: Mode Manual tidak menampilkan klaim mock hasil ekstraksi PDF lama
  const unverifiedClaims = useMemo(() => {
    if (isManualMode) return [];
    return cvClaims.filter((c) => c.status === "UNVERIFIED_CLAIM");
  }, [cvClaims, isManualMode]);

  const verifiedClaims = useMemo(() => {
    if (isManualMode) {
      return cvClaims.filter(
        (c) => c.status !== "UNVERIFIED_CLAIM" && c.id.startsWith("clm_proof_"),
      );
    }
    return cvClaims.filter((c) => c.status !== "UNVERIFIED_CLAIM");
  }, [cvClaims, isManualMode]);

  // Hitung status kelengkapan Bidang Kosong secara dinamis dari form CV
  const resolvedEmptyFields = useMemo(() => {
    const baseFields = isManualMode
      ? [
          {
            id: "field_gpa",
            label: "IPK (Indeks Prestasi Kumulatif)",
            description:
              "Opsional, namun membantu memperkuat profil lulusan baru. Bidang yang belum terisi tidak dianggap nol.",
            placeholder: "3,75",
            value: null as string | null,
            dismissed: emptyFields.find((f) => f.id === "field_gpa")?.dismissed ?? false,
          },
          {
            id: "field_summary",
            label: "Ringkasan Profesional",
            description:
              "Ringkasan singkat membantu HR memahami fokus keahlian dan pengalaman Anda sejak awal.",
            placeholder: "Contoh: Lulusan D4 TRPL dengan fokus pengembangan web dan layanan API.",
            value: null as string | null,
            dismissed: emptyFields.find((f) => f.id === "field_summary")?.dismissed ?? false,
          },
          {
            id: "field_portfolio",
            label: "Tautan LinkedIn / Portofolio",
            description:
              "Tautan publik mempermudah rekruter meninjau proyek dan rekam jejak profesional Anda.",
            placeholder: "Contoh: linkedin.com/in/nama-anda",
            value: null as string | null,
            dismissed: emptyFields.find((f) => f.id === "field_portfolio")?.dismissed ?? false,
          },
        ]
      : emptyFields;

    return baseFields.map((field) => {
      if (field.id === "field_gpa") {
        const filledVal =
          cvData.gpa !== null && cvData.gpa !== undefined
            ? `${formatDecimalId(cvData.gpa, 2)} / 4,00`
            : field.value;
        return { ...field, value: filledVal };
      }
      if (field.id === "field_summary") {
        return {
          ...field,
          value: cvData.summary.trim() ? cvData.summary.trim() : field.value,
        };
      }
      if (field.id === "field_portfolio") {
        return {
          ...field,
          value: cvData.linkedin.trim() ? cvData.linkedin.trim() : field.value,
        };
      }
      return field;
    });
  }, [isManualMode, emptyFields, cvData.gpa, cvData.summary, cvData.linkedin]);

  const pendingEmptyFields = useMemo(
    () => resolvedEmptyFields.filter((f) => !f.value && !f.dismissed),
    [resolvedEmptyFields],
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
      email: cvData.email,
      phone: cvData.phone,
      location: cvData.location,
      linkedin: cvData.linkedin,
      summary: cvData.summary,
      educationInstitution: cvData.educationInstitution ?? "",
      educationDegree: cvData.educationDegree ?? "",
      educationPeriod: cvData.educationPeriod,
    },
  });

  const proofForm = useForm<ProofLinkValues>({
    resolver: zodResolver(proofLinkSchema),
    defaultValues: { title: "", url: "" },
  });

  const watchedProfile = useWatch({ control: profileForm.control });

  // Sinkronkan form editor manual secara real-time ke pratinjau kertas CV sebelah kiri
  useEffect(() => {
    const inst = watchedProfile.educationInstitution ?? cvData.educationInstitution ?? "";
    const deg = watchedProfile.educationDegree ?? cvData.educationDegree ?? "";
    const combinedEdu = [deg.trim(), inst.trim()].filter(Boolean).join(" — ");

    const timer = window.setTimeout(() => {
      updateCvData({
        fullName: watchedProfile.fullName ?? cvData.fullName,
        headline: watchedProfile.headline ?? cvData.headline,
        email: watchedProfile.email ?? cvData.email,
        phone: watchedProfile.phone ?? cvData.phone,
        location: watchedProfile.location ?? cvData.location,
        linkedin: watchedProfile.linkedin ?? cvData.linkedin,
        summary: watchedProfile.summary ?? cvData.summary,
        educationInstitution: inst,
        educationDegree: deg,
        educationTitle: combinedEdu,
        educationPeriod: watchedProfile.educationPeriod ?? cvData.educationPeriod,
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    watchedProfile.fullName,
    watchedProfile.headline,
    watchedProfile.email,
    watchedProfile.phone,
    watchedProfile.location,
    watchedProfile.linkedin,
    watchedProfile.summary,
    watchedProfile.educationInstitution,
    watchedProfile.educationDegree,
    watchedProfile.educationPeriod,
    updateCvData,
    cvData.fullName,
    cvData.headline,
    cvData.email,
    cvData.phone,
    cvData.location,
    cvData.linkedin,
    cvData.summary,
    cvData.educationInstitution,
    cvData.educationDegree,
    cvData.educationPeriod,
  ]);

  async function handleVisibilityToggle(checked: boolean) {
    try {
      await updateProfileVisibility(checked);
      if (!IS_MOCK_MODE) {
        void queryClient.invalidateQueries({ queryKey: ["me", "profile"] });
      }
      toast.success(
        checked
          ? "Profil Anda kini dapat dicari HR"
          : "Profil Anda kini tidak dapat dicari HR",
      );
    } catch {
      toast.error("Gagal memperbarui visibilitas profil");
    }
  }

  async function handleExportPdf() {
    if (!isValidUuid(cvData.id)) {
      toast.warning("Simpan draf CV terlebih dahulu sebelum mengekspor PDF.");
      return;
    }
    setExportingPdf(true);
    try {
      const res = await exportCvPdfApi(cvData.id);
      window.open(res.url, "_blank", "noopener,noreferrer");
      toast.success("PDF CV berhasil dibuat");
    } catch (err) {
      toast.error("Gagal mengekspor PDF CV", {
        description: err instanceof Error ? err.message : "Silakan coba kembali beberapa saat lagi.",
      });
    } finally {
      setExportingPdf(false);
    }
  }

  const headerConfig = useMemo(
    () => ({
      title: "CV & Claim Guard",
      customCanvas: true,
      leftSlot: (
        <>
          {cvData.parseStatus === "pending" || cvData.parseStatus === "processing" ? (
            <Badge
              variant="info"
              className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs leading-none font-medium"
            >
              <Clock /> Memproses Ekstraksi…
            </Badge>
          ) : cvData.parseStatus === "failed" ? (
            <Badge
              variant="destructive"
              className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs leading-none font-medium"
            >
              <XCircle /> Ekstraksi Gagal
            </Badge>
          ) : isManualMode ? (
            <Badge
              variant="info"
              className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs leading-none font-medium"
            >
              <FilePenLine /> Buat CV Manual
            </Badge>
          ) : (
            <Badge
              variant="success"
              className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs leading-none font-medium"
            >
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

          {!IS_MOCK_MODE && isValidUuid(cvData.id) ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="hidden h-8 text-xs sm:inline-flex"
              disabled={exportingPdf}
              onClick={() => void handleExportPdf()}
            >
              <Download data-icon="inline-start" strokeWidth={1.5} />
              {exportingPdf ? "Mengekspor…" : "Ekspor PDF"}
            </Button>
          ) : null}

          <Button
            type="button"
            variant={isManualMode ? "default" : "secondary"}
            size="sm"
            className="hidden h-8 text-xs sm:inline-flex"
            onClick={() => {
              if (!IS_MOCK_MODE) {
                setManualStartedInLive(true);
              }
              if (!cvData.isManualBlankDraft) {
                updateCvData({ isManualBlankDraft: true });
                setActiveTab("profile-data");
              } else {
                setActiveTab((prev) =>
                  prev === "profile-data" ? "needs-evidence" : "profile-data",
                );
              }
            }}
          >
            Buat CV Manual
          </Button>
        </div>
      ),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      cvData.id,
      cvData.parseStatus,
      cvData.isManualBlankDraft,
      isDiscoverable,
      isManualMode,
      exportingPdf,
      updateCvData,
    ],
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
      toast.warning("Keahlian tersebut sudah ada di daftar");
      return;
    }
    updateCvData({ skills: [...cvData.skills, trimmed] });
    setNewSkill("");
  }

  function handleRemoveSkill(skill: string) {
    updateCvData({ skills: cvData.skills.filter((s) => s !== skill) });
  }

  function handleGpaLiveChange(val: number | null) {
    setGpaDraft(val);
    if (val === null) {
      setGpaError(null);
      updateCvData({ gpa: null });
      return;
    }
    if (val < 0 || val > 4) {
      setGpaError("IPK harus berada pada rentang 0,00 sampai 4,00.");
      return;
    }
    setGpaError(null);
    updateCvData({ gpa: val });
  }

  function handleStartManualFromScratch(mode: "blank" | "from_profile") {
    if (IS_MOCK_MODE) {
      startManualCvDraft(mode);
      const updated = useMockStore.getState().cvData;
      profileForm.reset({
        fullName: updated.fullName,
        headline: updated.headline,
        email: updated.email,
        phone: updated.phone,
        location: updated.location,
        linkedin: updated.linkedin,
        summary: updated.summary,
        educationInstitution: updated.educationInstitution ?? "",
        educationDegree: updated.educationDegree ?? "",
        educationPeriod: updated.educationPeriod,
      });
      setGpaDraft(updated.gpa ?? null);
    } else {
      setManualStartedInLive(true);
      const nextLive: MockCvData =
        mode === "blank"
          ? { ...EMPTY_LIVE_CV_DATA }
          : {
              ...EMPTY_LIVE_CV_DATA,
              fullName: liveProfile?.name ?? "",
              headline: liveProfile?.headline ?? "",
              email: authUser?.email ?? "",
              location: liveProfile?.location ?? "",
            };
      setLiveCvData(nextLive);
      profileForm.reset({
        fullName: nextLive.fullName,
        headline: nextLive.headline,
        email: nextLive.email,
        phone: nextLive.phone,
        location: nextLive.location,
        linkedin: nextLive.linkedin,
        summary: nextLive.summary,
        educationInstitution: nextLive.educationInstitution,
        educationDegree: nextLive.educationDegree,
        educationPeriod: nextLive.educationPeriod,
      });
      setGpaDraft(null);
    }
    setGpaError(null);
    setActiveTab("profile-data");
    toast.success(
      mode === "blank"
        ? "Draf CV manual baru siap diisi dari nol"
        : "Draf CV manual diisi dari data profil",
      {
        description: "Setiap perubahan langsung tampil di pratinjau kertas A4 tanpa wajib unggah PDF.",
      },
    );
  }

  function handleAddExperience() {
    const nextItem: MockCvExperienceItem = {
      id: `exp_${Date.now()}`,
      role: "",
      organization: "",
      period: "",
      description: "",
    };
    updateCvData({
      experiences: [...(cvData.experiences ?? []), nextItem],
    });
  }

  function handleUpdateExperience(
    id: string,
    field: keyof Omit<MockCvExperienceItem, "id" | "hasCheckoutClaim">,
    value: string,
  ) {
    updateCvData({
      experiences: (cvData.experiences ?? []).map((item) =>
        item.id === id ? { ...item, [field]: value } : item,
      ),
    });
  }

  function handleRemoveExperience(id: string) {
    updateCvData({
      experiences: (cvData.experiences ?? []).filter((item) => item.id !== id),
    });
  }

  function handleAddCertification() {
    const nextItem: MockCvCertificationItem = {
      id: `cert_${Date.now()}`,
      name: "",
      issuer: "",
      yearOrId: "",
    };
    updateCvData({
      certifications: [...(cvData.certifications ?? []), nextItem],
    });
  }

  function handleUpdateCertification(
    id: string,
    field: keyof Omit<MockCvCertificationItem, "id" | "isVerifiedMock">,
    value: string,
  ) {
    updateCvData({
      certifications: (cvData.certifications ?? []).map((item) =>
        item.id === id ? { ...item, [field]: value } : item,
      ),
    });
  }

  function handleRemoveCertification(id: string) {
    updateCvData({
      certifications: (cvData.certifications ?? []).filter((item) => item.id !== id),
    });
  }

  async function handleAddProofLink(values: ProofLinkValues) {
    try {
      const targetClaimId = IS_MOCK_MODE ? cvData.id : (unverifiedClaims[0]?.id ?? "");
      await submitProofLink(targetClaimId, values.url, values.title);
      if (!IS_MOCK_MODE && isValidUuid(cvData.id)) {
        void queryClient.invalidateQueries({ queryKey: ["cv", "claims", cvData.id] });
      }
      proofForm.reset();
      setShowAddProof(false);
      toast.success("Tautan bukti ditambahkan", {
        description: `${values.title} masuk daftar Terverifikasi sebagai Tautan Bukti.`,
      });
    } catch (err) {
      toast.error("Gagal menambahkan tautan bukti", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  async function handleSaveDraft() {
    try {
      if (!IS_MOCK_MODE) {
        if (isValidUuid(cvData.id)) {
          await updateCvReviewApi(cvData.id, {
            education: cvData.educationInstitution
              ? [
                  {
                    institution: cvData.educationInstitution,
                    degree: cvData.educationDegree || null,
                    major: null,
                    start_date: cvData.educationPeriod || null,
                    end_date: null,
                  },
                ]
              : [],
            experience: (cvData.experiences ?? []).map((exp) => ({
              company: exp.organization,
              title: exp.role,
              start_date: exp.period || null,
              end_date: null,
              description: exp.description || null,
            })),
            skills: cvData.skills,
          });
          void queryClient.invalidateQueries({ queryKey: ["cv", "review", cvData.id] });
        } else {
          const created = await saveManualCvBuilderApi({
            full_name: cvData.fullName || liveProfile?.name || authUser?.name || "Pelamar",
            headline: cvData.headline || undefined,
            summary: cvData.summary || undefined,
            location: cvData.location || undefined,
            skills: cvData.skills,
            education: cvData.educationInstitution
              ? [
                  {
                    institution: cvData.educationInstitution,
                    degree: cvData.educationDegree || null,
                    major: null,
                    start_date: cvData.educationPeriod || null,
                    end_date: null,
                  },
                ]
              : [],
            experience: (cvData.experiences ?? []).map((exp) => ({
              company: exp.organization,
              title: exp.role,
              start_date: exp.period || null,
              end_date: null,
              description: exp.description || null,
            })),
          });
          if (created?.cv_id && isValidUuid(created.cv_id)) {
            setLiveCvData((prev) => ({ ...prev, id: created.cv_id! }));
          }
          void queryClient.invalidateQueries({ queryKey: ["me", "cvs"] });
          void queryClient.invalidateQueries({ queryKey: ["me", "cvs", "raw"] });
        }
      }
      toast.success("Draf CV disimpan", {
        description: "Data belum disinkronkan ke profil utama hingga Anda menyetujuinya.",
      });
    } catch (err) {
      toast.error("Gagal menyimpan draf CV", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  const canApproveAndSync = IS_MOCK_MODE || isValidUuid(cvData.id);

  async function handleApproveAndSync() {
    if (!canApproveAndSync) {
      toast.warning("Simpan draf CV atau unggah berkas CV terlebih dahulu");
      return;
    }
    setSyncing(true);
    try {
      await approveAndSyncCv(cvData.id);
      if (!IS_MOCK_MODE) {
        setLiveCvData((prev) => ({ ...prev, cvSyncedAt: new Date().toISOString() }));
        void queryClient.invalidateQueries({ queryKey: ["me", "profile"] });
        void queryClient.invalidateQueries({ queryKey: ["me", "profile", "completeness"] });
      }
      toast.success("CV disetujui & disinkronkan ke profil", {
        description: "Perubahan tercatat otomatis di riwayat audit dan siap untuk pencocokan.",
      });
    } catch (err) {
      toast.error("Gagal menyinkronkan CV ke profil", {
        description: err instanceof Error ? err.message : undefined,
      });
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

  const showLiveEmptyState =
    !IS_MOCK_MODE && !loadingLiveCvs && liveCvList.length === 0 && !manualStartedInLive;

  if (showLiveEmptyState) {
    return (
      <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
        <div className="flex min-h-[calc(100vh-120px)] w-full flex-col items-center justify-center rounded-2xl bg-[#F4F6F9] p-8 text-center">
          <div className="flex max-w-md flex-col items-center gap-4 rounded-2xl border border-slate-200/80 bg-white p-8 shadow-xs">
            <div className="flex size-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600">
              <FileText className="size-6" strokeWidth={1.5} aria-hidden />
            </div>
            <div className="flex flex-col gap-1.5">
              <h2 className="text-base font-semibold text-slate-900">
                Belum ada dokumen CV tersimpan
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                Unggah berkas CV (PDF/DOCX) untuk ekstraksi otomatis dengan Claim Guard, atau susun
                CV secara manual langsung dari nol tanpa mengunggah berkas.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <Button
                type="button"
                variant="default"
                size="sm"
                className="h-9 px-4 text-xs"
                onClick={() => setUploadOpen(true)}
              >
                <Upload data-icon="inline-start" strokeWidth={1.5} />
                Unggah CV (PDF/DOCX)
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-9 px-4 text-xs"
                onClick={() => handleStartManualFromScratch("from_profile")}
              >
                <FilePenLine data-icon="inline-start" strokeWidth={1.5} />
                Buat CV Manual
              </Button>
            </div>
          </div>
        </div>

        <CvUploadModal
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          onFallbackManual={() => handleStartManualFromScratch("from_profile")}
        />
      </div>
    );
  }

  return (
    <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
      {/* Wadah Docked Document Studio Terpadu (Kiri: Stage Kertas #F4F6F9 | Divider Drag-Resize | Kanan: Docked Inspector Putih) */}
      <div
        ref={studioRef}
        className="flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs lg:h-[calc(100vh-96px)] lg:flex-row"
      >
        {/* Sisi Kiri — Stage Dokumen #F4F6F9 Khusus Kertas A4 */}
        <CvDocumentPreview
          cvData={cvData}
          checkoutClaim={checkoutClaim}
          checkoutEvidence={checkoutEvidence}
          dockerFieldValue={
            fieldDrafts["field_docker"]?.trim() ||
            emptyFields.find((f) => f.id === "field_docker")?.value
          }
          highlightedClaimId={highlightedClaimId}
          onClickUnverifiedClaim={focusUnverifiedClaim}
          onClickVerifiedClaim={() => setActiveTab("verified")}
        />

        {/* Handle Drag-Resize Garis Pemisah Panel Kanan (Desktop lg+) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Ubah lebar panel inspektor"
          onMouseDown={() => setIsResizing(true)}
          className="group relative z-10 -ml-1 hidden w-2 shrink-0 cursor-col-resize items-center justify-center lg:flex"
        >
          <div
            className={cn(
              "h-full transition-colors",
              isResizing
                ? "w-0.5 bg-blue-500/80"
                : "w-px bg-slate-200/80 group-hover:w-0.5 group-hover:bg-blue-500/70",
            )}
          />
        </div>

        {/* Sisi Kanan — Docked Full-Height White Inspector */}
        <aside
          aria-label="Inspektor Claim Guard dan ekstraksi CV"
          style={{ "--inspector-width": `${inspectorWidth}px` } as CSSProperties}
          className="flex w-full shrink-0 flex-col overflow-hidden border-t border-slate-200/80 bg-white lg:w-[var(--inspector-width)] lg:border-t-0"
        >
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as InspectorTab)}
            className="flex min-h-0 w-full flex-1 flex-col"
          >
            {/* Header Tab Bar Menempel — Underline Tabs 1 baris tanpa horizontal scrollbar */}
            <div className="shrink-0 border-b border-slate-200/80 bg-white px-3">
              <TabsList className="flex h-auto w-full items-center gap-0.5 rounded-none border-0 bg-transparent p-0">
                <TabsTrigger
                  value="needs-evidence"
                  className="relative inline-flex shrink-0 items-center gap-1.5 rounded-none border-0 bg-transparent px-2 py-3 text-xs font-medium whitespace-nowrap text-slate-500 shadow-none transition-colors hover:text-slate-800 data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-slate-900 data-[state=active]:shadow-none data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[2px] data-[state=active]:after:rounded-t-full data-[state=active]:after:bg-slate-900"
                >
                  <span>Perlu Bukti</span>
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] leading-none font-semibold text-amber-800 tabular-nums">
                    {unverifiedClaims.length}
                  </span>
                </TabsTrigger>

                <TabsTrigger
                  value="empty-fields"
                  className="relative inline-flex shrink-0 items-center gap-1.5 rounded-none border-0 bg-transparent px-2 py-3 text-xs font-medium whitespace-nowrap text-slate-500 shadow-none transition-colors hover:text-slate-800 data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-slate-900 data-[state=active]:shadow-none data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[2px] data-[state=active]:after:rounded-t-full data-[state=active]:after:bg-slate-900"
                >
                  <span>Bidang Kosong</span>
                  <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 font-sans text-[10px] leading-none font-semibold text-slate-700 tabular-nums">
                    {pendingEmptyFields.length}
                  </span>
                </TabsTrigger>

                <TabsTrigger
                  value="verified"
                  className="relative inline-flex shrink-0 items-center gap-1.5 rounded-none border-0 bg-transparent px-2 py-3 text-xs font-medium whitespace-nowrap text-slate-500 shadow-none transition-colors hover:text-slate-800 data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-slate-900 data-[state=active]:shadow-none data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[2px] data-[state=active]:after:rounded-t-full data-[state=active]:after:bg-slate-900"
                >
                  <span>Terverifikasi</span>
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-sans text-[10px] leading-none font-semibold text-emerald-800 tabular-nums">
                    {verifiedClaims.length}
                  </span>
                </TabsTrigger>

                <TabsTrigger
                  value="profile-data"
                  className="relative inline-flex shrink-0 items-center gap-1.5 rounded-none border-0 bg-transparent px-2 py-3 text-xs font-medium whitespace-nowrap text-slate-500 shadow-none transition-colors hover:text-slate-800 data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-slate-900 data-[state=active]:shadow-none data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[2px] data-[state=active]:after:rounded-t-full data-[state=active]:after:bg-slate-900"
                >
                  Data Profil
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Body Inspektor Scrollable */}
            <div className="min-h-0 flex-1 overflow-y-auto p-5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">

                {/* TAB 1: PERLU BUKTI */}
                <TabsContent value="needs-evidence" className="mt-0 flex flex-col gap-5">
                  {unverifiedClaims.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 p-5 text-center">
                      <BadgeCheck
                        className="size-6 text-emerald-600"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                      <p className="text-sm font-semibold text-slate-900">
                        {isManualMode
                          ? "Belum ada klaim yang memerlukan bukti"
                          : "Semua klaim utama telah didukung bukti"}
                      </p>
                      <p className="text-xs leading-relaxed text-slate-600">
                        {isManualMode
                          ? "Jika Anda mencantumkan metrik atau angka pencapaian di CV, Claim Guard akan membantu menyiapkan tautan buktinya."
                          : "Tidak ada klaim tertahan saat ini. Anda siap menyetujui dan menyinkronkan CV."}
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
                              "flex flex-col gap-3 rounded-r-xl border-l-2 p-4 transition-colors",
                              isWaitingRef
                                ? "border-l-primary bg-blue-50/40"
                                : "border-l-amber-500 bg-amber-50/40",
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
                              {isWaitingRef
                                ? "Buat Ulang Draf Permintaan Bukti"
                                : "Buat Draf Permintaan Bukti"}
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
                                  Buka Pratinjau Tautan Bukti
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

              {/* Seksi Sudah Terverifikasi — hanya tampil bila ada bukti terverifikasi */}
              {verifiedClaims.length > 0 ? (
                <div className="flex flex-col gap-1 border-t border-slate-100 pt-4">
                  <h3 className="pb-1 font-sans text-xs font-semibold text-slate-700 tabular-nums">
                    Sudah Terverifikasi ({verifiedClaims.length})
                  </h3>
                  <div className="divide-y divide-slate-100">
                    {verifiedClaims.map((claim) => {
                      const isCred = claim.status === "VERIFIED_CREDENTIAL";
                      return (
                        <button
                          key={claim.id}
                          type="button"
                          onClick={() => setActiveTab("verified")}
                          className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50/80"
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
                            <span className="text-sm leading-snug font-medium text-slate-900">
                              {claim.text}
                            </span>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <Badge variant={isCred ? "success" : "info"}>
                              {isCred ? <BadgeCheck strokeWidth={1.5} /> : <Link2 strokeWidth={1.5} />}
                              {isCred ? "Kredensial Terverifikasi" : "Tautan Bukti"}
                            </Badge>
                            <ChevronRight
                              className="size-4 text-slate-400"
                              strokeWidth={1.5}
                              aria-hidden
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Banner Bidang Kosong — 1 Baris Sejajar */}
              {pendingEmptyFields.length > 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50/80 px-3.5 py-2.5 text-xs">
                  <span className="min-w-0 truncate font-sans text-slate-600 tabular-nums">
                    {pendingEmptyFields.length} bidang kosong (
                    {pendingEmptyFields.map((f) => f.label.split(" / ")[0]).join(" & ")}) menunggu
                    dilengkapi
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("empty-fields")}
                    className="inline-flex shrink-0 items-center gap-1 font-semibold whitespace-nowrap text-primary hover:underline"
                  >
                    Buka tab <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
                  </button>
                </div>
              ) : null}
            </TabsContent>

            {/* TAB 2: BIDANG KOSONG */}
            <TabsContent value="empty-fields" className="mt-0 flex flex-col gap-4">
              <p className="rounded-xl bg-slate-50/80 px-4 py-3 text-xs leading-relaxed text-slate-600">
                Bidang yang belum terisi tidak dianggap nol oleh sistem pencocokan hingga Anda
                melengkapinya.
              </p>

              {pendingEmptyFields.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/50 p-5 text-center">
                  <BadgeCheck className="size-6 text-emerald-600" strokeWidth={1.5} aria-hidden />
                  <p className="text-sm font-semibold text-slate-900">
                    Semua bidang utama sudah lengkap
                  </p>
                  <p className="text-xs text-slate-600">
                    Seluruh bidang penting pada CV Anda telah terisi dan siap disinkronkan.
                  </p>
                </div>
              ) : null}

              <div className="divide-y divide-slate-100">
              {resolvedEmptyFields.map((field) => {
                const isGpaField = field.id === "field_gpa";
                const draftVal = fieldDrafts[field.id] ?? field.value ?? "";
                const isCompleted = Boolean(field.value);
                return (
                  <div
                    key={field.id}
                    className="flex flex-col gap-2.5 py-4 first:pt-1 last:pb-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Label
                        htmlFor={`empty-${field.id}`}
                        className="text-xs font-medium text-slate-700"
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

                    <p className="text-xs text-slate-600">{field.description}</p>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      {isGpaField ? (
                        <DecimalInput
                          id={`empty-${field.id}`}
                          value={gpaDraft}
                          onChange={handleGpaLiveChange}
                          min={0}
                          max={4}
                          maxDecimals={2}
                          placeholder="3,75"
                          suffix="/ 4,00"
                          aria-invalid={Boolean(gpaError)}
                          className="flex-1 border-slate-200 bg-white"
                        />
                      ) : (
                        <Input
                          id={`empty-${field.id}`}
                          value={draftVal}
                          onChange={(e) =>
                            setFieldDrafts((prev) => ({ ...prev, [field.id]: e.target.value }))
                          }
                          placeholder={field.placeholder}
                          className="h-9 border-slate-200 bg-white text-sm"
                        />
                      )}
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="default"
                          className="h-9"
                          onClick={() => {
                            if (isGpaField) {
                              if (gpaDraft === null) {
                                toast.warning("Isi nilai IPK terlebih dahulu");
                                return;
                              }
                              if (gpaDraft < 0 || gpaDraft > 4) {
                                setGpaError("IPK harus berada pada rentang 0,00 sampai 4,00.");
                                return;
                              }
                              setGpaError(null);
                              updateCvData({ gpa: gpaDraft });
                              fillEmptyField(field.id, `${formatDecimalId(gpaDraft, 2)} / 4,00`);
                              toast.success("IPK disimpan dan langsung tampil di pratinjau CV");
                              return;
                            }
                            const cleaned = draftVal.trim();
                            if (!cleaned) {
                              toast.warning("Isi nilai bidang terlebih dahulu");
                              return;
                            }
                            if (field.id === "field_summary") {
                              profileForm.setValue("summary", cleaned);
                              updateCvData({ summary: cleaned });
                            } else if (field.id === "field_portfolio") {
                              profileForm.setValue("linkedin", cleaned);
                              updateCvData({ linkedin: cleaned });
                            }
                            fillEmptyField(field.id, cleaned);
                            toast.success(`${field.label} disimpan dan tampil di pratinjau CV`);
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
                    {isGpaField && gpaError ? (
                      <p className="text-xs text-destructive-text">{gpaError}</p>
                    ) : null}
                  </div>
                );
              })}
              </div>
            </TabsContent>

            {/* TAB 3: TERVERIFIKASI */}
            <TabsContent value="verified" className="mt-0 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 pb-1">
                <p className="text-xs text-slate-600">
                  Klaim dengan kredensial terverifikasi atau tautan bukti publik.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 shrink-0 text-xs"
                  onClick={() => setShowAddProof((v) => !v)}
                >
                  <Plus data-icon="inline-start" strokeWidth={1.5} />
                  Tambah Tautan Bukti
                </Button>
              </div>

              {showAddProof ? (
                <form
                  onSubmit={proofForm.handleSubmit(handleAddProofLink)}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-4"
                >
                  <div>
                    <Label
                      htmlFor="proof-title"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Judul Proyek / Bukti
                    </Label>
                    <Input
                      id="proof-title"
                      placeholder="Contoh: Layanan Pembayaran API"
                      className="h-9 border-slate-200 bg-white text-sm"
                      aria-invalid={Boolean(proofForm.formState.errors.title)}
                      {...proofForm.register("title")}
                    />
                    {proofForm.formState.errors.title ? (
                      <p className="mt-1 text-xs text-destructive-text">
                        {proofForm.formState.errors.title.message}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <Label
                      htmlFor="proof-url"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      URL Bukti
                    </Label>
                    <Input
                      id="proof-url"
                      placeholder="https://github.com/deco-akbar/..."
                      className="h-9 border-slate-200 bg-white text-sm"
                      aria-invalid={Boolean(proofForm.formState.errors.url)}
                      {...proofForm.register("url")}
                    />
                    {proofForm.formState.errors.url ? (
                      <p className="mt-1 text-xs text-destructive-text">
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
                    <Button type="submit" size="sm" variant="default">
                      Simpan Tautan
                    </Button>
                  </div>
                </form>
              ) : null}

              {verifiedClaims.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 p-5 text-center">
                  <Link2 className="size-6 text-slate-400" strokeWidth={1.5} aria-hidden />
                  <p className="text-sm font-semibold text-slate-900">
                    Belum ada bukti terverifikasi
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Tambahkan tautan portofolio, repositori, atau sertifikat publik melalui tombol{" "}
                    <strong>Tambah Tautan Bukti</strong> di atas untuk memperkuat CV Anda.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {verifiedClaims.map((claim) => {
                    const isCred = claim.status === "VERIFIED_CREDENTIAL";
                    return (
                      <div
                        key={claim.id}
                        className="flex flex-col gap-2 py-3.5 first:pt-1 last:pb-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Badge variant={isCred ? "success" : "info"}>
                            {isCred ? <BadgeCheck strokeWidth={1.5} /> : <Link2 strokeWidth={1.5} />}
                            {isCred ? "Kredensial Terverifikasi" : "Tautan Bukti"}
                          </Badge>
                          <span className="text-xs text-slate-500">{claim.contextLabel}</span>
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900">{claim.text}</h3>
                        <p className="text-xs text-slate-600">{claim.source}</p>
                        {claim.credentialId ? (
                          <p className="font-sans text-xs text-slate-500 tabular-nums">
                            ID Kredensial: {claim.credentialId}
                          </p>
                        ) : null}
                        {claim.evidenceUrl ? (
                          <a
                            href={claim.evidenceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex w-fit items-center gap-1.5 font-sans text-xs font-medium text-primary hover:underline"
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
              )}
            </TabsContent>

            {/* TAB 4: DATA PROFIL (BUAT CV MANUAL — BISA DARI NOL TANPA UNGGAH PDF) */}
            <TabsContent value="profile-data" className="mt-0 flex flex-col gap-4">
              <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3.5">
                <p className="text-xs leading-relaxed text-slate-600">
                  Sunting CV secara manual atau mulai draf baru dari nol tanpa wajib mengunggah
                  berkas PDF. Setiap perubahan langsung tampil di kertas A4 sebelah kiri.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 bg-white text-xs"
                    onClick={() => handleStartManualFromScratch("blank")}
                  >
                    <FilePlus2 data-icon="inline-start" strokeWidth={1.5} />
                    Mulai dari Nol
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 bg-white text-xs"
                    onClick={() => handleStartManualFromScratch("from_profile")}
                  >
                    <UserCheck data-icon="inline-start" strokeWidth={1.5} />
                    Isi dari Profil
                  </Button>
                </div>
              </div>

              <form className="flex flex-col gap-3.5" onSubmit={(e) => e.preventDefault()}>
                {/* Seksi 1: Identitas & Kontak */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                  <span className="text-xs font-semibold text-slate-900">
                    Identitas &amp; Kontak
                  </span>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label
                        htmlFor="cv-fullname"
                        className="mb-1.5 block text-xs font-medium text-slate-700"
                      >
                        Nama Lengkap
                      </Label>
                      <Input
                        id="cv-fullname"
                        placeholder="Contoh: Deco Akbar"
                        className="h-9 border-slate-200 bg-white text-sm"
                        {...profileForm.register("fullName")}
                      />
                    </div>
                    <div>
                      <Label
                        htmlFor="cv-location"
                        className="mb-1.5 block text-xs font-medium text-slate-700"
                      >
                        Lokasi
                      </Label>
                      <Input
                        id="cv-location"
                        placeholder="Contoh: Jakarta Selatan"
                        className="h-9 border-slate-200 bg-white text-sm"
                        {...profileForm.register("location")}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label
                        htmlFor="cv-email"
                        className="mb-1.5 block text-xs font-medium text-slate-700"
                      >
                        Email
                      </Label>
                      <Input
                        id="cv-email"
                        type="email"
                        placeholder="Contoh: nama@email.com"
                        className="h-9 border-slate-200 bg-white text-sm"
                        {...profileForm.register("email")}
                      />
                    </div>
                    <div>
                      <Label
                        htmlFor="cv-phone"
                        className="mb-1.5 block text-xs font-medium text-slate-700"
                      >
                        No. Telepon (Opsional)
                      </Label>
                      <Input
                        id="cv-phone"
                        type="tel"
                        placeholder="Contoh: +62 812-3456-7890"
                        className="h-9 border-slate-200 bg-white font-sans text-sm tabular-nums"
                        {...profileForm.register("phone")}
                      />
                    </div>
                  </div>

                  <div>
                    <Label
                      htmlFor="cv-linkedin"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Tautan LinkedIn / Portofolio (Opsional)
                    </Label>
                    <Input
                      id="cv-linkedin"
                      placeholder="Contoh: linkedin.com/in/nama-anda"
                      className="h-9 border-slate-200 bg-white text-sm"
                      {...profileForm.register("linkedin")}
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="cv-headline"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Judul Profil
                    </Label>
                    <Input
                      id="cv-headline"
                      placeholder="Contoh: Lulusan Baru Teknik Informatika • Backend Engineer"
                      className="h-9 border-slate-200 bg-white text-sm"
                      {...profileForm.register("headline")}
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="cv-summary"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Ringkasan Profesional
                    </Label>
                    <Textarea
                      id="cv-summary"
                      rows={3}
                      placeholder="Tulis ringkasan singkat pengalaman dan bidang keahlian utama Anda…"
                      className="resize-none border-slate-200 bg-white px-3 py-2 text-sm leading-relaxed"
                      {...profileForm.register("summary")}
                    />
                  </div>
                </div>

                {/* Pengalaman Terstruktur (experiences[] seragam siap payload API) */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">Pengalaman</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2.5 text-xs"
                      onClick={handleAddExperience}
                    >
                      <Plus data-icon="inline-start" strokeWidth={1.5} />
                      Tambah Pengalaman
                    </Button>
                  </div>

                  {(cvData.experiences ?? []).length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-3 text-center text-xs text-slate-500">
                      Belum ada pengalaman. Klik <strong>Tambah Pengalaman</strong> untuk mulai
                      mengisi.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {(cvData.experiences ?? []).map((exp, idx) => (
                        <div
                          key={exp.id}
                          className="flex flex-col gap-2.5 rounded-lg border border-slate-200/80 bg-white p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-sans text-[11px] font-semibold text-slate-700 tabular-nums">
                              Pengalaman #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveExperience(exp.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-destructive-text"
                            >
                              <Trash2 className="size-3" strokeWidth={1.5} aria-hidden />
                              Hapus
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <div>
                              <Label
                                htmlFor={`exp-role-${exp.id}`}
                                className="mb-1 block text-xs font-medium text-slate-700"
                              >
                                Posisi
                              </Label>
                              <Input
                                id={`exp-role-${exp.id}`}
                                value={exp.role}
                                onChange={(e) =>
                                  handleUpdateExperience(exp.id, "role", e.target.value)
                                }
                                placeholder="Backend Developer Intern"
                                className="h-9 border-slate-200 bg-white text-sm"
                              />
                            </div>
                            <div>
                              <Label
                                htmlFor={`exp-org-${exp.id}`}
                                className="mb-1 block text-xs font-medium text-slate-700"
                              >
                                Perusahaan / Organisasi
                              </Label>
                              <Input
                                id={`exp-org-${exp.id}`}
                                value={exp.organization}
                                onChange={(e) =>
                                  handleUpdateExperience(exp.id, "organization", e.target.value)
                                }
                                placeholder="TokoKita E-Commerce"
                                className="h-9 border-slate-200 bg-white text-sm"
                              />
                            </div>
                          </div>

                          <div>
                            <Label
                              htmlFor={`exp-period-${exp.id}`}
                              className="mb-1 block text-xs font-medium text-slate-700"
                            >
                              Periode
                            </Label>
                            <Input
                              id={`exp-period-${exp.id}`}
                              value={exp.period}
                              onChange={(e) =>
                                handleUpdateExperience(exp.id, "period", e.target.value)
                              }
                              placeholder="Jun 2025 – Des 2025"
                              className="h-9 border-slate-200 bg-white font-sans text-sm tabular-nums"
                            />
                          </div>

                          <div>
                            <Label
                              htmlFor={`exp-desc-${exp.id}`}
                              className="mb-1 block text-xs font-medium text-slate-700"
                            >
                              Deskripsi Tanggung Jawab
                            </Label>
                            <Textarea
                              id={`exp-desc-${exp.id}`}
                              rows={2}
                              value={exp.description}
                              onChange={(e) =>
                                handleUpdateExperience(exp.id, "description", e.target.value)
                              }
                              placeholder="Tulis tanggung jawab atau pencapaian utama (pisahkan baris baru untuk poin)…"
                              className="resize-none border-slate-200 bg-white px-3 py-2 text-sm leading-relaxed"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Pendidikan Terstruktur (Institusi, Gelar/Jurusan, Periode, IPK) */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                  <span className="text-xs font-semibold text-slate-900">Pendidikan</span>

                  <div>
                    <Label
                      htmlFor="cv-edu-inst"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Institusi
                    </Label>
                    <Input
                      id="cv-edu-inst"
                      placeholder="Politeknik Negeri Madiun"
                      className="h-9 border-slate-200 bg-white text-sm"
                      {...profileForm.register("educationInstitution")}
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="cv-edu-degree"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Gelar / Jurusan
                    </Label>
                    <Input
                      id="cv-edu-degree"
                      placeholder="D4 Teknologi Rekayasa Perangkat Lunak"
                      className="h-9 border-slate-200 bg-white text-sm"
                      {...profileForm.register("educationDegree")}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label
                        htmlFor="cv-edu-period"
                        className="mb-1.5 block text-xs font-medium text-slate-700"
                      >
                        Periode
                      </Label>
                      <Input
                        id="cv-edu-period"
                        placeholder="2022 – 2026"
                        className="h-9 border-slate-200 bg-white font-sans text-sm tabular-nums"
                        {...profileForm.register("educationPeriod")}
                      />
                    </div>
                    <div>
                      <Label
                        htmlFor="cv-gpa"
                        className="mb-1.5 block text-xs font-medium text-slate-700"
                      >
                        IPK (Opsional · 0,00 – 4,00)
                      </Label>
                      <DecimalInput
                        id="cv-gpa"
                        value={gpaDraft}
                        onChange={(val) => {
                          handleGpaLiveChange(val);
                          if (val !== null && val >= 0 && val <= 4) {
                            fillEmptyField("field_gpa", `${formatDecimalId(val, 2)} / 4,00`);
                          }
                        }}
                        min={0}
                        max={4}
                        maxDecimals={2}
                        placeholder="3,75"
                        suffix="/ 4,00"
                        aria-invalid={Boolean(gpaError)}
                        className="border-slate-200 bg-white"
                      />
                    </div>
                  </div>
                  {gpaError ? (
                    <p className="text-xs text-destructive-text">{gpaError}</p>
                  ) : null}
                </div>

                {/* Seksi 4: Sertifikasi (Opsional) */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Sertifikasi (Opsional)
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 bg-white px-2.5 text-xs"
                      onClick={handleAddCertification}
                    >
                      <Plus data-icon="inline-start" strokeWidth={1.5} />
                      Tambah Sertifikasi
                    </Button>
                  </div>

                  {(cvData.certifications ?? []).length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-3 text-center text-xs text-slate-500">
                      Belum ada sertifikasi. Bagian ini opsional dan hanya tampil di CV bila diisi.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {(cvData.certifications ?? []).map((cert, idx) => (
                        <div
                          key={cert.id}
                          className="flex flex-col gap-2.5 rounded-lg border border-slate-200/80 bg-white p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-sans text-[11px] font-semibold text-slate-700 tabular-nums">
                              Sertifikasi #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveCertification(cert.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-destructive-text"
                            >
                              <Trash2 className="size-3" strokeWidth={1.5} aria-hidden />
                              Hapus
                            </button>
                          </div>

                          <div>
                            <Label
                              htmlFor={`cert-name-${cert.id}`}
                              className="mb-1 block text-xs font-medium text-slate-700"
                            >
                              Nama Sertifikasi
                            </Label>
                            <Input
                              id={`cert-name-${cert.id}`}
                              value={cert.name}
                              onChange={(e) =>
                                handleUpdateCertification(cert.id, "name", e.target.value)
                              }
                              placeholder="Contoh: Google Cloud Associate"
                              className="h-9 border-slate-200 bg-white text-sm"
                            />
                          </div>

                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <div>
                              <Label
                                htmlFor={`cert-issuer-${cert.id}`}
                                className="mb-1 block text-xs font-medium text-slate-700"
                              >
                                Penerbit
                              </Label>
                              <Input
                                id={`cert-issuer-${cert.id}`}
                                value={cert.issuer}
                                onChange={(e) =>
                                  handleUpdateCertification(cert.id, "issuer", e.target.value)
                                }
                                placeholder="Contoh: Bangkit Academy"
                                className="h-9 border-slate-200 bg-white text-sm"
                              />
                            </div>
                            <div>
                              <Label
                                htmlFor={`cert-year-${cert.id}`}
                                className="mb-1 block text-xs font-medium text-slate-700"
                              >
                                Tahun / ID Kredensial
                              </Label>
                              <Input
                                id={`cert-year-${cert.id}`}
                                value={cert.yearOrId}
                                onChange={(e) =>
                                  handleUpdateCertification(cert.id, "yearOrId", e.target.value)
                                }
                                placeholder="Contoh: 2026 · GCP-8841"
                                className="h-9 border-slate-200 bg-white font-sans text-sm tabular-nums"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Seksi 5: Keahlian */}
                <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                  <Label
                    htmlFor="cv-new-skill"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    Keahlian
                  </Label>
                  <div className="flex flex-wrap gap-1.5">
                    {cvData.skills.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
                      >
                        {skill}
                        <button
                          type="button"
                          aria-label={`Hapus keahlian ${skill}`}
                          onClick={() => handleRemoveSkill(skill)}
                          className="rounded-xs text-slate-400 hover:text-destructive-text"
                        >
                          <X className="size-3" strokeWidth={1.75} aria-hidden />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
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
                      placeholder="Tambah keahlian baru (mis. Docker)…"
                      className="h-9 flex-1 border-slate-200 bg-white text-sm"
                    />
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      className="h-9 shrink-0 px-3 text-xs font-medium"
                      onClick={handleAddSkill}
                    >
                      <Plus data-icon="inline-start" strokeWidth={1.5} />
                      Tambah
                    </Button>
                  </div>
                </div>
              </form>
            </TabsContent>
            </div>
          </Tabs>

          {/* Footer Aksi Docked di Dasar Panel Inspektor Kanan */}
          <div className="flex shrink-0 flex-col gap-3 border-t border-slate-200/80 bg-slate-50/70 px-5 py-3.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3.5 shrink-0 text-slate-500" strokeWidth={1.5} aria-hidden />
                AI tidak menyinkronkan data ke profil tanpa persetujuanmu.
              </span>
              {cvData.cvSyncedAt ? (
                <Badge variant="success" size="sm" className="shrink-0">
                  <BadgeCheck strokeWidth={1.5} /> Tersinkron
                </Badge>
              ) : null}
            </div>

            <div className="flex w-full items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-9 shrink-0 px-4"
                onClick={handleSaveDraft}
              >
                Simpan Draf
              </Button>
              <Button
                type="button"
                variant="ai"
                size="sm"
                className="h-9 flex-1"
                disabled={syncing || !canApproveAndSync}
                title={
                  !canApproveAndSync
                    ? "Simpan draf CV terlebih dahulu sebelum menyinkronkan ke profil"
                    : undefined
                }
                onClick={() => void handleApproveAndSync()}
              >
                {syncing ? "Menyinkronkan…" : "Setujui & Sinkronkan ke Profil"}
              </Button>
            </div>
          </div>
        </aside>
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
