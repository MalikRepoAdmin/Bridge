import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, Info, RotateCcw, Sparkles, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, cn } from "@bridge/ui";
import { CareerChatTab } from "@/components/assistant/career-chat-tab";
import { CvAnalysisTab } from "@/components/assistant/cv-analysis-tab";
import { InterviewPracticeTab } from "@/components/assistant/interview-practice-tab";
import { SkillGapTab } from "@/components/assistant/skill-gap-tab";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import { AI_DISCLAIMER_TEXT } from "@/lib/api/assistant-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

type AssistantTab = "skill-gap" | "cv-analysis" | "interview" | "chat";

const ASSISTANT_TABS: Array<{ key: AssistantTab; label: string }> = [
  { key: "skill-gap", label: "Skill Gap" },
  { key: "cv-analysis", label: "Analisis CV" },
  { key: "interview", label: "Latihan Wawancara" },
  { key: "chat", label: "Chat Karier" },
];

export function SeekerAssistantPage() {
  const mockQuota = useMockStore((s) => s.assistantQuota);
  const setAssistantQuotaRemaining = useMockStore((s) => s.setAssistantQuotaRemaining);

  const [activeTab, setActiveTab] = useState<AssistantTab>("skill-gap");
  const [liveQuota, setLiveQuota] = useState<{ limit: number; remaining: number; resetAtLabel: string }>({
    limit: 20,
    remaining: 0,
    resetAtLabel: "00:00 WIB",
  });

  const quota = IS_MOCK_MODE ? mockQuota : liveQuota;
  const isQuotaExhausted = IS_MOCK_MODE ? quota.remaining <= 0 : false;
  const isQuotaLow = IS_MOCK_MODE && quota.remaining > 0 && quota.remaining <= 3;

  // Sinkronkan kuota live bila komponen/API memperbarui state kuota
  void setLiveQuota;

  const leftSlot = useMemo(
    () => (
      <div className="flex items-center gap-1.5">
        {ASSISTANT_TABS.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "inline-flex h-8 items-center justify-center rounded-full px-3 text-[13px] leading-none font-medium whitespace-nowrap transition-colors",
                isActive
                  ? "bg-[#0F172A] text-white"
                  : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    ),
    [activeTab],
  );

  const rightSlot = useMemo(() => {
    const variant = isQuotaExhausted ? "destructive" : isQuotaLow ? "warning" : "info";
    return (
      <Badge variant={variant} className="font-sans tabular-nums">
        {isQuotaExhausted ? (
          <XCircle />
        ) : isQuotaLow ? (
          <AlertTriangle />
        ) : (
          <Sparkles />
        )}
        Kuota AI: {quota.remaining}/{quota.limit} hari ini
      </Badge>
    );
  }, [isQuotaExhausted, isQuotaLow, quota.remaining, quota.limit]);

  useAppShellHeader({
    title: "Asisten Karier",
    leftSlot,
    rightSlot,
    customCanvas: true,
  });

  const handleToggleMockQuota = () => {
    if (isQuotaExhausted) {
      setAssistantQuotaRemaining(quota.limit);
      toast.success(`Kuota AI direset (${quota.limit}/${quota.limit})`);
    } else {
      setAssistantQuotaRemaining(0);
      toast.warning("Simulasi 429 aktif", {
        description:
          "Kuota harian Asisten AI diset 0/20. Tab Skill Gap tetap dapat digunakan penuh.",
      });
    }
  };

  const isChatTab = activeTab === "chat";

  return (
    <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
      <div className="flex w-full flex-col overflow-hidden rounded-2xl bg-[#F4F6F9] lg:h-[calc(100vh-96px)]">
        {/* Header Tetap — Banner Penafian AI (FR-AST-06 & FR-AST-07) + Alert 429 */}
        <div className="flex shrink-0 flex-col gap-3 px-6 pt-5 pb-3 xl:px-8">
          <div
            role="note"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5"
          >
            <div className="flex items-center gap-2.5 text-xs text-text-secondary">
              <Info className="size-4 shrink-0 text-primary" strokeWidth={1.5} aria-hidden />
              <span>{AI_DISCLAIMER_TEXT}</span>
            </div>

            {IS_MOCK_MODE ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={handleToggleMockQuota}
              >
                {isQuotaExhausted ? (
                  <>
                    <RotateCcw data-icon="inline-start" strokeWidth={1.5} />
                    Reset Kuota ({quota.limit}/{quota.limit})
                  </>
                ) : (
                  "Simulasikan 429"
                )}
              </Button>
            ) : null}
          </div>

          {/* Banner Rate Limit 429 (NFR-USA-03) saat berada di tab AI */}
          {isQuotaExhausted && activeTab !== "skill-gap" ? (
            <div
              role="alert"
              className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-destructive-border bg-destructive-bg/70 px-4 py-3 text-xs"
            >
              <div className="flex items-start gap-2.5">
                <XCircle
                  className="mt-0.5 size-4 shrink-0 text-destructive-text"
                  strokeWidth={1.5}
                  aria-hidden
                />
                <div className="flex flex-col gap-0.5">
                  <span className="font-semibold text-destructive-text">
                    Kuota harian Asisten AI ({quota.limit} permintaan/hari) telah habis
                  </span>
                  <span className="text-foreground/85">
                    Kuota akan direset otomatis pukul {quota.resetAtLabel}. Anda tetap dapat
                    menggunakan tab <strong>Skill Gap</strong> karena analisis dilakukan berbasis
                    data profil tanpa AI.
                  </span>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setActiveTab("skill-gap")}
              >
                Buka Skill Gap
              </Button>
            </div>
          ) : null}
        </div>

        {/* Area Konten Tab */}
        {isChatTab ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 pt-2 pb-6 xl:px-8">
            <CareerChatTab isQuotaExhausted={isQuotaExhausted} />
          </div>
        ) : activeTab === "cv-analysis" ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-2 pb-6 lg:overflow-hidden xl:px-8">
            <CvAnalysisTab isQuotaExhausted={isQuotaExhausted} />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-2 pb-6 xl:px-8 xl:pb-8 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeTab === "skill-gap" ? <SkillGapTab /> : null}
                {activeTab === "interview" ? (
                  <InterviewPracticeTab isQuotaExhausted={isQuotaExhausted} />
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}
