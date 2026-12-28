import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Archive,
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  Info,
  Link2,
  Pencil,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  AsyncTaskStatus,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Label,
  Progress,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Skeleton,
  StatusDot,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type AsyncTaskState,
} from "@bridge/ui";

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 py-8 md:grid-cols-[220px_1fr] md:gap-8">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

const SWATCHES = [
  ["Kanvas", "#F8FAFC"],
  ["Kartu", "#FFFFFF"],
  ["Border", "#E2E8F0"],
  ["Teks utama", "#0F172A"],
  ["Teks sekunder", "#475569"],
  ["Teks muted", "#64748B"],
  ["Brand AI", "#1D4ED8"],
  ["Brand AI Hover", "#1E40AF"],
  ["Sukses", "#059669"],
  ["Peringatan", "#D97706"],
  ["Bahaya", "#DC2626"],
] as const;

const TASKS: AsyncTaskState[] = ["pending", "processing", "success", "failed"];

export function DesignSystemPreview() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [progress, setProgress] = useState(64);

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <header className="flex items-center gap-3">
        <img src="/bridge-logo-mark.png" alt="Logo Bridge" className="size-9 rounded-md" />
        <div>
          <h1 className="text-[22px] leading-7 font-semibold">Bridge Design System</h1>
          <p className="text-sm text-text-secondary">
            Pratinjau komponen dasar [T-UI-01] — halaman sementara.
          </p>
        </div>
      </header>

      <div className="mt-8 divide-y divide-border border-y border-border">
        <Section title="Warna" hint="Token DESIGN.md → CSS variables.">
          <ul className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            {SWATCHES.map(([name, hex]) => (
              <li key={name} className="flex items-center gap-2.5">
                <span
                  className="size-7 shrink-0 rounded-md border border-border"
                  style={{ background: hex }}
                />
                <span className="text-xs leading-4">
                  <span className="block font-medium">{name}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{hex}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          title="Tipografi"
          hint="Plus Jakarta Sans untuk UI; JetBrains Mono khusus angka skor, ID teknis, trace, dan JSON."
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <p className="text-[28px] leading-[34px] font-bold">
                Display — Skor kecocokan <span className="font-mono">88%</span>
              </p>
              <p className="text-[22px] leading-7 font-semibold">H1 — Tinjau paket lamaran</p>
              <p className="text-base leading-[22px] font-semibold">H2 — Judul kartu dan modal</p>
              <p className="text-sm text-text-secondary">
                Body — Paragraf, deskripsi lowongan, dan alasan audit dalam Bahasa Indonesia natural.
              </p>
              <p className="text-xs font-medium text-muted-foreground">
                Caption — Label form, metadata, dan helper text
              </p>
            </div>
            <div className="rounded-md border border-border bg-muted px-3 py-2.5 font-mono text-xs text-foreground">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>id: usr_deco_01</span>
                <span>fit_score: 88%</span>
                <span>risk: 12/100</span>
                <span>state: PENDING_APPROVAL</span>
              </div>
              <pre className="mt-1.5 overflow-x-auto text-[11px] text-text-secondary">
                {`{ "trace": "verify_cv_claims", "entity_id": "app_deco_101", "status": "APPROVED" }`}
              </pre>
            </div>
          </div>
        </Section>

        <Section title="Button" hint="Deep Cobalt (#1D4ED8) khusus AI/HITL; slate gelap untuk aksi biasa.">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="ai">
              <Sparkles data-icon="inline-start" /> Siapkan Paket Lamaran
            </Button>
            <Button>Simpan Keputusan</Button>
            <Button variant="secondary">Sekunder</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Tandai &amp; Lewati</Button>
            <Button disabled>Disabled</Button>
            <Button size="sm" variant="secondary">
              Kecil
            </Button>
            <Button variant="link">Tautan</Button>
          </div>
        </Section>

        <Section title="Form" hint="Input, Textarea, Label, Select, Switch.">
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="nama">Nama lengkap</Label>
              <Input id="nama" placeholder="Deco Akbar" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" aria-invalid defaultValue="deco@" />
              <p className="text-xs text-destructive-text">Format email tidak valid.</p>
            </div>
            <div className="grid gap-1.5">
              <Label>Status lamaran</Label>
              <Select defaultValue="screening">
                <SelectTrigger>
                  <SelectValue placeholder="Pilih status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="submitted">Terkirim</SelectItem>
                    <SelectItem value="screening">Screening</SelectItem>
                    <SelectItem value="interview">Wawancara</SelectItem>
                    <SelectItem value="accepted">Diterima</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-3 self-end pb-2">
              <Switch id="searchable" defaultChecked />
              <Label htmlFor="searchable" className="text-sm text-foreground">
                Profil dapat dicari HR
              </Label>
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="cover">Surat lamaran</Label>
              <Textarea id="cover" placeholder="Tulis ringkasan singkat…" />
            </div>
          </div>
        </Section>

        <Section
          title="Badge &amp; status"
          hint="2 pola semantik: ikon halus + label, dan icon-only untuk baris tabel padat."
        >
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-muted-foreground">
                Semantic dengan ikon halus
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success">
                  <BadgeCheck /> Terverifikasi
                </Badge>
                <Badge variant="destructive">
                  <XCircle /> Risiko Tinggi
                </Badge>
                <Badge variant="info">
                  <Link2 /> Tautan Bukti
                </Badge>
                <Badge variant="warning">
                  <AlertTriangle /> Perlu Bukti
                </Badge>
                <Badge variant="neutral">
                  <Archive /> Informasi Belum Tersedia
                </Badge>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-muted-foreground">
                Icon-only semantic (size=&quot;icon&quot; — untuk baris tabel padat)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="success" size="icon" aria-label="Disetujui">
                      <CheckCircle2 />
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>Disetujui / Terverifikasi</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="destructive" size="icon" aria-label="Ditolak">
                      <XCircle />
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>Ditolak / Risiko Tinggi</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="info" size="icon" aria-label="Aktif / Screening">
                      <Info />
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>Aktif / Screening</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="warning" size="icon" aria-label="Menunggu persetujuan">
                      <AlertTriangle />
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>Menunggu / Perlu Bukti</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="neutral" size="icon" aria-label="Diarsipkan">
                      <Archive />
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>Draft / Diarsipkan</TooltipContent>
                </Tooltip>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-muted-foreground">
                Enum state machine (JetBrains Mono — khusus Control Tower)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success" mono>
                  <CheckCircle2 /> APPROVED
                </Badge>
                <Badge variant="warning" mono>
                  <AlertTriangle /> PENDING_APPROVAL
                </Badge>
                <Badge variant="destructive" mono>
                  <XCircle /> REJECTED
                </Badge>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-sm text-text-secondary">
              <span className="inline-flex items-center gap-2">
                <StatusDot tone="success" /> Aktif
              </span>
              <span className="inline-flex items-center gap-2">
                <StatusDot tone="warning" /> Menunggu
              </span>
              <span className="inline-flex items-center gap-2">
                <StatusDot tone="danger" /> Berisiko
              </span>
              <span className="inline-flex items-center gap-2">
                <StatusDot tone="brand" pulse /> Agen berjalan
              </span>
            </div>
          </div>
        </Section>

        <Section title="AsyncTaskStatus" hint="pending / processing / success / failed.">
          <div className="flex flex-wrap items-center gap-6">
            {TASKS.map((s) => (
              <AsyncTaskStatus key={s} status={s} />
            ))}
          </div>
        </Section>

        <Section title="Progress &amp; Skeleton">
          <div className="flex max-w-md flex-col gap-4">
            <div className="flex items-center gap-3">
              <Progress value={progress} />
              <span className="font-mono text-xs text-text-secondary">{progress}%</span>
            </div>
            <div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setProgress((p) => (p >= 100 ? 0 : p + 18 > 100 ? 100 : p + 18))}
              >
                Tambah
              </Button>
            </div>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
        </Section>

        <Section title="Card" hint="Satu level permukaan; tanpa kartu di dalam kartu.">
          <Card className="max-w-md">
            <CardHeader>
              <CardTitle>Software Engineer (Backend)</CardTitle>
              <CardDescription>Google · Jakarta · Hybrid</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-text-secondary">
              Rp 14.000.000 – Rp 20.000.000 per bulan. Risiko lowongan rendah.
            </CardContent>
            <CardFooter className="justify-between">
              <Badge variant="success">
                <BadgeCheck /> Terverifikasi
              </Badge>
              <Button size="sm" variant="ai">
                Lihat detail
              </Button>
            </CardFooter>
          </Card>
        </Section>

        <Section title="Tabs">
          <Tabs defaultValue="bukti" className="max-w-lg">
            <TabsList>
              <TabsTrigger value="bukti">Perlu Bukti (1)</TabsTrigger>
              <TabsTrigger value="kosong">Bidang Kosong (2)</TabsTrigger>
              <TabsTrigger value="ok">Terverifikasi (2)</TabsTrigger>
            </TabsList>
            <TabsContent value="bukti" className="text-sm text-text-secondary">
              “Meningkatkan konversi checkout 40%” belum memiliki bukti pendukung.
            </TabsContent>
            <TabsContent value="kosong" className="text-sm text-text-secondary">
              Dua bidang profil masih kosong.
            </TabsContent>
            <TabsContent value="ok" className="text-sm text-text-secondary">
              Dua klaim telah terverifikasi.
            </TabsContent>
          </Tabs>
        </Section>

        <Section title="Table">
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Posisi</TableHead>
                  <TableHead>Perusahaan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Audit</TableHead>
                  <TableHead className="text-right">Kecocokan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-medium">Software Engineer (Backend)</TableCell>
                  <TableCell>Google</TableCell>
                  <TableCell>
                    <Badge variant="info">
                      <Info /> Screening
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant="success" size="icon" aria-label="Risiko rendah">
                      <CheckCircle2 />
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">88%</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-medium">Fullstack Developer</TableCell>
                  <TableCell>CV Karya Digital</TableCell>
                  <TableCell>
                    <Badge variant="neutral">
                      <Archive /> Draft
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant="destructive" size="icon" aria-label="Risiko tinggi">
                      <XCircle />
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">81%</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </Section>

        <Section title="Overlay" hint="Dialog, ConfirmDialog, DropdownMenu, Tooltip, Separator, Toast.">
          <div className="flex flex-wrap items-center gap-3">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="secondary">Buka dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Draf Permintaan Bukti</DialogTitle>
                  <DialogDescription>
                    Salin pesan ini dan kirim ke mentor atau HR terkait.
                  </DialogDescription>
                </DialogHeader>
                <Textarea defaultValue="Halo, mohon konfirmasi peningkatan konversi checkout 40% pada proyek tersebut." />
                <DialogFooter>
                  <Button variant="ai" onClick={() => toast.success("Draf disalin")}>
                    Salin draf
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Button variant="secondary" onClick={() => setConfirmOpen(true)}>
              Konfirmasi
            </Button>
            <ConfirmDialog
              open={confirmOpen}
              onOpenChange={setConfirmOpen}
              tone="ai"
              title="Approve &amp; Kirim lamaran?"
              description="Lamaran akan dikirim dan tercatat otomatis di riwayat audit."
              confirmLabel="Approve &amp; Kirim"
              onConfirm={() => {
                setConfirmOpen(false);
                toast.success("Lamaran dikirim");
              }}
            />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">
                  Aksi <ChevronDown data-icon="inline-end" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuGroup>
                  <DropdownMenuItem>
                    <Pencil /> Ubah
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem destructive>
                    <Trash2 /> Hapus
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Info">
                  <Info />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Dicatat otomatis di riwayat audit</TooltipContent>
            </Tooltip>

            <Separator orientation="vertical" className="h-6" />

            <Button variant="ghost" onClick={() => toast.error("Ekstraksi CV gagal")}>
              Toast
            </Button>
          </div>
        </Section>
      </div>
    </main>
  );
}
