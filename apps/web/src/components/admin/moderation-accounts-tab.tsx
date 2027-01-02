import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Calendar,
  CheckCircle2,
  RotateCcw,
  Search,
  ShieldAlert,
  User,
  UserX,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import {
  Badge,
  Button,
  ConfirmDialog,
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  cn,
} from "@bridge/ui";
import {
  disableUserAccountApi,
  enableUserAccountApi,
  fetchModeratedAccountsApi,
} from "@/lib/api/admin-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore, type MockModeratedAccount } from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

const disableAccountSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, "Alasan penonaktifan wajib diisi minimal 10 karakter agar tercatat di log audit."),
});

type DisableAccountValues = z.infer<typeof disableAccountSchema>;
type RoleFilter = "all" | "seeker" | "employer";
type AccountStatusFilter = "all" | "active" | "disabled";

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function ModerationAccountsTab() {
  const queryClient = useQueryClient();
  const authUser = useAuthStore((s) => s.user);
  const storeAccounts = useMockStore((s) => s.moderatedAccounts);
  const actorName = authUser?.email || "admin_op_01";

  const { data } = useQuery({
    queryKey: ["admin", "moderation", "accounts"],
    queryFn: fetchModeratedAccountsApi,
  });

  const accounts = useMemo(
    () => (IS_MOCK_MODE ? storeAccounts : (data ?? [])),
    [storeAccounts, data],
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<AccountStatusFilter>("all");
  const [selectedId, setSelectedId] = useState<string>(accounts[0]?.id ?? "");
  const [confirmDisableOpen, setConfirmDisableOpen] = useState(false);
  const [recoveryNote, setRecoveryNote] = useState("");

  const disableForm = useForm<DisableAccountValues>({
    resolver: zodResolver(disableAccountSchema),
    defaultValues: { reason: "" },
  });

  const disableMutation = useMutation({
    mutationFn: disableUserAccountApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "moderation", "accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      toast.success("Akun dinonaktifkan", {
        description: "Sesi pengguna dicabut dan tindakan otomatis tercatat di Audit Log Sistem.",
      });
      setConfirmDisableOpen(false);
      disableForm.reset({ reason: "" });
    },
  });

  const enableMutation = useMutation({
    mutationFn: enableUserAccountApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "moderation", "accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      toast.success("Akun diaktifkan kembali", {
        description: "Pemulihan akun otomatis tercatat di Audit Log Sistem.",
      });
      setRecoveryNote("");
    },
  });

  const counts = useMemo(
    () => ({
      all: accounts.length,
      active: accounts.filter((a) => a.status === "active").length,
      disabled: accounts.filter((a) => a.status === "disabled").length,
    }),
    [accounts],
  );

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (roleFilter !== "all" && acc.role !== roleFilter) return false;
      if (statusFilter !== "all" && acc.status !== statusFilter) return false;
      if (q && !acc.name.toLowerCase().includes(q) && !acc.email.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [accounts, searchQuery, roleFilter, statusFilter]);

  const activeAccount: MockModeratedAccount | null = useMemo(() => {
    const found = filteredAccounts.find((a) => a.id === selectedId);
    return found ?? filteredAccounts[0] ?? null;
  }, [filteredAccounts, selectedId]);

  const handleSelectAccount = (acc: MockModeratedAccount) => {
    setSelectedId(acc.id);
    disableForm.reset({ reason: "" });
    setRecoveryNote("");
  };

  const handleRequestDisable = disableForm.handleSubmit(() => {
    setConfirmDisableOpen(true);
  });

  const handleConfirmDisable = () => {
    if (!activeAccount) return;
    disableMutation.mutate({
      userId: activeAccount.id,
      reason: disableForm.getValues("reason"),
      actor: actorName,
    });
  };

  return (
    <div className="flex w-full flex-col items-start gap-6 lg:flex-row">
      {/* PANEL KIRI — Daftar Akun */}
      <aside
        aria-label="Daftar akun pengguna"
        className="flex h-fit w-full shrink-0 flex-col self-start overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs lg:w-[340px] xl:w-[370px]"
      >
        <div className="flex shrink-0 flex-col gap-2.5 border-b border-slate-100 p-4">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400"
                strokeWidth={1.5}
                aria-hidden
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau email…"
                aria-label="Cari akun pengguna"
                className="h-8 pl-8 text-xs"
              />
            </div>

            <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v as RoleFilter)}>
              <SelectTrigger aria-label="Filter peran" className="h-8 w-[124px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">Semua</SelectItem>
                  <SelectItem value="seeker">Pelamar</SelectItem>
                  <SelectItem value="employer">Perusahaan</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: `Semua (${counts.all})` },
                { key: "active", label: `Aktif ${counts.active}` },
                { key: "disabled", label: `Dinonaktifkan ${counts.disabled}` },
              ] as const
            ).map((pill) => {
              const active = statusFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={cn(
                    "h-6 rounded-full px-2.5 text-[11px] font-medium tabular-nums transition-colors",
                    active
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900",
                  )}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-2">
          {filteredAccounts.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              Tidak ada akun yang cocok dengan filter ini.
            </div>
          ) : (
            <div className="space-y-1">
              {filteredAccounts.map((acc) => {
                const isSelected = activeAccount?.id === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => handleSelectAccount(acc)}
                    className={cn(
                      "relative flex w-full cursor-pointer items-start gap-3 rounded-xl border py-3 pr-3 pl-4 text-left transition-colors duration-150",
                      isSelected
                        ? "border-blue-200/80 bg-blue-50/60 shadow-[0_1px_2px_rgba(29,78,216,0.05)]"
                        : "border-transparent bg-transparent hover:border-slate-200/70 hover:bg-slate-50",
                    )}
                  >
                    {isSelected ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-3 bottom-3 left-1.5 w-[3px] rounded-full bg-blue-600"
                      />
                    ) : null}
                    <div
                      aria-hidden
                      className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700"
                    >
                      {getInitials(acc.name)}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex flex-col gap-0.5">
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {acc.name}
                        </span>
                        <span className="truncate font-sans text-[11px] text-slate-500">
                          {acc.email}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {acc.role === "employer" ? (
                          <Badge variant="info" size="sm">
                            <Building2 /> Perusahaan
                          </Badge>
                        ) : (
                          <Badge variant="neutral" size="sm">
                            <User /> Pelamar
                          </Badge>
                        )}
                        {acc.status === "active" ? (
                          <Badge variant="success" size="sm">
                            <CheckCircle2 /> Aktif
                          </Badge>
                        ) : (
                          <Badge variant="destructive" size="sm">
                            <XCircle /> Dinonaktifkan
                          </Badge>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* PANEL KANAN — Inspektor Akun */}
      <section
        aria-label="Inspektor akun pengguna"
        className="flex h-fit min-w-0 flex-1 flex-col self-start overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs"
      >
        {activeAccount ? (
          <>
            {/* Header */}
            <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 px-6 py-5">
              <div
                aria-hidden
                className="flex size-12 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-700"
              >
                {getInitials(activeAccount.name)}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold tracking-tight text-slate-900">
                    {activeAccount.name}
                  </h2>
                  {activeAccount.role === "employer" ? (
                    <Badge variant="info" size="sm">
                      <Building2 /> Perusahaan
                    </Badge>
                  ) : (
                    <Badge variant="neutral" size="sm">
                      <User /> Pelamar
                    </Badge>
                  )}
                  {activeAccount.status === "active" ? (
                    <Badge variant="success" size="sm">
                      <CheckCircle2 /> Aktif
                    </Badge>
                  ) : (
                    <Badge variant="destructive" size="sm">
                      <XCircle /> Dinonaktifkan
                    </Badge>
                  )}
                </div>
                <span className="font-mono text-xs text-slate-600">{activeAccount.email}</span>
              </div>
            </div>

            {/* Body + Zona Keputusan mengalir alami sesuai tinggi konten */}
            <div className="p-6">
              <div className="flex flex-col gap-6">
                <div className="grid grid-cols-1 gap-4 border-b border-slate-100 pb-4 sm:grid-cols-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-slate-500">
                      Tanggal Bergabung
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-sans text-sm font-semibold text-slate-900 tabular-nums">
                      <Calendar className="size-3.5 text-slate-400" strokeWidth={1.5} aria-hidden />
                      {activeAccount.joinedDateLabel ?? (IS_MOCK_MODE ? "12 Des 2026" : "—")}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-slate-500">Status Sesi</span>
                    <span className="text-sm font-semibold text-slate-900">
                      {activeAccount.status === "active"
                        ? "Aktif di platform"
                        : "Sesi dicabut Admin"}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-slate-500">Total Laporan</span>
                    <span className="font-sans text-sm font-semibold text-slate-900 tabular-nums">
                      {activeAccount.reportsCount !== undefined
                        ? `${activeAccount.reportsCount} laporan`
                        : activeAccount.note.includes("2 laporan")
                          ? "2 laporan"
                          : activeAccount.status === "disabled"
                            ? "3 laporan"
                            : "0 laporan"}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="size-4 text-slate-600" strokeWidth={1.5} aria-hidden />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Catatan &amp; Indikator Pelaporan Terakhir
                    </h3>
                  </div>
                  <div className="rounded-r-xl border-l-2 border-slate-300 bg-slate-50/80 p-4 text-xs leading-relaxed text-slate-700">
                    {activeAccount.note}
                  </div>
                </div>

                {/* Zona Keputusan Inline (langsung menyatu setelah blok informasi) */}
                <div className="border-t border-slate-100 pt-5">
                  {activeAccount.status === "active" ? (
                    <form onSubmit={handleRequestDisable} className="flex flex-col gap-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="mod-acc-reason" className="text-xs font-semibold">
                          Alasan Penonaktifan (wajib minimal 10 karakter)
                        </Label>
                        <Textarea
                          id="mod-acc-reason"
                          rows={2}
                          {...disableForm.register("reason")}
                          placeholder="Tuliskan alasan penonaktifan akun secara jelas untuk dicatat ke Audit Log..."
                          className="bg-white text-xs"
                        />
                        {disableForm.formState.errors.reason ? (
                          <p className="text-xs font-medium text-destructive-text">
                            {disableForm.formState.errors.reason.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500">
                          Penonaktifan segera mencabut sesi login aktif dan tercatat di Audit Log.
                        </span>
                        <Button
                          type="submit"
                          variant="destructive"
                          size="sm"
                          disabled={disableMutation.isPending}
                        >
                          <UserX data-icon="inline-start" strokeWidth={1.5} />
                          Nonaktifkan Akun
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="mod-acc-recover" className="text-xs font-semibold">
                          Catatan Pemulihan (opsional)
                        </Label>
                        <Textarea
                          id="mod-acc-recover"
                          rows={2}
                          value={recoveryNote}
                          onChange={(e) => setRecoveryNote(e.target.value)}
                          placeholder="Contoh: Pengguna telah menyelesaikan klarifikasi dan verifikasi..."
                          className="bg-white text-xs"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500">
                          Pengaktifan kembali otomatis tercatat ke Audit Log Sistem.
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={enableMutation.isPending}
                          onClick={() =>
                            enableMutation.mutate({
                              userId: activeAccount.id,
                              note: recoveryNote,
                              actor: actorName,
                            })
                          }
                        >
                          <RotateCcw data-icon="inline-start" strokeWidth={1.5} />
                          Aktifkan Kembali
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-500">
            Pilih akun di panel sebelah kiri untuk meninjau detail dan mengambil keputusan.
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmDisableOpen}
        onOpenChange={setConfirmDisableOpen}
        title={`Nonaktifkan akun ${activeAccount?.name ?? ""}?`}
        description={`Sesi aktif untuk ${activeAccount?.email ?? ""} akan dicabut segera dan tindakan ini dicatat ke Audit Log Sistem.`}
        confirmLabel="Ya, Nonaktifkan Akun"
        cancelLabel="Batal"
        tone="destructive"
        loading={disableMutation.isPending}
        onConfirm={handleConfirmDisable}
      />
    </div>
  );
}
