import { useMutation } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  MessageSquareText,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Textarea,
  cn,
} from "@bridge/ui";
import {
  generateInterviewQuestionsApi,
  getInterviewFeedbackApi,
  type InterviewFeedbackResult,
  type InterviewQuestionCategory,
  type InterviewQuestionItem,
} from "@/lib/api/assistant-api";
import { ApiError } from "@/lib/api/client";
import { useJobsDiscovery } from "@/features/jobs/use-jobs-discovery";

interface InterviewPracticeTabProps {
  isQuotaExhausted: boolean;
}

export function InterviewPracticeTab({ isQuotaExhausted }: InterviewPracticeTabProps) {
  const { jobs } = useJobsDiscovery();

  const [selectedJobId, setSelectedJobId] = useState<string>(jobs[0]?.id ?? "");
  const [category, setCategory] = useState<InterviewQuestionCategory>("Campuran");

  // Stateless (FR-AST-07): hanya hidup di memori lokal komponen
  const [questions, setQuestions] = useState<InterviewQuestionItem[]>([]);
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
  const [answersMap, setAnswersMap] = useState<Record<string, string>>({});
  const [feedbackMap, setFeedbackMap] = useState<Record<string, InterviewFeedbackResult>>({});

  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? jobs[0];

  const generateMutation = useMutation({
    mutationFn: generateInterviewQuestionsApi,
    onSuccess: (items) => {
      setQuestions(items);
      setActiveQuestionId(items[0]?.id ?? null);
      setAnswersMap({});
      setFeedbackMap({});
      toast.success(`${items.length} pertanyaan latihan siap digunakan`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 429) {
        toast.error("Kuota harian Asisten AI habis", {
          description: "Kuota akan direset otomatis pukul 00:00 WIB.",
        });
        return;
      }
      toast.error("Gagal membuat pertanyaan wawancara");
    },
  });

  const feedbackMutation = useMutation({
    mutationFn: getInterviewFeedbackApi,
    onSuccess: (result) => {
      if (!activeQuestionId) return;
      setFeedbackMap((prev) => ({ ...prev, [activeQuestionId]: result }));
      toast.success("Umpan balik jawaban siap ditinjau");
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 429) {
        toast.error("Kuota harian Asisten AI habis", {
          description: "Kuota akan direset otomatis pukul 00:00 WIB.",
        });
        return;
      }
      toast.error("Gagal mengevaluasi jawaban");
    },
  });

  const activeQuestion =
    questions.find((q) => q.id === activeQuestionId) ?? questions[0] ?? null;
  const activeAnswer = activeQuestion ? (answersMap[activeQuestion.id] ?? "") : "";
  const activeFeedback = activeQuestion ? feedbackMap[activeQuestion.id] : undefined;

  const handleResetSession = () => {
    setQuestions([]);
    setActiveQuestionId(null);
    setAnswersMap({});
    setFeedbackMap({});
    toast.info("Sesi latihan direset", {
      description: "Riwayat sesi sebelumnya telah dibersihkan dari memori.",
    });
  };

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      {/* Kolom Kiri — Pengaturan & Daftar Pertanyaan */}
      <section
        aria-label="Pengaturan latihan wawancara"
        className="flex h-fit flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-4"
      >
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold text-foreground">Pengaturan Latihan</h2>
          <p className="text-xs text-text-secondary">
            Sesi bersifat sementara dan tidak disimpan permanen.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="interview-job-select">Posisi Target</Label>
          {jobs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
              Belum ada lowongan tersedia.
            </p>
          ) : (
            <Select value={selectedJobId || jobs[0]?.id || ""} onValueChange={setSelectedJobId}>
              <SelectTrigger
                id="interview-job-select"
                aria-label="Pilih posisi target"
                className="[&>span]:truncate"
              >
                <SelectValue placeholder="Pilih lowongan target" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {jobs.map((job) => (
                    <SelectItem key={job.id} value={job.id}>
                      {job.title} — {job.company}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="interview-category-select">Jenis Pertanyaan</Label>
          <Select
            value={category}
            onValueChange={(v) => setCategory(v as InterviewQuestionCategory)}
          >
            <SelectTrigger id="interview-category-select" aria-label="Pilih jenis pertanyaan">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="Campuran">Campuran (Teknis &amp; Perilaku)</SelectItem>
                <SelectItem value="Teknis">Teknis</SelectItem>
                <SelectItem value="Perilaku">Perilaku</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <Button
          type="button"
          variant="ai"
          className="w-full"
          disabled={isQuotaExhausted || generateMutation.isPending || !selectedJob}
          onClick={() =>
            selectedJob &&
            generateMutation.mutate({
              jobId: selectedJob.id,
              positionTitle: selectedJob.title,
              category,
            })
          }
        >
          <Sparkles data-icon="inline-start" strokeWidth={1.5} />
          {generateMutation.isPending ? "Menyusun Pertanyaan…" : "Buat Pertanyaan AI"}
        </Button>

        {questions.length > 0 ? (
          <>
            <Separator />
            <div className="flex flex-col divide-y divide-slate-100">
              {questions.map((item, idx) => {
                const isSelected = activeQuestion?.id === item.id;
                const isAnswered = Boolean(feedbackMap[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveQuestionId(item.id)}
                    className={cn(
                      "flex w-full flex-col gap-2 px-3 py-3 text-left transition-colors",
                      isSelected
                        ? "border-l-2 border-l-[#1D4ED8] bg-blue-50/60"
                        : "border-l-2 border-l-transparent hover:bg-slate-50",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        Pertanyaan {idx + 1}
                      </span>
                      {isAnswered ? (
                        <Badge variant="success" size="sm">
                          <CheckCircle2 /> Sudah Dijawab
                        </Badge>
                      ) : (
                        <Badge variant="neutral" size="sm">
                          <Clock /> Belum Dijawab
                        </Badge>
                      )}
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-text-secondary">
                      {item.question}
                    </p>
                  </button>
                );
              })}
            </div>
          </>
        ) : null}
      </section>

      {/* Kolom Kanan — Area Jawaban & Umpan Balik */}
      <section
        aria-label="Ruang latihan dan umpan balik wawancara"
        className="flex min-w-0 flex-col gap-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-8"
      >
        {activeQuestion ? (
          <>
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="info" size="sm">
                    <MessageSquareText /> {activeQuestion.category}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {selectedJob?.title} • {selectedJob?.company}
                  </span>
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleResetSession}
                >
                  <RotateCcw data-icon="inline-start" strokeWidth={1.5} />
                  Mulai Sesi Baru
                </Button>
              </div>

              <h3 className="text-base leading-relaxed font-semibold text-foreground">
                {activeQuestion.question}
              </h3>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="interview-answer-input">Jawaban Anda</Label>
              <Textarea
                id="interview-answer-input"
                rows={5}
                value={activeAnswer}
                onChange={(e) =>
                  setAnswersMap((prev) => ({
                    ...prev,
                    [activeQuestion.id]: e.target.value,
                  }))
                }
                placeholder="Tulis jawaban Anda dengan konteks, tindakan spesifik, dan hasil yang terukur..."
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                Gunakan pendekatan STAR (Situation, Task, Action, Result) agar jawaban terstruktur.
              </span>
              <Button
                type="button"
                variant="ai"
                disabled={
                  isQuotaExhausted ||
                  feedbackMutation.isPending ||
                  activeAnswer.trim().length === 0
                }
                onClick={() =>
                  selectedJob &&
                  feedbackMutation.mutate({
                    jobId: selectedJob.id,
                    positionTitle: selectedJob.title,
                    question: activeQuestion.question,
                    answer: activeAnswer,
                  })
                }
              >
                <Sparkles data-icon="inline-start" strokeWidth={1.5} />
                {feedbackMutation.isPending ? "Mengevaluasi…" : "Evaluasi Jawaban"}
              </Button>
            </div>

            {activeFeedback ? (
              <>
                <Separator />
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-foreground">
                      Umpan Balik Evaluasi AI
                    </h4>
                    <div className="flex items-baseline gap-1 font-mono tabular-nums">
                      <span className="text-xl font-bold text-foreground">
                        {activeFeedback.score}
                      </span>
                      <span className="text-xs text-muted-foreground">/100</span>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-text-secondary">
                    {activeFeedback.feedback}
                  </p>

                  <div className="grid grid-cols-1 gap-4 border-y border-slate-100 py-4 md:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <span className="text-xs font-semibold text-emerald-700">Kelebihan</span>
                      <ul className="flex list-disc flex-col gap-1.5 pl-4 text-xs leading-relaxed text-foreground">
                        {activeFeedback.strengths.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="flex flex-col gap-2 md:border-l md:border-slate-100 md:pl-4">
                      <span className="text-xs font-semibold text-amber-700">Area Perbaikan</span>
                      <ul className="flex list-disc flex-col gap-1.5 pl-4 text-xs leading-relaxed text-foreground">
                        {activeFeedback.improvements.map((imp) => (
                          <li key={imp}>{imp}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-foreground">
                      Contoh Jawaban Lebih Kuat
                    </span>
                    <blockquote className="border-l-2 border-primary-border pl-3 text-xs leading-relaxed text-text-secondary">
                      {activeFeedback.strongerExample}
                    </blockquote>
                  </div>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <MessageSquareText className="size-5 text-primary" strokeWidth={1.5} />
            <h3 className="text-sm font-semibold text-foreground">
              Mulai simulasi wawancara sesuai lowongan target
            </h3>
            <p className="max-w-md text-xs leading-relaxed text-text-secondary">
              Pilih posisi dan jenis pertanyaan di panel kiri, lalu klik{" "}
              <strong>Buat Pertanyaan AI</strong> untuk memulai sesi latihan.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
