import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { cn } from "@bridge/ui";
import { HrCompanyIdentityChip } from "@/components/employer/hr-company-identity-chip";
import { MarketSkillsTab } from "@/components/employer/market-skills-tab";
import { RecruitmentAnalyticsTab } from "@/components/employer/recruitment-analytics-tab";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";

type AnalyticsSubTab = "recruitment" | "market-skills";

const SUB_TABS: Array<{ key: AnalyticsSubTab; label: string }> = [
  { key: "recruitment", label: "Ringkasan Rekrutmen" },
  { key: "market-skills", label: "Skill Pasar" },
];

export function EmployerAnalyticsPage() {
  const [activeTab, setActiveTab] = useState<AnalyticsSubTab>("recruitment");

  const leftSlot = useMemo(
    () => (
      <div className="flex items-center gap-1.5">
        {SUB_TABS.map((tab) => {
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

  const rightSlot = useMemo(() => <HrCompanyIdentityChip />, []);

  useAppShellHeader({
    title: "Analitik Rekrutmen",
    leftSlot,
    rightSlot,
    customCanvas: true,
  });

  return (
    <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
      <div className="flex w-full flex-col overflow-hidden rounded-2xl bg-[#F4F6F9] lg:h-[calc(100vh-96px)]">
        <div className="min-h-0 flex-1 overflow-y-auto p-5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === "recruitment" ? <RecruitmentAnalyticsTab /> : <MarketSkillsTab />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
