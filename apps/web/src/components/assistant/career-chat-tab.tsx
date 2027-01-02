import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Copy,
  FileText,
  Loader2,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Badge, Button, Separator, Textarea } from "@bridge/ui";
import { BorderGlow } from "@/components/ui/border-glow";
import {
  careerChatApi,
  type CareerChatBulletPoint,
} from "@/lib/api/assistant-api";
import { ApiError } from "@/lib/api/client";
import { fetchMyCvs, fetchMyProfile } from "@/lib/api/seeker-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  intro?: string;
  points?: CareerChatBulletPoint[];
  isError?: boolean;
  timeLabel: string;
}

const QUICK_TOPICS = [
  {
    label: "Optimasi proyek backend di CV",
    icon: FileText,
    prompt: "Bagaimana cara menonjolkan proyek backend di CV?",
  },
  {
    label: "Strategi negosiasi ekspektasi gaji",
    icon: Wallet,
    prompt: "Strategi menjawab pertanyaan ekspektasi gaji",
  },
  {
    label: "Urutan belajar skill prioritas",
    icon: BookOpen,
    prompt: "Urutan belajar skill prioritas untuk target lowongan saya",
  },
  {
    label: "Persiapan wawancara teknis",
    icon: MessageSquare,
    prompt: "Tips mempersiapkan wawancara teknis fresh graduate",
  },
];

function nowTimeLabel(): string {
  return new Date().toTimeString().slice(0, 5);
}

interface CareerChatTabProps {
  isQuotaExhausted: boolean;
}

export function CareerChatTab({ isQuotaExhausted }: CareerChatTabProps) {
  const authUser = useAuthStore((s) => s.user);
  const mockCandidateName = useMockStore((s) => s.candidate.name);
  const mockCvData = useMockStore((s) => s.cvData);

  const { data: remoteProfile } = useQuery({
    queryKey: ["me", "profile"],
    queryFn: fetchMyProfile,
    enabled: !IS_MOCK_MODE,
  });

  const { data: remoteCvs } = useQuery({
    queryKey: ["me", "cvs"],
    queryFn: fetchMyCvs,
    enabled: !IS_MOCK_MODE,
  });

  const displayName = IS_MOCK_MODE
    ? authUser?.name?.trim() || mockCandidateName.trim() || "Anda"
    : remoteProfile?.name?.trim() || authUser?.name?.trim() || "Anda";
  const firstName = displayName.split(/\s+/)[0] || "Anda";

  const cvData = IS_MOCK_MODE
    ? mockCvData
    : {
        fileName: remoteCvs?.[0]?.fileName ?? "Belum ada CV",
        headline: remoteProfile?.headline || "Profil Pelamar Bridge",
        skills: [] as string[],
      };

  // Stateless (FR-AST-07): percakapan hanya hidup di state memori saat ini
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const chatMutation = useMutation({
    mutationFn: careerChatApi,
    onSuccess: (reply) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg_ai_${Date.now()}`,
          role: "assistant",
          content: reply.answer,
          intro: reply.intro,
          points: reply.points,
          timeLabel: nowTimeLabel(),
        },
      ]);
    },
    onError: (err) => {
      const isQuota = err instanceof ApiError && err.status === 429;
      const isUnavailable =
        err instanceof ApiError && (err.status === 503 || err.code === "AI_UNAVAILABLE");

      const errorMessage = isQuota
        ? "Kuota harian Asisten AI Anda telah habis. Kuota akan direset otomatis pukul 00:00 WIB."
        : isUnavailable
          ? "Layanan AI sedang tidak tersedia. Silakan coba beberapa saat lagi."
          : err instanceof ApiError && err.message
            ? err.message
            : "Tidak dapat terhubung ke layanan AI. Periksa koneksi Anda lalu coba beberapa saat lagi.";

      setMessages((prev) => [
        ...prev,
        {
          id: `msg_err_${Date.now()}`,
          role: "assistant",
          content: errorMessage,
          isError: true,
          timeLabel: nowTimeLabel(),
        },
      ]);

      if (isQuota) {
        toast.error("Kuota harian Asisten AI habis", {
          description: "Kuota akan direset otomatis pukul 00:00 WIB.",
        });
        return;
      }
      toast.error("Gagal mengirim pesan ke Asisten AI", {
        description: errorMessage,
      });
    },
  });

  useEffect(() => {
    if (messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, chatMutation.isPending]);

  const handleSend = (text?: string) => {
    const content = (text ?? draft).trim();
    if (!content || isQuotaExhausted || chatMutation.isPending) return;

    setMessages((prev) => [
      ...prev,
      {
        id: `msg_user_${Date.now()}`,
        role: "user",
        content,
        timeLabel: nowTimeLabel(),
      },
    ]);
    if (!text) setDraft("");
    chatMutation.mutate(content);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleClear = () => {
    setMessages([]);
    setDraft("");
    toast.info("Percakapan dibersihkan", {
      description: "Riwayat sesi sementara telah dihapus.",
    });
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Jawaban disalin");
    } catch {
      toast.error("Gagal menyalin jawaban");
    }
  };

  const visibleSkills = cvData.skills.slice(0, 6);
  const extraSkillsCount = Math.max(0, cvData.skills.length - visibleSkills.length);

  return (
    <div className="grid h-full min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
      {/* KOLOM KIRI — Kartu Konteks Profil Aktif (Stateless, tanpa nested card) */}
      <aside
        aria-label="Konteks profil aktif dan topik cepat"
        className="flex min-h-0 flex-col justify-between gap-4 overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-4 xl:col-span-3 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent"
      >
        <div className="flex flex-col gap-4">
          {/* Header Konteks Profil Aktif */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Konteks Profil Aktif</h2>
              <Badge variant="neutral" size="sm">
                <ShieldCheck /> Stateless
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-text-secondary">
              Asisten menggunakan data profil Anda di bawah ini tanpa menyimpan riwayat percakapan.
            </p>
          </div>

          <Separator />

          {/* Ringkasan Profil Nyata (FR-AST-04, tanpa ID teknis) */}
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">Profil Pelamar</span>
              <span className="font-semibold text-foreground">{displayName}</span>
              <span className="leading-snug text-text-secondary">{cvData.headline}</span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">CV Terhubung</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-foreground">
                <FileText className="size-3.5 shrink-0 text-primary" strokeWidth={1.5} aria-hidden />
                <span className="truncate">{cvData.fileName}</span>
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-muted-foreground">Keahlian Inti</span>
              <div className="flex flex-wrap gap-1.5">
                {visibleSkills.map((skill) => (
                  <span
                    key={skill}
                    className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                  >
                    {skill}
                  </span>
                ))}
                {extraSkillsCount > 0 ? (
                  <span className="rounded-md bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                    +{extraSkillsCount} lainnya
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <Separator />

          {/* Bagian Tengah — Topik Cepat (divide-y, selalu aktif) */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-foreground">Topik Cepat</span>
            <div className="flex flex-col divide-y divide-slate-100">
              {QUICK_TOPICS.map((topic) => {
                const Icon = topic.icon;
                return (
                  <button
                    key={topic.label}
                    type="button"
                    disabled={isQuotaExhausted || chatMutation.isPending}
                    onClick={() => handleSend(topic.prompt)}
                    className="group flex w-full items-center justify-between gap-2 py-2.5 text-left text-xs text-slate-700 transition-colors hover:text-primary disabled:pointer-events-none disabled:opacity-50"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon
                        className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                      <span className="truncate font-medium">{topic.label}</span>
                    </span>
                    <ArrowUpRight
                      className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bagian Bawah — Tombol Bersihkan Sesi */}
        <div className="pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-full"
            disabled={messages.length === 0}
            onClick={handleClear}
          >
            <Trash2 data-icon="inline-start" strokeWidth={1.5} />
            Bersihkan Sesi
          </Button>
        </div>
      </aside>

      {/* KOLOM KANAN — Ruang Percakapan AI + Pastel Mesh + Fixed BorderGlow Composer */}
      <section
        aria-label="Ruang percakapan Chat Karier AI"
        className="relative flex h-full min-h-0 flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs lg:col-span-8 xl:col-span-9"
      >
        {/* Orb Pastel Mesh Seimbang Light Mode (z-0, menjaga kontras WCAG AA) */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-20 z-0 h-96 w-96 rounded-full opacity-50 blur-3xl select-none"
          style={{
            background:
              "radial-gradient(circle, #FEF3C7 0%, #FFEDD5 48%, transparent 74%)",
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -bottom-24 z-0 h-96 w-96 rounded-full opacity-60 blur-3xl select-none"
          style={{
            background:
              "radial-gradient(circle, #DBEAFE 0%, #E0E7FF 52%, transparent 76%)",
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/4 -left-24 z-0 h-88 w-88 rounded-full blur-3xl select-none"
          style={{
            background:
              "radial-gradient(circle, rgba(219, 234, 254, 0.45) 0%, rgba(224, 231, 255, 0.25) 52%, transparent 76%)",
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 z-0 h-96 w-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl select-none"
          style={{
            background:
              "radial-gradient(circle, rgba(238, 242, 255, 0.55) 0%, rgba(241, 245, 249, 0.3) 55%, transparent 78%)",
          }}
        />

        {messages.length === 0 ? (
          /* Welcome State di tengah atas */
          <motion.div
            key="chat-empty-hero"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 text-center"
          >
            <div className="flex max-w-xl flex-col items-center gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <Sparkles className="size-5" strokeWidth={1.5} aria-hidden />
              </div>
              <h2 className="text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">
                <span className="text-slate-400">Halo {firstName}, </span>
                <span className="text-slate-900">siap tingkatkan kariermu?</span>
              </h2>
              <p className="max-w-md text-xs leading-relaxed text-text-secondary">
                Pilih salah satu topik cepat di panel kiri atau tulis pertanyaan karier Anda
                langsung di bawah ini.
              </p>
            </div>
          </motion.div>
        ) : (
          /* Rich Thread Percakapan Aktif */
          <div className="relative z-10 min-h-0 flex-1 overflow-y-auto px-6 py-5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
            <div className="flex flex-col gap-5">
              {messages.map((msg) =>
                msg.role === "user" ? (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="ml-auto flex max-w-[78%] flex-col items-end gap-1"
                  >
                    <div className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
                      <span className="font-medium">{displayName}</span>
                      <span className="font-mono tabular-nums">{msg.timeLabel}</span>
                    </div>
                    <div className="rounded-2xl rounded-tr-sm border border-blue-100 bg-[#EFF6FF] px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line text-slate-900">
                      {msg.content}
                    </div>
                  </motion.div>
                ) : msg.isError ? (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="flex items-start gap-3"
                  >
                    <div
                      aria-hidden
                      className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-600"
                    >
                      <AlertTriangle className="size-3.5" strokeWidth={1.75} />
                    </div>

                    <div className="flex min-w-0 max-w-[82%] flex-col gap-1.5">
                      <div className="flex items-center gap-2 text-[11px] text-rose-700">
                        <span className="font-medium">Asisten AI tidak dapat merespons</span>
                        <span className="font-sans tabular-nums text-rose-500">
                          {msg.timeLabel} WIB
                        </span>
                      </div>
                      <div
                        role="alert"
                        className="rounded-2xl rounded-tl-sm border border-rose-200/80 bg-rose-50/75 px-4 py-3 text-sm leading-relaxed text-rose-900"
                      >
                        {msg.content}
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="flex items-start gap-3"
                  >
                    <div
                      aria-hidden
                      className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#1D4ED8]/10 text-[#1D4ED8]"
                    >
                      <Sparkles className="size-3.5" strokeWidth={1.5} />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Asisten AI
                      </span>

                      {/* Formatting Terstruktur (paragraf pembuka + poin bold lead-in) */}
                      {msg.intro && msg.points && msg.points.length > 0 ? (
                        <div className="flex flex-col gap-2.5 text-sm leading-relaxed text-foreground">
                          <p>{msg.intro}</p>
                          <ul className="flex list-disc flex-col gap-1.5 pl-5">
                            {msg.points.map((point) => (
                              <li key={point.lead}>
                                <strong className="font-semibold text-slate-900">
                                  {point.lead}:
                                </strong>{" "}
                                <span className="text-slate-700">{point.body}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <p className="text-sm leading-relaxed whitespace-pre-line text-foreground">
                          {msg.content}
                        </p>
                      )}

                      {/* Baris Aksi di Bawah Balasan AI */}
                      <div className="flex items-center gap-3 pt-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => void handleCopy(msg.content)}
                        >
                          <Copy data-icon="inline-start" strokeWidth={1.5} />
                          Salin
                        </Button>
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {msg.timeLabel} WIB
                        </span>
                      </div>
                    </div>
                  </motion.div>
                ),
              )}

              {chatMutation.isPending ? (
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <div
                    aria-hidden
                    className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#1D4ED8]/10 text-[#1D4ED8]"
                  >
                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.5} />
                  </div>
                  <span>Asisten AI sedang menyusun jawaban…</span>
                </div>
              ) : null}
              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        {/* Fixed Bottom BorderGlow Composer — max-w-2xl menempel rapi di tepi bawah kartu */}
        <div className="relative z-10 shrink-0 px-6 pt-2 pb-5">
          <div className="mx-auto w-full max-w-2xl">
            <BorderGlow disabled={isQuotaExhausted} className="w-full">
              <div className="flex flex-col">
                <Textarea
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={isQuotaExhausted || chatMutation.isPending}
                  placeholder={
                    isQuotaExhausted
                      ? "Kuota harian Asisten AI habis — direset otomatis pukul 00:00 WIB."
                      : "Tulis pertanyaan karier Anda…"
                  }
                  aria-label="Pesan untuk Asisten Karier AI"
                  className="max-h-[120px] min-h-[42px] resize-none border-0 bg-transparent px-4 pt-3 pb-1.5 shadow-none ring-0 outline-none focus:ring-0 focus:outline-none focus-visible:ring-0 focus-visible:outline-none"
                />

                <div className="flex items-center justify-between gap-3 px-4 pt-1 pb-2.5">
                  <span className="text-[11px] text-muted-foreground">
                    Enter kirim • Shift+Enter baris baru
                  </span>
                  <Button
                    type="button"
                    variant="ai"
                    size="sm"
                    disabled={
                      isQuotaExhausted || chatMutation.isPending || draft.trim().length === 0
                    }
                    onClick={() => handleSend()}
                  >
                    <Send data-icon="inline-start" strokeWidth={1.5} />
                    Kirim
                  </Button>
                </div>
              </div>
            </BorderGlow>
          </div>
        </div>
      </section>
    </div>
  );
}
