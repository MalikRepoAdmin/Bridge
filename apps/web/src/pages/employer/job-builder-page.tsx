import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  BadgeCheck,
  CheckCircle2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { z } from "zod";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Switch,
  Textarea,
  cn,
} from "@bridge/ui";
import { HrCompanyIdentityChip } from "@/components/employer/hr-company-identity-chip";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import { CurrencyInput } from "@/components/ui/formatted-inputs";
import { publishJobApi, saveJobDraftApi } from "@/lib/api/employer-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { formatCurrencyDigits, parseCurrencyInput } from "@/lib/number-format";
import {
  DEFAULT_JOB_CRITERIA,
  useMockStore,
  type JobType,
  type MockJobBuilderCriterion,
  type MockJobBuilderSkill,
} from "@/mocks/mockStore";

const jobFormSchema = z
  .object({
    title: z.string().trim().min(3, "Jabatan minimal 3 karakter."),
    jobType: z.enum(["full_time", "internship", "contract", "part_time", "freelance"]),
    location: z.string().trim(),
    isRemote: z.boolean(),
    salaryMin: z.number().nullable(),
    salaryMax: z.number().nullable(),
    responsibilities: z.string().trim().min(10, "Tanggung jawab minimal 10 karakter."),
    qualifications: z.string().trim().min(10, "Kualifikasi minimal 10 karakter."),
  })
  .refine(
    (data) => {
      if (data.isRemote) return true;
      return data.location.length >= 2;
    },
    {
      path: ["location"],
      message: "Lokasi wajib diisi bila Mode Remote tidak aktif.",
    },
  )
  .refine(
    (data) => {
      if (data.salaryMin !== null && data.salaryMax !== null) {
        return data.salaryMin <= data.salaryMax;
      }
      return true;
    },
    {
      path: ["salaryMax"],
      message: "Gaji minimum tidak boleh melebihi gaji maksimum.",
    },
  );

type JobFormValues = z.infer<typeof jobFormSchema>;

const skillDialogSchema = z.object({
  name: z.string().trim().min(2, "Nama keterampilan minimal 2 karakter."),
  required: z.boolean(),
  level: z.number().int().min(1).max(5),
});

type SkillDialogValues = z.infer<typeof skillDialogSchema>;

const BAR_COLORS = [
  "#059669",
  "#1D4ED8",
  "#0284C7",
  "#6366F1",
  "#D97706",
  "#64748B",
];

const AI_PROPOSAL = {
  responsibilities:
    "• Merencanakan, melaksanakan, dan mengevaluasi target kerja harian serta proyek lintas divisi secara terukur.\n• Menyusun laporan progres berkala, menjaga standar kualitas operasional, dan berkolaborasi aktif dengan tim terkait.",
  qualifications:
    "• Pendidikan minimal D3/S1 dari bidang relevan atau pengalaman kerja setara pada posisi serupa.\n• Menguasai keterampilan utama posisi, teliti dalam analisis data/laporan, serta komunikatif dalam kerja tim.",
  weights: [30, 25, 20, 10, 10, 5],
};

export function EmployerJobBuilderPage() {
  const company = useMockStore((s) => s.companyProfile);
  const storedDraft = useMockStore((s) => s.employerJobDraft);

  const [skills, setSkills] = useState<MockJobBuilderSkill[]>(
    IS_MOCK_MODE ? storedDraft.skills : [],
  );
  const [criteria, setCriteria] = useState<MockJobBuilderCriterion[]>(() =>
    (IS_MOCK_MODE ? storedDraft.criteria : DEFAULT_JOB_CRITERIA).map((c) => {
      const universal = DEFAULT_JOB_CRITERIA.find((d) => d.id === c.id);
      return universal ? { ...c, name: universal.name } : c;
    }),
  );
  const [jobStatus, setJobStatus] = useState<"draft" | "open">(
    IS_MOCK_MODE ? storedDraft.status : "draft",
  );

  const [skillDialogOpen, setSkillDialogOpen] = useState(false);
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<JobFormValues>({
    resolver: zodResolver(jobFormSchema),
    mode: "onChange",
    defaultValues: {
      title: IS_MOCK_MODE ? storedDraft.title : "",
      jobType: IS_MOCK_MODE ? storedDraft.jobType : "full_time",
      location: IS_MOCK_MODE ? storedDraft.location : "",
      isRemote: IS_MOCK_MODE ? storedDraft.isRemote : false,
      salaryMin: IS_MOCK_MODE ? parseCurrencyInput(storedDraft.salaryMin) : null,
      salaryMax: IS_MOCK_MODE ? parseCurrencyInput(storedDraft.salaryMax) : null,
      responsibilities: IS_MOCK_MODE ? storedDraft.responsibilities : "",
      qualifications: IS_MOCK_MODE ? storedDraft.qualifications : "",
    },
  });

  const skillForm = useForm<SkillDialogValues>({
    resolver: zodResolver(skillDialogSchema),
    defaultValues: { name: "", required: true, level: 3 },
  });

  const watched = useWatch({ control });
  const watchedSkillRequired = useWatch({ control: skillForm.control, name: "required" });
  const isRemote = Boolean(watched.isRemote);

  const totalWeight = useMemo(
    () => criteria.reduce((sum, item) => sum + (Number.isFinite(item.weight) ? item.weight : 0), 0),
    [criteria],
  );

  const chartData = useMemo(() => {
    const row: Record<string, string | number> = { name: "Bobot" };
    criteria.forEach((c) => {
      row[c.id] = Math.max(0, c.weight);
    });
    return [row];
  }, [criteria]);

  // 4 Pemeriksaan Sebelum Publikasi (422 guard)
  const checks = useMemo(() => {
    const companyVerified = company.verificationStatus === "verified";
    const weightExact100 = totalWeight === 100;
    const requiredFieldsOk =
      Boolean(watched.title?.trim() && watched.title.trim().length >= 3) &&
      Boolean(watched.responsibilities?.trim() && watched.responsibilities.trim().length >= 10) &&
      Boolean(watched.qualifications?.trim() && watched.qualifications.trim().length >= 10) &&
      (Boolean(watched.isRemote) || Boolean(watched.location?.trim()));
    const skillsAndCriteriaOk =
      skills.some((s) => s.required) && criteria.some((c) => c.weight > 0);

    return [
      {
        id: "company",
        label: `Perusahaan berstatus Terverifikasi (${company.name})`,
        passed: companyVerified,
      },
      {
        id: "weight",
        label: "Total bobot indikator tepat 100%",
        passed: weightExact100,
      },
      {
        id: "fields",
        label: "Bidang wajib terisi (jabatan, tanggung jawab, kualifikasi, lokasi/remote)",
        passed: requiredFieldsOk,
      },
      {
        id: "skills",
        label: "Minimal 1 keterampilan wajib dan 1 indikator penilaian ditetapkan",
        passed: skillsAndCriteriaOk,
      },
    ];
  }, [company.verificationStatus, company.name, totalWeight, watched, skills, criteria]);

  const passedCount = checks.filter((c) => c.passed).length;
  const allChecksPassed = passedCount === checks.length;

  const saveDraftMutation = useMutation({
    mutationFn: saveJobDraftApi,
    onSuccess: () => {
      toast.success("Draft lowongan disimpan", {
        description: "Anda dapat melanjutkan penyuntingan kapan saja sebelum publikasi.",
      });
    },
    onError: () => {
      toast.error("Gagal menyimpan draft lowongan");
    },
  });

  const publishMutation = useMutation({
    mutationFn: publishJobApi,
    onSuccess: () => {
      setJobStatus("open");
      toast.success("Lowongan berhasil dipublikasikan", {
        description: "Lowongan kini berstatus Terbit dan siap menerima lamaran kandidat.",
      });
    },
    onError: () => {
      toast.error("Gagal mempublikasikan lowongan");
    },
  });

  function buildPayload(values: JobFormValues) {
    return {
      id: storedDraft.id,
      title: values.title,
      jobType: values.jobType as JobType,
      location: values.location,
      isRemote: values.isRemote,
      salaryMin: formatCurrencyDigits(values.salaryMin),
      salaryMax: formatCurrencyDigits(values.salaryMax),
      responsibilities: values.responsibilities,
      qualifications: values.qualifications,
      skills,
      criteria,
    };
  }

  function handleSaveDraftClick() {
    const values = getValues();
    saveDraftMutation.mutate({
      ...buildPayload(values),
      status: jobStatus,
    });
  }

  function onPublishSubmit(values: JobFormValues) {
    if (totalWeight !== 100) {
      toast.error("Total bobot indikator harus tepat 100% sebelum dipublikasikan.");
      return;
    }
    if (!allChecksPassed) {
      const firstFailed = checks.find((c) => !c.passed);
      toast.error("Belum memenuhi syarat publikasi", {
        description: firstFailed?.label ?? "Periksa daftar Pemeriksaan Sebelum Publikasi.",
      });
      return;
    }
    publishMutation.mutate(buildPayload(values));
  }

  const headerConfig = useMemo(
    () => ({
      title: "Buat Lowongan & Bobot Penilaian",
      customCanvas: true,
      leftSlot: (
        <div className="flex items-center gap-2">
          {jobStatus === "open" ? (
            <Badge
              variant="success"
              size="sm"
              className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs leading-none font-medium"
            >
              <BadgeCheck /> Terbit
            </Badge>
          ) : (
            <Badge
              variant="neutral"
              size="sm"
              className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs leading-none font-medium"
            >
              <Archive /> Draf
            </Badge>
          )}
        </div>
      ),
      rightSlot: <HrCompanyIdentityChip />,
    }),
    [jobStatus],
  );

  useAppShellHeader(headerConfig);

  function openAddSkillDialog() {
    setEditingSkillId(null);
    skillForm.reset({ name: "", required: true, level: 3 });
    setSkillDialogOpen(true);
  }

  function openEditSkillDialog(skill: MockJobBuilderSkill) {
    setEditingSkillId(skill.id);
    skillForm.reset({ name: skill.name, required: skill.required, level: skill.level });
    setSkillDialogOpen(true);
  }

  function onSaveSkill(values: SkillDialogValues) {
    if (editingSkillId) {
      setSkills((prev) =>
        prev.map((s) => (s.id === editingSkillId ? { ...s, ...values } : s)),
      );
      toast.success(`Keterampilan ${values.name} diperbarui`);
    } else {
      setSkills((prev) => [...prev, { id: `sk_${Date.now()}`, ...values }]);
      toast.success(`Keterampilan ${values.name} ditambahkan`);
    }
    setSkillDialogOpen(false);
  }

  function updateCriterionWeight(id: string, rawVal: string) {
    setCriteria((prev) => {
      const sumOtherWeights = prev.reduce(
        (sum, c) => (c.id === id ? sum : sum + (Number.isFinite(c.weight) ? c.weight : 0)),
        0,
      );
      const maxAllowed = Math.max(0, 100 - sumOtherWeights);
      const parsed = rawVal === "" ? 0 : Math.round(Number(rawVal) || 0);
      const clamped = Math.max(0, Math.min(maxAllowed, parsed));
      return prev.map((c) => (c.id === id ? { ...c, weight: clamped } : c));
    });
  }

  function toggleCriterionRequired(id: string) {
    setCriteria((prev) =>
      prev.map((c) => (c.id === id ? { ...c, required: !c.required } : c)),
    );
  }

  function resetDefaultWeights() {
    setCriteria(DEFAULT_JOB_CRITERIA);
    toast("Bobot dikembalikan ke standar 100%");
  }

  function applyAiProposal() {
    setValue("responsibilities", AI_PROPOSAL.responsibilities, { shouldValidate: true });
    setValue("qualifications", AI_PROPOSAL.qualifications, { shouldValidate: true });
    setCriteria((prev) =>
      prev.map((c, idx) => ({
        ...c,
        weight: AI_PROPOSAL.weights[idx] ?? c.weight,
      })),
    );
    setAiDialogOpen(false);
    toast.success("Usulan AI diterapkan ke formulir", {
      description: "Anda tetap memegang kendali penuh untuk mengubah teks dan bobot sebelum terbit.",
    });
  }

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      {/* Satu Kanvas Abu-Abu Penuh (identik dengan 06b /hr/company) */}
      <div className="min-h-[calc(100vh-96px)] w-full rounded-2xl bg-[#F4F6F9] p-6 xl:p-8">
        <motion.form
          id="hr-job-builder-form"
          onSubmit={handleSubmit(onPublishSubmit)}
          noValidate
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="grid w-full grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.28fr)_minmax(400px,0.82fr)]"
        >
          {/* KARTU KIRI — Detail Lowongan */}
          <section
            aria-label="Detail lowongan"
            className="flex flex-col gap-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-foreground">Detail Lowongan</h2>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-8 border-primary-border bg-primary-soft/60 text-xs text-primary hover:bg-primary-soft"
                onClick={() => setAiDialogOpen(true)}
              >
                <Sparkles data-icon="inline-start" strokeWidth={1.5} />
                + Rapikan dengan AI
              </Button>
            </div>

            <div className="flex flex-col gap-4">
              {/* Jabatan */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="job-title">Jabatan</Label>
                <Input
                  id="job-title"
                  placeholder="Contoh: Analis Bisnis, Staf Operasional, atau Software Engineer"
                  aria-invalid={Boolean(errors.title)}
                  {...register("title")}
                />
                {errors.title ? (
                  <p className="text-xs text-destructive-text">{errors.title.message}</p>
                ) : null}
              </div>

              {/* Baris 3 kolom: Jenis Pekerjaan | Lokasi | Mode Remote */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_minmax(0,1fr)_140px]">
                <div className="flex flex-col gap-1.5">
                  <Label>Jenis Pekerjaan</Label>
                  <Controller
                    control={control}
                    name="jobType"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="full_time">Full-time</SelectItem>
                            <SelectItem value="internship">Internship</SelectItem>
                            <SelectItem value="contract">Kontrak</SelectItem>
                            <SelectItem value="part_time">Part-time</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="job-location">
                    Lokasi {isRemote ? "(Opsional)" : ""}
                  </Label>
                  <Input
                    id="job-location"
                    placeholder={isRemote ? "Remote (Indonesia)" : "Jakarta (Hybrid)"}
                    aria-invalid={Boolean(errors.location)}
                    {...register("location")}
                  />
                  {errors.location ? (
                    <p className="text-xs text-destructive-text">{errors.location.message}</p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="job-remote">Mode Remote</Label>
                  <div className="flex h-10 items-center gap-2.5">
                    <Controller
                      control={control}
                      name="isRemote"
                      render={({ field }) => (
                        <Switch
                          id="job-remote"
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      )}
                    />
                    <span className="text-xs font-medium text-text-secondary">
                      {isRemote ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Rentang Gaji */}
              <div className="flex flex-col gap-1.5">
                <Label>Rentang Gaji (Rp / bulan)</Label>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                  <Controller
                    control={control}
                    name="salaryMin"
                    render={({ field }) => (
                      <CurrencyInput
                        ref={field.ref}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        placeholder="16.000.000"
                        aria-label="Gaji minimum"
                      />
                    )}
                  />
                  <span className="text-sm text-muted-foreground">—</span>
                  <Controller
                    control={control}
                    name="salaryMax"
                    render={({ field }) => (
                      <CurrencyInput
                        ref={field.ref}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        placeholder="20.000.000"
                        aria-label="Gaji maksimum"
                        aria-invalid={Boolean(errors.salaryMax)}
                      />
                    )}
                  />
                </div>
                {errors.salaryMax ? (
                  <p className="text-xs text-destructive-text">{errors.salaryMax.message}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Boleh dikosongkan bila dirahasiakan; minimum tidak melebihi maksimum.
                  </p>
                )}
              </div>

              {/* Tanggung Jawab */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="job-resp">Tanggung Jawab</Label>
                <Textarea
                  id="job-resp"
                  rows={3}
                  className="leading-relaxed"
                  aria-invalid={Boolean(errors.responsibilities)}
                  {...register("responsibilities")}
                />
                {errors.responsibilities ? (
                  <p className="text-xs text-destructive-text">
                    {errors.responsibilities.message}
                  </p>
                ) : null}
              </div>

              {/* Kualifikasi */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="job-qual">Kualifikasi</Label>
                <Textarea
                  id="job-qual"
                  rows={3}
                  className="leading-relaxed"
                  aria-invalid={Boolean(errors.qualifications)}
                  {...register("qualifications")}
                />
                {errors.qualifications ? (
                  <p className="text-xs text-destructive-text">
                    {errors.qualifications.message}
                  </p>
                ) : null}
              </div>

              <Separator />

              {/* Keterampilan Lowongan */}
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">Keterampilan Lowongan</h3>
                  <button
                    type="button"
                    onClick={openAddSkillDialog}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <Plus className="size-3.5" strokeWidth={1.75} aria-hidden />
                    Tambah Keterampilan
                  </button>
                </div>

                {skills.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border bg-background px-4 py-5 text-center text-xs text-muted-foreground">
                    Belum ada keterampilan. Tambahkan minimal 1 keterampilan wajib.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {skills.map((skill) => (
                      <li
                        key={skill.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <span className="text-sm font-medium text-foreground">{skill.name}</span>
                        <div className="flex items-center gap-2.5">
                          <Badge variant={skill.required ? "info" : "neutral"} size="sm">
                            {skill.required ? <BadgeCheck /> : <Archive />}
                            {skill.required ? "Wajib" : "Opsional"}
                          </Badge>
                          <span className="font-sans text-xs text-text-secondary tabular-nums">
                            Level {skill.level}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Ubah ${skill.name}`}
                              onClick={() => openEditSkillDialog(skill)}
                              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            >
                              <Pencil className="size-3.5" strokeWidth={1.5} aria-hidden />
                            </button>
                            <button
                              type="button"
                              aria-label={`Hapus ${skill.name}`}
                              onClick={() =>
                                setSkills((prev) => prev.filter((s) => s.id !== skill.id))
                              }
                              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-destructive-bg hover:text-destructive-text"
                            >
                              <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* KOLOM KANAN — 2 Kartu (Indikator Bobot + Pemeriksaan Sebelum Publikasi) */}
          <aside className="flex flex-col gap-5">
            {/* Kartu 1: Indikator Penilaian & Bobot */}
            <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground">
                  Indikator Penilaian &amp; Bobot
                </h2>
                <div className="flex items-baseline gap-1 font-sans tabular-nums">
                  <span className="text-xs font-medium text-slate-500">Total Bobot:</span>
                  <span
                    className={cn(
                      "text-base font-bold",
                      totalWeight === 100 ? "text-emerald-700" : "text-warning-text",
                    )}
                  >
                    {totalWeight}%
                  </span>
                  <span className="text-xs text-muted-foreground">/ 100%</span>
                </div>
              </div>

              {/* Stacked Horizontal Bar Recharts */}
              <div className="w-full overflow-hidden rounded-full bg-slate-100" aria-label="Distribusi bobot indikator">
                <ResponsiveContainer width="100%" height={14}>
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                    barSize={14}
                  >
                    <XAxis type="number" domain={[0, 100]} hide />
                    <YAxis type="category" dataKey="name" hide />
                    <RechartsTooltip
                      cursor={false}
                      formatter={(val, key) => {
                        const found = criteria.find((c) => c.id === key);
                        return [`${val}%`, found?.name ?? String(key)];
                      }}
                    />
                    {criteria.map((c, idx) => (
                      <Bar
                        key={c.id}
                        dataKey={c.id}
                        stackId="weights"
                        fill={BAR_COLORS[idx % BAR_COLORS.length]}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span
                  className={cn(
                    "font-sans font-medium tabular-nums",
                    totalWeight === 100 ? "text-emerald-700" : "text-warning-text",
                  )}
                >
                  {totalWeight === 100
                    ? "Total bobot tepat 100% — siap dipublikasikan"
                    : `Sisa bobot tersedia: ${Math.max(0, 100 - totalWeight)}% — lengkapi hingga tepat 100%`}
                </span>
                <button
                  type="button"
                  onClick={resetDefaultWeights}
                  className="font-semibold text-primary hover:underline"
                >
                  Gunakan Bobot Bawaan
                </button>
              </div>

              {/* 6 Indikator Universal SRS (Cap total maksimal 100%) */}
              <ul className="divide-y divide-border">
                {criteria.map((item, idx) => {
                  const sumOther = totalWeight - item.weight;
                  const maxAllowed = Math.max(0, 100 - sumOther);

                  return (
                    <li
                      key={item.id}
                      className="flex flex-col gap-2 py-3 first:pt-1 last:pb-1"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span
                              aria-hidden
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: BAR_COLORS[idx % BAR_COLORS.length] }}
                            />
                            <span className="text-sm font-medium text-foreground">{item.name}</span>
                          </div>
                          <div className="pl-4">
                            <button
                              type="button"
                              onClick={() => toggleCriterionRequired(item.id)}
                              title="Klik untuk mengubah Wajib / Opsional"
                            >
                              <Badge variant={item.required ? "info" : "neutral"} size="sm">
                                {item.required ? <BadgeCheck /> : <Archive />}
                                {item.required ? "Wajib" : "Opsional"}
                              </Badge>
                            </button>
                          </div>
                        </div>

                        <div className="relative w-20 shrink-0">
                          <Input
                            type="number"
                            min={0}
                            max={maxAllowed}
                            aria-label={`Bobot ${item.name}`}
                            value={item.weight}
                            onChange={(e) => updateCriterionWeight(item.id, e.target.value)}
                            className="h-9 pr-6 text-right font-sans text-sm font-semibold tabular-nums"
                          />
                          <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-sans text-xs text-muted-foreground">
                            %
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 pl-4">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={item.weight}
                          aria-label={`Geser bobot ${item.name}`}
                          onChange={(e) => updateCriterionWeight(item.id, e.target.value)}
                          className="h-1.5 flex-1 cursor-pointer accent-slate-900"
                        />
                        <span className="shrink-0 font-sans text-[11px] text-slate-400 tabular-nums">
                          Maks {maxAllowed}%
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <p className="text-xs leading-relaxed text-muted-foreground">
                AI hanya mengusulkan indikator. Bobot dan syarat wajib sepenuhnya ditentukan
                perusahaan.
              </p>
            </div>

            {/* Kartu 2: Pemeriksaan Sebelum Publikasi */}
            <div className="flex flex-col gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground">
                  Pemeriksaan Sebelum Publikasi
                </h2>
                <Badge variant={allChecksPassed ? "success" : "warning"} size="sm">
                  {allChecksPassed ? <BadgeCheck /> : <AlertTriangle />}
                  {passedCount}/{checks.length} Terpenuhi
                </Badge>
              </div>

              <ul className="flex flex-col gap-2.5">
                {checks.map((item) => (
                  <li key={item.id} className="flex items-start gap-2.5 text-xs leading-5">
                    {item.passed ? (
                      <CheckCircle2
                        className="mt-0.5 size-4 shrink-0 text-emerald-600"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                    ) : (
                      <AlertCircle
                        className="mt-0.5 size-4 shrink-0 text-amber-600"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                    )}
                    <span className={item.passed ? "text-foreground" : "text-text-secondary"}>
                      {item.label}
                    </span>
                  </li>
                ))}
              </ul>

              {/* Tombol Simpan Draf & Publikasikan di Bawah Kartu */}
              <div className="mt-2 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-9 px-3.5 text-xs"
                  disabled={saveDraftMutation.isPending || publishMutation.isPending}
                  onClick={handleSaveDraftClick}
                >
                  {saveDraftMutation.isPending ? "Menyimpan…" : "Simpan Draf"}
                </Button>
                <Button
                  type="submit"
                  form="hr-job-builder-form"
                  variant="default"
                  size="sm"
                  className="h-9 px-4 text-xs"
                  disabled={publishMutation.isPending || totalWeight !== 100}
                >
                  {publishMutation.isPending ? "Mempublikasikan…" : "Publikasikan Lowongan"}
                </Button>
              </div>
              {totalWeight !== 100 ? (
                <p className="text-right text-[11px] font-medium text-warning-text">
                  Total bobot indikator harus tepat 100% sebelum dipublikasikan.
                </p>
              ) : null}
            </div>
          </aside>
        </motion.form>
      </div>

      {/* Dialog Tambah / Edit Keterampilan */}
      <Dialog open={skillDialogOpen} onOpenChange={setSkillDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingSkillId ? "Ubah Keterampilan Lowongan" : "Tambah Keterampilan Lowongan"}
            </DialogTitle>
            <DialogDescription>
              Tetapkan nama keterampilan, status wajib/opsional, dan tingkat kemahiran minimal.
            </DialogDescription>
          </DialogHeader>

          <form
            id="skill-dialog-form"
            onSubmit={skillForm.handleSubmit(onSaveSkill)}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sk-name">Nama Keterampilan</Label>
              <Input
                id="sk-name"
                placeholder="Contoh: Analisis Data, Manajemen Proyek, atau Excel Lanjutan"
                aria-invalid={Boolean(skillForm.formState.errors.name)}
                {...skillForm.register("name")}
              />
              {skillForm.formState.errors.name ? (
                <p className="text-xs text-destructive-text">
                  {skillForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Label>Tingkat Minimal (1–5)</Label>
                <Controller
                  control={skillForm.control}
                  name="level"
                  render={({ field }) => (
                    <Select
                      value={String(field.value)}
                      onValueChange={(v) => field.onChange(Number(v))}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {[1, 2, 3, 4, 5].map((lvl) => (
                            <SelectItem key={lvl} value={String(lvl)}>
                              Level {lvl}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sk-req">Status Syarat</Label>
                <div className="flex h-10 items-center gap-2.5">
                  <Controller
                    control={skillForm.control}
                    name="required"
                    render={({ field }) => (
                      <Switch
                        id="sk-req"
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    )}
                  />
                  <span className="text-xs font-medium text-foreground">
                    {watchedSkillRequired ? "Wajib" : "Opsional"}
                  </span>
                </div>
              </div>
            </div>
          </form>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setSkillDialogOpen(false)}>
              Batal
            </Button>
            <Button type="submit" form="skill-dialog-form" variant="ai">
              Simpan Keterampilan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Usulan AI — HITL (T-UI-09) */}
      <Dialog open={aiDialogOpen} onOpenChange={setAiDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Usulan Perapian Deskripsi &amp; Bobot AI</DialogTitle>
            <DialogDescription>
              AI menyarankan kalimat yang lebih terukur serta proporsi bobot 100%. Perubahan hanya
              diterapkan setelah Anda menyetujuinya.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4 text-xs">
            <div className="flex flex-col gap-1.5">
              <span className="font-semibold text-foreground">Usulan Tanggung Jawab</span>
              <div className="rounded-xl border border-border bg-background p-3.5 leading-relaxed whitespace-pre-line text-text-secondary">
                {AI_PROPOSAL.responsibilities}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-semibold text-foreground">Usulan Kualifikasi</span>
              <div className="rounded-xl border border-border bg-background p-3.5 leading-relaxed whitespace-pre-line text-text-secondary">
                {AI_PROPOSAL.qualifications}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-semibold text-foreground">Usulan Distribusi Bobot (100%)</span>
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-background p-3 sm:grid-cols-3">
                {criteria.map((c, idx) => (
                  <div key={c.id} className="flex flex-col gap-0.5">
                    <span className="truncate text-[11px] text-muted-foreground">{c.name}</span>
                    <span className="font-sans text-xs font-semibold text-foreground tabular-nums">
                      {AI_PROPOSAL.weights[idx] ?? c.weight}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setAiDialogOpen(false)}>
              Tutup
            </Button>
            <Button type="button" variant="ai" onClick={applyAiProposal}>
              Terapkan Usulan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
