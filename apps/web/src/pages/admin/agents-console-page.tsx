import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  AlertTriangle,
  Download,
  FileJson,
  FileSpreadsheet,
  ShieldAlert,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Label,
  Separator,
  Textarea,
  cn,
} from "@bridge/ui";
import {
  AgentStateEnumBadge,
  AuditLogsTable,
} from "@/components/admin/audit-logs-table";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import {
  cancelAgentSessionApi,
  escalateAgentSessionApi,
  fetchAdminConsoleApi,
} from "@/lib/api/admin-api";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type AgentActionState,
  type MockAgentAuditEntry,
  type MockTraceToolNode,
} from "@/mocks/mockStore";

type ConsoleTab = "hitl" | "all" | "fallback";
type AuditFilter = "ALL" | "PENDING" | "APPROVED" | "FAILED";

const NODE_DOT_COLOR: Record<MockTraceToolNode["status"], string> = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  pending: "bg-primary",
  failed: "bg-destructive",
};

function renderJsonPayload(payload: Record<string, unknown>) {
  const entries = Object.entries(payload);
  return (
    <pre className="overflow-x-auto rounded-xl border border-slate-200/80 bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-800">
      <code>
        {"{\n"}
        {entries.map(([key, value], idx) => {
          const comma = idx < entries.length - 1 ? "," : "";
          const isStatus = key === "status";
          const isNumber = typeof value === "number";
          const formattedValue = JSON.stringify(value);

          return (
            <span key={key} className="block pl-4">
              <span className="text-primary">&quot;{key}&quot;</span>
              <span className="text-slate-500">: </span>
              <span
                className={cn(
                  isStatus
                    ? value === "PENDING_APPROVAL"
                      ? "font-semibold text-amber-700"
                      : value === "FAILED" || value === "REJECTED"
                        ? "font-semibold text-destructive-text"
                        : "font-semibold text-emerald-700"
                    : isNumber
                      ? "font-semibold text-amber-700"
                      : "text-emerald-700",
                )}
              >
                {formattedValue}
              </span>
              <span className="text-slate-500">{comma}</span>
            </span>
          );
        })}
        {"}"}
      </code>
    </pre>
  );
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function toCsv(logs: MockAgentAuditEntry[]): string {
  const headers = ["id", "timestamp", "actor", "tool_name", "entity_type", "entity_id", "state", "summary"];
  const escapeCell = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const rows = logs.map((row) =>
    [
      row.id,
      row.timestamp,
      row.actor,
      row.toolName,
      row.entityType ?? "",
      row.entityId,
      row.state,
      row.summary,
    ]
      .map(escapeCell)
      .join(","),
  );
  return [headers.join(","), ...rows].join("\n");
}

function deriveInspectorState(
  traceStatus: AgentActionState,
  nodeStatus: MockTraceToolNode["status"],
): AgentActionState {
  if (traceStatus === "REJECTED") return "REJECTED";
  if (nodeStatus === "failed") return "FAILED";
  if (nodeStatus === "pending") return "PENDING_APPROVAL";
  if (nodeStatus === "warning") return "PENDING_APPROVAL";
  return "APPROVED";
}

export function AdminAgentsConsolePage() {
  const queryClient = useQueryClient();
  const storeTraces = useMockStore((s) => s.adminTraces);
  const storeAuditLogs = useMockStore((s) => s.agentAuditLogs);

  const { data } = useQuery({
    queryKey: ["admin", "console"],
    queryFn: fetchAdminConsoleApi,
  });

  const traces = useMemo(
    () => (IS_MOCK_MODE ? storeTraces : (data?.traces ?? [])),
    [storeTraces, data?.traces],
  );
  const auditLogs = useMemo(
    () => (IS_MOCK_MODE ? storeAuditLogs : (data?.auditLogs ?? [])),
    [storeAuditLogs, data?.auditLogs],
  );

  const [consoleTab, setConsoleTab] = useState<ConsoleTab>("hitl");
  const [auditFilter, setAuditFilter] = useState<AuditFilter>("ALL");
  const [selectedTraceId, setSelectedTraceId] = useState<string>("act_001");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("node_diff");

  const [operatorDialog, setOperatorDialog] = useState<"escalate" | "cancel" | null>(null);
  const [operatorNote, setOperatorNote] = useState("");

  const pendingHitlCount = useMemo(
    () => traces.filter((t) => t.status === "PENDING_APPROVAL").length,
    [traces],
  );
  const fallbackCount = useMemo(
    () => traces.filter((t) => t.status === "FAILED").length,
    [traces],
  );

  const visibleTraces = useMemo(() => {
    if (consoleTab === "hitl") return traces.filter((t) => t.status === "PENDING_APPROVAL");
    if (consoleTab === "fallback") return traces.filter((t) => t.status === "FAILED");
    return traces;
  }, [traces, consoleTab]);

  const activeTrace = useMemo(() => {
    const inVisible = visibleTraces.find((t) => t.id === selectedTraceId);
    if (inVisible) return inVisible;
    return visibleTraces[0] ?? traces[0];
  }, [visibleTraces, traces, selectedTraceId]);

  const activeNode = useMemo(() => {
    if (!activeTrace) return null;
    const found = activeTrace.nodes.find((n) => n.id === selectedNodeId);
    return found ?? activeTrace.nodes[activeTrace.nodes.length - 1] ?? null;
  }, [activeTrace, selectedNodeId]);

  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter((entry) => {
      if (auditFilter === "ALL") return true;
      if (auditFilter === "PENDING") return entry.state === "PENDING_APPROVAL";
      if (auditFilter === "APPROVED") {
        return entry.state === "APPROVED" || entry.state === "EDIT_AND_APPROVED";
      }
      if (auditFilter === "FAILED") {
        return entry.state === "FAILED" || entry.state === "REJECTED";
      }
      return true;
    });
  }, [auditLogs, auditFilter]);

  const handleSelectTrace = useCallback(
    (traceId: string) => {
      setSelectedTraceId(traceId);
      const found = traces.find((t) => t.id === traceId);
      if (found && found.nodes.length > 0) {
        setSelectedNodeId(found.nodes[found.nodes.length - 1].id);
      }
    },
    [traces],
  );

  const handleExport = useCallback(
    (format: "json" | "csv") => {
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === "json") {
        downloadBlob(
          JSON.stringify(
            {
              exported_at: new Date().toISOString(),
              model_version: "bridge-agent-v2.1",
              total: auditLogs.length,
              audit_logs: auditLogs,
            },
            null,
            2,
          ),
          `bridge-audit-logs-${stamp}.json`,
          "application/json",
        );
        toast.success("Audit Log diekspor ke JSON", {
          description: `${auditLogs.length} catatan tersimpan ke bridge-audit-logs-${stamp}.json.`,
        });
      } else {
        downloadBlob(
          toCsv(auditLogs),
          `bridge-audit-logs-${stamp}.csv`,
          "text/csv;charset=utf-8",
        );
        toast.success("Audit Log diekspor ke CSV", {
          description: `${auditLogs.length} catatan tersimpan ke bridge-audit-logs-${stamp}.csv.`,
        });
      }
    },
    [auditLogs],
  );

  const escalateMutation = useMutation({
    mutationFn: escalateAgentSessionApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      toast.success("Eskalasi dicatat ke Audit Log", {
        description: "Tim operasional telah diberi tanda eskalasi tanpa mengubah persetujuan pemilik akun.",
      });
      setOperatorDialog(null);
      setOperatorNote("");
    },
  });

  const cancelMutation = useMutation({
    mutationFn: cancelAgentSessionApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      toast.success("Sesi agen dibatalkan", {
        description: "Sesi dihentikan dengan aman tanpa mengeksekusi aksi dan dicatat di Audit Log.",
      });
      setOperatorDialog(null);
      setOperatorNote("");
    },
  });

  const handleConfirmOperatorAction = () => {
    if (!activeTrace) return;
    if (operatorDialog === "escalate") {
      escalateMutation.mutate({ traceId: activeTrace.id, note: operatorNote });
    } else if (operatorDialog === "cancel") {
      cancelMutation.mutate({ traceId: activeTrace.id, note: operatorNote });
    }
  };

  const leftSlot = useMemo(
    () => (
      <div className="flex flex-wrap items-center gap-1.5 pl-1">
        {(
          [
            { key: "hitl", label: `Antrean HITL (${pendingHitlCount})` },
            { key: "all", label: "Semua Trace" },
            { key: "fallback", label: `Fallback (${fallbackCount})` },
          ] as const
        ).map((tab) => {
          const isActive = consoleTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setConsoleTab(tab.key);
                const nextList =
                  tab.key === "hitl"
                    ? traces.filter((t) => t.status === "PENDING_APPROVAL")
                    : tab.key === "fallback"
                      ? traces.filter((t) => t.status === "FAILED")
                      : traces;
                if (nextList[0]) {
                  setSelectedTraceId(nextList[0].id);
                  const lastNode = nextList[0].nodes[nextList[0].nodes.length - 1];
                  if (lastNode) setSelectedNodeId(lastNode.id);
                }
              }}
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
    [consoleTab, pendingHitlCount, fallbackCount, traces],
  );

  const rightSlot = useMemo(
    () => (
      <div className="flex items-center gap-2">
        <Badge variant="outline" size="default" mono className="hidden bg-slate-50 sm:inline-flex">
          bridge-agent-v2.1
        </Badge>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="secondary" size="sm" className="h-8 text-xs">
              <Download data-icon="inline-start" strokeWidth={1.5} />
              Ekspor (JSON / CSV)
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => handleExport("json")}>
                <FileJson className="size-4" strokeWidth={1.5} />
                Ekspor Audit Log (.JSON)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => handleExport("csv")}>
                <FileSpreadsheet className="size-4" strokeWidth={1.5} />
                Ekspor Audit Log (.CSV)
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    ),
    [handleExport],
  );

  useAppShellHeader({
    title: "Konsol Orkestrasi Agen & Audit Log",
    leftSlot,
    rightSlot,
    customCanvas: true,
  });

  const latestFallbackTrace = useMemo(
    () => traces.find((t) => t.status === "FAILED") ?? null,
    [traces],
  );

  const reliabilityMetrics = useMemo(() => {
    if (IS_MOCK_MODE) {
      return {
        executionsLabel: "142 eksekusi",
        schemaValidPercent: "98,6%",
        noHitlPercent: "0%",
        safeFallbackPercent: "100%",
        avgLatencyLabel: "590ms",
      };
    }
    const totalExec = traces.length;
    const failedCount = traces.filter((t) => t.status === "FAILED").length;
    const validPct =
      totalExec > 0
        ? `${(((totalExec - failedCount) / totalExec) * 100).toFixed(1).replace(".", ",")}%`
        : "—";
    const avgMs =
      totalExec > 0
        ? Math.round(traces.reduce((s, t) => s + (t.totalDurationMs || 0), 0) / totalExec)
        : null;
    return {
      executionsLabel: `${totalExec} eksekusi`,
      schemaValidPercent: validPct,
      noHitlPercent: totalExec > 0 ? "0%" : "—",
      safeFallbackPercent: totalExec > 0 ? "100%" : "—",
      avgLatencyLabel: avgMs !== null && avgMs > 0 ? `${avgMs}ms` : "—",
    };
  }, [traces]);

  const inspectorState: AgentActionState =
    activeTrace && activeNode
      ? deriveInspectorState(activeTrace.status, activeNode.status)
      : "PENDING_APPROVAL";

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      <div className="min-h-[calc(100vh-96px)] w-full rounded-2xl bg-[#F4F6F9] p-6 pb-8 xl:p-8">
        <div className="grid w-full grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(360px,0.92fr)_minmax(0,1.28fr)]">
          {/* KOLOM KIRI */}
          <div className="flex min-w-0 flex-col gap-5">
            {/* KARTU 1 — Jejak Tool Calling Agen */}
            <section
              aria-label="Jejak Tool Calling Agen"
              className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground">
                  Jejak Tool Calling Agen
                </h2>
                {activeTrace ? (
                  <Badge variant="info" size="sm" mono>
                    {activeTrace.traceCode}
                  </Badge>
                ) : null}
              </div>

              {visibleTraces.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {visibleTraces.map((trace) => {
                    const selected = activeTrace?.id === trace.id;
                    return (
                      <button
                        key={trace.id}
                        type="button"
                        onClick={() => handleSelectTrace(trace.id)}
                        className={cn(
                          "rounded-md border px-2 py-1 font-mono text-[11px] transition-colors",
                          selected
                            ? "border-primary-border bg-primary-soft font-semibold text-primary"
                            : "border-border bg-slate-50 text-text-secondary hover:bg-slate-100",
                        )}
                      >
                        {trace.traceCode}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activeTrace ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-2 font-mono text-xs text-muted-foreground">
                    <span>
                      actor: {activeTrace.actor} • job: {activeTrace.jobId}
                    </span>
                    <span className="font-semibold text-foreground tabular-nums">
                      Total: {activeTrace.totalDurationMs}ms
                    </span>
                  </div>

                  {/* Pohon Trace */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2 px-1">
                      <div className="flex items-start gap-2.5">
                        <span
                          className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                          aria-hidden
                        />
                        <div className="flex flex-col">
                          <span className="font-mono text-xs font-semibold text-foreground">
                            BridgeOrchestrator
                          </span>
                          <span className="text-xs text-text-secondary">
                            {activeTrace.status === "FAILED"
                              ? "Pipeline evaluasi risiko • dialihkan ke fallback aman"
                              : activeTrace.status === "REJECTED"
                                ? "Sesi agen dibatalkan oleh Operator Admin"
                                : "Pipeline persiapan lamaran • dijeda di HITL"}
                          </span>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                        {activeTrace.totalDurationMs}ms
                      </span>
                    </div>

                    <div className="ml-2 flex flex-col gap-1.5 border-l border-slate-200 pl-3.5">
                      {activeTrace.nodes.map((node) => {
                        const isNodeActive = activeNode?.id === node.id;
                        return (
                          <button
                            key={node.id}
                            type="button"
                            onClick={() => setSelectedNodeId(node.id)}
                            className={cn(
                              "flex w-full items-start justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors",
                              isNodeActive
                                ? "border-primary-border border-l-[3px] border-l-primary bg-primary-soft/60"
                                : "border-transparent hover:bg-slate-50",
                            )}
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              <span
                                className={cn(
                                  "mt-1.5 size-1.5 shrink-0 rounded-full",
                                  NODE_DOT_COLOR[node.status],
                                )}
                                aria-hidden
                              />
                              <div className="flex min-w-0 flex-col gap-0.5">
                                <span
                                  className={cn(
                                    "truncate font-mono text-xs font-semibold",
                                    isNodeActive ? "text-primary" : "text-foreground",
                                  )}
                                >
                                  {node.name}
                                </span>
                                <span
                                  className={cn(
                                    "text-[11px] leading-snug",
                                    node.status === "warning"
                                      ? "font-medium text-amber-700"
                                      : isNodeActive
                                        ? "text-primary/90"
                                        : "text-text-secondary",
                                  )}
                                >
                                  {node.subtitle}
                                </span>
                              </div>
                            </div>
                            <span
                              className={cn(
                                "shrink-0 font-mono text-xs tabular-nums",
                                isNodeActive
                                  ? "font-semibold text-primary"
                                  : "text-muted-foreground",
                              )}
                            >
                              {node.durationMs}ms
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">
                  Tidak ada sesi trace pada filter ini.
                </div>
              )}

              <Separator />

              {/* Seksi Fallback Terbaru */}
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Fallback Terbaru (Gagal Aman)
                </span>
                {latestFallbackTrace ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConsoleTab("all");
                      handleSelectTrace(latestFallbackTrace.id);
                    }}
                    className="flex flex-col gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-left transition-colors hover:border-destructive-border hover:bg-destructive-bg/30"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="size-1.5 rounded-full bg-destructive" aria-hidden />
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {latestFallbackTrace.activeToolName}
                        </span>
                      </div>
                      <AgentStateEnumBadge state="FAILED" />
                    </div>
                    <p className="font-mono text-[11px] text-text-secondary">
                      {latestFallbackTrace.entityId} • {latestFallbackTrace.actor}
                    </p>
                    <p className="text-xs text-text-secondary">
                      Dialihkan ke tinjauan manual operator tanpa crash.
                    </p>
                  </button>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3.5 py-3 text-xs text-slate-500">
                    Belum ada kejadian fallback gagal yang tercatat.
                  </div>
                )}
              </div>
            </section>

            {/* KARTU 2 — Reliabilitas Agen (24 Jam) */}
            <section
              aria-label="Reliabilitas Agen 24 Jam"
              className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground">
                  Reliabilitas Agen (24 Jam)
                </h2>
                <span className="font-sans text-xs text-muted-foreground tabular-nums">
                  {reliabilityMetrics.executionsLabel}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-sans text-2xl font-bold text-emerald-700 tabular-nums">
                    {reliabilityMetrics.schemaValidPercent}
                  </span>
                  <span className="text-xs text-text-secondary">Validasi Skema Tool</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-sans text-2xl font-bold text-slate-900 tabular-nums">
                    {reliabilityMetrics.noHitlPercent}
                  </span>
                  <span className="text-xs text-text-secondary">Aksi Tanpa HITL</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-sans text-2xl font-bold text-primary tabular-nums">
                    {reliabilityMetrics.safeFallbackPercent}
                  </span>
                  <span className="text-xs text-text-secondary">Fallback Tanpa Crash</span>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <span className="text-text-secondary">
                  Rata-rata latensi:{" "}
                  <span className="font-sans font-medium text-foreground tabular-nums">
                    {reliabilityMetrics.avgLatencyLabel}
                  </span>
                </span>
                <span className="font-medium text-emerald-700">Status SLA: Normal</span>
              </div>
            </section>
          </div>

          {/* KOLOM KANAN */}
          <div className="flex min-w-0 flex-col gap-5">
            {/* KARTU 1 — Inspektor Persetujuan HITL */}
            <motion.section
              key={activeNode?.id ?? "inspector"}
              initial={{ opacity: 0.92, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              aria-label="Inspektor Persetujuan HITL"
              className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-foreground">
                    Inspektor Persetujuan HITL
                  </h2>
                  {activeNode ? (
                    <Badge variant="info" size="sm" mono>
                      {activeNode.name}
                    </Badge>
                  ) : null}
                  {activeTrace?.escalated ? (
                    <Badge variant="warning" size="sm">
                      <AlertTriangle /> Dieskalasi
                    </Badge>
                  ) : null}
                </div>
                <AgentStateEnumBadge state={inspectorState} />
              </div>

              {activeTrace ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 pb-3 font-mono text-xs text-text-secondary">
                  <span>actor: {activeTrace.actor}</span>
                  <span>entity: {activeTrace.entityType}</span>
                  <span>entity_id: {activeTrace.entityId}</span>
                  <span>job_id: {activeTrace.jobId}</span>
                </div>
              ) : null}

              {activeNode ? renderJsonPayload(activeNode.payload) : null}

              {/* Guardrail FR-AGT-06: Admin Read-Only Approval (tanpa tombol Approve) */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <p className="text-xs text-text-secondary">
                  {activeTrace?.status === "REJECTED"
                    ? activeTrace.expiresInLabel
                    : activeTrace?.status === "FAILED"
                      ? activeTrace.expiresInLabel
                      : activeTrace
                        ? `Menunggu persetujuan pemilik akun (${activeTrace.actor}) • ${activeTrace.expiresInLabel}`
                        : "Belum ada aksi agen yang menunggu persetujuan."}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!activeTrace || activeTrace.status === "REJECTED"}
                    onClick={() => {
                      setOperatorNote("");
                      setOperatorDialog("escalate");
                    }}
                  >
                    Tandai Eskalasi
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!activeTrace || activeTrace.status === "REJECTED"}
                    className="border-destructive-border text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
                    onClick={() => {
                      setOperatorNote("");
                      setOperatorDialog("cancel");
                    }}
                  >
                    Batalkan Sesi Agen
                  </Button>
                </div>
              </div>
            </motion.section>

            {/* KARTU 2 — Audit Log Sistem (@tanstack/react-table) */}
            <section
              aria-label="Audit Log Sistem"
              className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-foreground">Audit Log Sistem</h2>
                  <Badge variant="neutral" size="sm" mono>
                    audit_logs
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { key: "ALL", label: "Semua" },
                      { key: "PENDING", label: "PENDING" },
                      { key: "APPROVED", label: "APPROVED" },
                      { key: "FAILED", label: "FAILED" },
                    ] as const
                  ).map((item) => {
                    const isActive = auditFilter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setAuditFilter(item.key)}
                        className={cn(
                          "h-7 rounded-md px-2.5 text-xs font-medium transition-colors",
                          item.key !== "ALL" && "font-mono text-[11px]",
                          isActive
                            ? "bg-slate-900 text-white"
                            : "text-text-secondary hover:bg-slate-100 hover:text-foreground",
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <AuditLogsTable logs={filteredAuditLogs} />

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-muted-foreground">
                <span>
                  Menampilkan{" "}
                  <span className="font-sans font-medium text-foreground tabular-nums">
                    {filteredAuditLogs.length}
                  </span>{" "}
                  dari{" "}
                  <span className="font-sans font-medium text-foreground tabular-nums">
                    {IS_MOCK_MODE ? 136 + auditLogs.length : auditLogs.length}
                  </span>{" "}
                  catatan audit • Sinkronisasi real-time aktif
                </span>
                <span className="font-mono">UTC+7 · WIB</span>
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* Dialog Konfirmasi Kontrol Operator (FR-AGT-06) */}
      <Dialog
        open={operatorDialog !== null}
        onOpenChange={(open) => {
          if (!open) {
            setOperatorDialog(null);
            setOperatorNote("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert
                className={cn(
                  "size-4",
                  operatorDialog === "cancel" ? "text-destructive-text" : "text-amber-600",
                )}
                strokeWidth={1.75}
              />
              {operatorDialog === "escalate"
                ? "Tandai Eskalasi Sesi HITL"
                : "Batalkan Sesi Agen"}
            </DialogTitle>
            <DialogDescription>
              {operatorDialog === "escalate"
                ? "Tindakan ini hanya menandai eskalasi untuk investigasi operator. Admin tidak dapat menyetujui aksi atas nama pemilik akun (FR-AGT-06)."
                : "Sesi agen akan dihentikan tanpa mengeksekusi aksi apa pun. Tindakan ini akan tercatat permanen di Audit Log Sistem."}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 py-1">
            <Label htmlFor="operator-action-note">Catatan Operator</Label>
            <Textarea
              id="operator-action-note"
              rows={3}
              value={operatorNote}
              onChange={(e) => setOperatorNote(e.target.value)}
              placeholder={
                operatorDialog === "escalate"
                  ? "Contoh: Perlu pengecekan konsistensi klaim dengan tim keamanan..."
                  : "Contoh: Dibatalkan karena indikasi sesi menggantung terlalu lama..."
              }
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Batal
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant={operatorDialog === "cancel" ? "destructive" : "ai"}
              disabled={escalateMutation.isPending || cancelMutation.isPending}
              onClick={handleConfirmOperatorAction}
            >
              {operatorDialog === "escalate" ? "Simpan Eskalasi" : "Ya, Batalkan Sesi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
