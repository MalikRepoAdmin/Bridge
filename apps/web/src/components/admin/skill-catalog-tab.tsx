import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  CheckCircle2,
  Cloud,
  Code2,
  Database,
  Layers,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Power,
  Search,
  XCircle,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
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
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from "@bridge/ui";
import {
  createCatalogSkillApi,
  fetchCatalogSkillsApi,
  updateCatalogSkillApi,
} from "@/lib/api/admin-api";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type CatalogSkillCategory,
  type MockCatalogSkill,
} from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

const SKILL_CATEGORIES: CatalogSkillCategory[] = [
  "Backend",
  "Frontend",
  "Data & AI",
  "Cloud & DevOps",
  "Produk & Desain",
  "Soft Skill",
];

const quickAddSchema = z.object({
  name: z.string().trim().min(2, "Nama skill minimal 2 karakter."),
  category: z.enum([
    "Backend",
    "Frontend",
    "Data & AI",
    "Cloud & DevOps",
    "Produk & Desain",
    "Soft Skill",
  ]),
});

const editSkillSchema = quickAddSchema.extend({
  active: z.boolean(),
});

type QuickAddValues = z.infer<typeof quickAddSchema>;
type EditSkillValues = z.infer<typeof editSkillSchema>;
type CategoryFilter = "all" | CatalogSkillCategory;

function SkillCategoryBadge({ category }: { category: CatalogSkillCategory }) {
  switch (category) {
    case "Backend":
      return (
        <Badge variant="info" size="sm">
          <Database /> Backend
        </Badge>
      );
    case "Frontend":
      return (
        <Badge variant="success" size="sm">
          <Code2 /> Frontend
        </Badge>
      );
    case "Cloud & DevOps":
      return (
        <Badge variant="warning" size="sm">
          <Cloud /> Cloud &amp; DevOps
        </Badge>
      );
    case "Data & AI":
      return (
        <Badge variant="neutral" size="sm">
          <Layers /> Data &amp; AI
        </Badge>
      );
    case "Produk & Desain":
      return (
        <Badge variant="info" size="sm">
          <Palette /> Produk &amp; Desain
        </Badge>
      );
    case "Soft Skill":
      return (
        <Badge variant="neutral" size="sm">
          <MessageSquare /> Soft Skill
        </Badge>
      );
  }
}

const features = tableFeatures({});
const columnHelper = createColumnHelper<typeof features, MockCatalogSkill>();

export function SkillCatalogTab() {
  const queryClient = useQueryClient();
  const authUser = useAuthStore((s) => s.user);
  const storeSkills = useMockStore((s) => s.catalogSkills);
  const actorName = authUser?.email || "admin_op_01";

  const { data } = useQuery({
    queryKey: ["admin", "moderation", "skills"],
    queryFn: fetchCatalogSkillsApi,
  });

  const skills = useMemo(
    () => (IS_MOCK_MODE ? storeSkills : (data ?? [])),
    [storeSkills, data],
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [editingSkill, setEditingSkill] = useState<MockCatalogSkill | null>(null);

  const quickAddForm = useForm<QuickAddValues>({
    resolver: zodResolver(quickAddSchema),
    defaultValues: { name: "", category: "Backend" },
  });

  const editForm = useForm<EditSkillValues>({
    resolver: zodResolver(editSkillSchema),
    defaultValues: { name: "", category: "Backend", active: true },
  });

  const quickCategory = useWatch({ control: quickAddForm.control, name: "category" });
  const editCategory = useWatch({ control: editForm.control, name: "category" });
  const editActive = useWatch({ control: editForm.control, name: "active" });

  const createMutation = useMutation({
    mutationFn: createCatalogSkillApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "moderation", "skills"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      toast.success("Skill ditambahkan ke katalog", {
        description: "Perubahan katalog otomatis tercatat di Audit Log Sistem.",
      });
      quickAddForm.reset({ name: "", category: quickCategory });
    },
  });

  const updateMutation = useMutation({
    mutationFn: updateCatalogSkillApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "moderation", "skills"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      toast.success("Skill diperbarui", {
        description: "Perubahan katalog otomatis tercatat di Audit Log Sistem.",
      });
      setEditingSkill(null);
    },
  });

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { all: skills.length };
    for (const cat of SKILL_CATEGORIES) {
      map[cat] = skills.filter((s) => s.category === cat).length;
    }
    return map;
  }, [skills]);

  const filteredSkills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return skills.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [skills, searchQuery, categoryFilter]);

  const openEditModal = useCallback(
    (skill: MockCatalogSkill) => {
      setEditingSkill(skill);
      editForm.reset({ name: skill.name, category: skill.category, active: skill.active });
    },
    [editForm],
  );

  const handleToggleActive = useCallback(
    (skill: MockCatalogSkill) => {
      updateMutation.mutate({
        skillId: skill.id,
        name: skill.name,
        category: skill.category,
        active: !skill.active,
        actor: actorName,
      });
    },
    [actorName, updateMutation],
  );

  const handleQuickAddSubmit = quickAddForm.handleSubmit((values) => {
    const normalized = values.name.trim().toLowerCase();
    const isDuplicate = skills.some((s) => s.name.trim().toLowerCase() === normalized);
    if (isDuplicate) {
      quickAddForm.setError("name", {
        type: "manual",
        message: "Nama skill sudah terdaftar di katalog",
      });
      return;
    }
    createMutation.mutate({
      name: values.name,
      category: values.category,
      actor: actorName,
    });
  });

  const handleEditSubmit = editForm.handleSubmit((values) => {
    if (!editingSkill) return;
    const normalized = values.name.trim().toLowerCase();
    const isDuplicate = skills.some(
      (s) => s.name.trim().toLowerCase() === normalized && s.id !== editingSkill.id,
    );
    if (isDuplicate) {
      editForm.setError("name", {
        type: "manual",
        message: "Nama skill sudah terdaftar di katalog",
      });
      return;
    }
    updateMutation.mutate({
      skillId: editingSkill.id,
      name: values.name,
      category: values.category,
      active: values.active,
      actor: actorName,
    });
  });

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("name", {
          header: "Nama Skill",
          cell: (info) => (
            <span className="text-sm font-semibold text-slate-900">{info.getValue()}</span>
          ),
        }),
        columnHelper.accessor("category", {
          header: "Kategori",
          cell: (info) => <SkillCategoryBadge category={info.getValue()} />,
        }),
        columnHelper.accessor("active", {
          header: "Status",
          cell: (info) =>
            info.getValue() ? (
              <Badge variant="success" size="sm">
                <CheckCircle2 /> Aktif
              </Badge>
            ) : (
              <Badge variant="neutral" size="sm">
                <XCircle /> Nonaktif
              </Badge>
            ),
        }),
        columnHelper.accessor("updatedLabel", {
          header: "Diperbarui",
          cell: (info) => (
            <span className="font-sans text-xs text-slate-600 tabular-nums">{info.getValue()}</span>
          ),
        }),
        columnHelper.display({
          id: "actions",
          header: "Aksi",
          cell: (info) => {
            const row = info.row.original;
            return (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    aria-label={`Menu aksi untuk ${row.name}`}
                  >
                    <MoreHorizontal className="size-4" strokeWidth={1.5} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuGroup>
                    <DropdownMenuItem onSelect={() => openEditModal(row)}>
                      <Pencil className="size-3.5" strokeWidth={1.5} />
                      Edit Skill
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => handleToggleActive(row)}>
                      <Power className="size-3.5" strokeWidth={1.5} />
                      {row.active ? "Nonaktifkan" : "Aktifkan"}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            );
          },
        }),
      ]),
    [handleToggleActive, openEditModal],
  );

  const table = useTable({
    features,
    columns,
    data: filteredSkills,
  });

  return (
    <div className="flex w-full flex-col items-start gap-6 lg:flex-row">
      {/* PANEL KIRI — Filter Kategori Vertikal & Form Quick-Add Inline */}
      <aside
        aria-label="Filter kategori dan tambah skill cepat"
        className="flex h-fit w-full shrink-0 flex-col self-start overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs lg:w-[300px] xl:w-[320px]"
      >
        <div className="p-4">
          <span className="mb-2 block px-2 text-xs font-semibold text-slate-900">
            Kategori Keterampilan
          </span>
          <div className="flex flex-col gap-0.5">
            {(["all", ...SKILL_CATEGORIES] as const).map((cat) => {
              const active = categoryFilter === cat;
              const label = cat === "all" ? "Semua Kategori" : cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                    active
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-slate-100 hover:text-slate-900",
                  )}
                >
                  <span className="truncate">{label}</span>
                  <span
                    className={cn(
                      "font-sans text-xs tabular-nums",
                      active ? "text-slate-200" : "text-slate-500",
                    )}
                  >
                    {categoryCounts[cat] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Form Quick-Add Skill Inline */}
        <form
          onSubmit={handleQuickAddSubmit}
          className="flex shrink-0 flex-col gap-3 border-t border-slate-100 bg-slate-50/50 p-5"
        >
          <div className="flex flex-col gap-0.5">
            <h3 className="text-sm font-semibold text-slate-900">Tambah Skill Cepat</h3>
            <p className="text-[11px] text-slate-500">
              Nama skill bersifat unik (case-insensitive) di seluruh platform.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quick-skill-name" className="text-xs">
              Nama Skill
            </Label>
            <Input
              id="quick-skill-name"
              {...quickAddForm.register("name")}
              placeholder="Contoh: GraphQL, Redis"
              className="h-9 bg-white text-xs"
            />
            {quickAddForm.formState.errors.name ? (
              <p className="text-xs font-medium text-destructive-text">
                {quickAddForm.formState.errors.name.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quick-skill-cat" className="text-xs">
              Kategori
            </Label>
            <Select
              value={quickCategory}
              onValueChange={(v) =>
                quickAddForm.setValue("category", v as CatalogSkillCategory, {
                  shouldValidate: true,
                })
              }
            >
              <SelectTrigger id="quick-skill-cat" className="h-9 bg-white text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {SKILL_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="submit"
            variant="default"
            size="sm"
            className="w-full"
            disabled={createMutation.isPending}
          >
            <Plus data-icon="inline-start" strokeWidth={1.5} />
            {createMutation.isPending ? "Menambahkan…" : "Tambah Skill"}
          </Button>
        </form>
      </aside>

      {/* PANEL KANAN — Tabel Direktori */}
      <section
        aria-label="Direktori katalog keterampilan"
        className="flex h-fit min-w-0 flex-1 flex-col self-start overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400"
              strokeWidth={1.5}
              aria-hidden
            />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama skill di direktori…"
              aria-label="Cari nama skill di direktori"
              className="h-8 pl-8 text-xs"
            />
          </div>

          <span className="text-xs font-medium text-slate-500 tabular-nums">
            Menampilkan {filteredSkills.length} dari {skills.length} skill
          </span>
        </div>

        <div className="p-4">
          {filteredSkills.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center text-xs text-slate-600">
              Tidak ada skill yang cocok dengan pencarian dan kategori saat ini.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id} className="hover:bg-transparent">
                      {headerGroup.headers.map((header) => (
                        <TableHead
                          key={header.id}
                          className="px-3 text-xs font-semibold whitespace-nowrap text-slate-600"
                        >
                          {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id} className="hover:bg-slate-50/70">
                      {row.getAllCells().map((cell) => (
                        <TableCell key={cell.id} className="px-3 py-3 whitespace-nowrap">
                          <table.FlexRender cell={cell} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </section>

      {/* Dialog Edit Skill */}
      <Dialog open={editingSkill !== null} onOpenChange={(open) => !open && setEditingSkill(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Skill Katalog</DialogTitle>
            <DialogDescription>
              Perubahan nama, kategori, atau status aktif akan tercatat otomatis ke Audit Log
              Sistem.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEditSubmit} className="flex flex-col gap-4 py-1">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-skill-name">Nama Skill</Label>
              <Input id="edit-skill-name" {...editForm.register("name")} />
              {editForm.formState.errors.name ? (
                <p className="text-xs font-medium text-destructive-text">
                  {editForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-skill-category">Kategori</Label>
              <Select
                value={editCategory}
                onValueChange={(v) =>
                  editForm.setValue("category", v as CatalogSkillCategory, {
                    shouldValidate: true,
                  })
                }
              >
                <SelectTrigger id="edit-skill-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {SKILL_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
              <div className="flex flex-col">
                <Label htmlFor="edit-skill-active" className="text-xs font-semibold">
                  Status Aktif
                </Label>
                <span className="text-[11px] text-slate-600">
                  Skill nonaktif tidak ditampilkan pada pilihan baru.
                </span>
              </div>
              <Switch
                id="edit-skill-active"
                checked={editActive}
                onCheckedChange={(checked) => editForm.setValue("active", checked)}
              />
            </div>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="secondary">
                  Batal
                </Button>
              </DialogClose>
              <Button type="submit" variant="default" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? "Menyimpan…" : "Simpan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
