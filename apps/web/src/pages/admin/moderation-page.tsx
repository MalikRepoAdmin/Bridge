import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, cn } from "@bridge/ui";
import { ModerationAccountsTab } from "@/components/admin/moderation-accounts-tab";
import { ModerationJobsTab } from "@/components/admin/moderation-jobs-tab";
import { SkillCatalogTab } from "@/components/admin/skill-catalog-tab";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";

type ModerationSubTab = "jobs" | "accounts" | "skills";

const SUB_TABS: Array<{ key: ModerationSubTab; label: string }> = [
  { key: "jobs", label: "Lowongan Berisiko" },
  { key: "accounts", label: "Moderasi Akun" },
  { key: "skills", label: "Katalog Skill" },
];

export function AdminModerationPage() {
  const [activeTab, setActiveTab] = useState<ModerationSubTab>("jobs");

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

  const rightSlot = useMemo(
    () => (
      <div className="flex items-center gap-2">
        <Badge variant="neutral" size="default" className="hidden sm:inline-flex">
          <ShieldCheck strokeWidth={1.5} />
          Admin Moderasi
        </Badge>
        <Button asChild variant="secondary" size="sm" className="h-8 text-xs">
          <Link to="/admin/console">
            Lihat Audit Log
            <ArrowUpRight data-icon="inline-end" strokeWidth={1.5} />
          </Link>
        </Button>
      </div>
    ),
    [],
  );

  useAppShellHeader({
    title: "Moderasi & Katalog",
    leftSlot,
    rightSlot,
    customCanvas: true,
  });

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      <div className="flex w-full flex-col overflow-hidden rounded-2xl bg-[#F4F6F9] lg:h-[calc(100vh-96px)]">
        <div className="min-h-0 flex-1 overflow-y-auto p-6 pb-8 xl:p-8 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
          {activeTab === "jobs" ? <ModerationJobsTab /> : null}
          {activeTab === "accounts" ? <ModerationAccountsTab /> : null}
          {activeTab === "skills" ? <SkillCatalogTab /> : null}
        </div>
      </div>
    </div>
  );
}
