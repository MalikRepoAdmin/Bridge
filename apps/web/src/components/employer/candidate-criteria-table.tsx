import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { useMemo } from "react";
import { Archive, BadgeCheck } from "lucide-react";
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from "@bridge/ui";
import type { MockCriterionScore } from "@/mocks/mockStore";

const features = tableFeatures({});
const columnHelper = createColumnHelper<typeof features, MockCriterionScore>();

const columns = columnHelper.columns([
  columnHelper.accessor("name", {
    header: "Kriteria",
    cell: (info) => {
      const row = info.row.original;
      return (
        <div className="flex flex-col gap-1 py-0.5">
          <span className="text-sm font-semibold text-foreground">{row.name}</span>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">Bobot {row.weight}%</span>
            {row.required ? (
              <Badge variant="info" size="sm">
                <BadgeCheck /> Wajib
              </Badge>
            ) : null}
          </div>
        </div>
      );
    },
  }),
  columnHelper.accessor("score", {
    header: "Skor",
    cell: (info) => {
      const score = info.getValue();
      if (score === null) {
        return (
          <div className="flex flex-col gap-1">
            <Badge variant="neutral" size="sm" className="w-fit">
              <Archive /> Informasi Belum Tersedia
            </Badge>
            <span className="text-[11px] text-muted-foreground">
              Bukan nilai 0 • tidak dipenalti
            </span>
          </div>
        );
      }

      const isStrong = score >= 80;
      const isMid = score >= 65 && score < 80;

      return (
        <div className="flex w-32 flex-col gap-1.5">
          <div className="flex items-baseline gap-0.5 font-mono tabular-nums">
            <span
              className={cn(
                "text-sm font-bold",
                isStrong
                  ? "text-emerald-700"
                  : isMid
                    ? "text-amber-700"
                    : "text-destructive-text",
              )}
            >
              {score}
            </span>
            <span className="text-xs text-muted-foreground">/100</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <div
              className={cn(
                "h-full w-full rounded-full transition-transform duration-300 ease-out",
                isStrong ? "bg-emerald-600" : isMid ? "bg-amber-500" : "bg-destructive",
              )}
              style={{ transform: `translateX(-${100 - Math.max(0, Math.min(100, score))}%)` }}
            />
          </div>
        </div>
      );
    },
  }),
  columnHelper.accessor("evaluation", {
    header: "Evaluasi & Kutipan CV",
    cell: (info) => {
      const row = info.row.original;
      return (
        <div className="flex flex-col gap-1.5 text-xs leading-relaxed">
          <p className="text-foreground/90">{row.evaluation}</p>
          {row.quote ? (
            <blockquote className="border-l-2 border-slate-300 pl-2.5 text-text-secondary italic">
              &ldquo;{row.quote}&rdquo;
            </blockquote>
          ) : null}
        </div>
      );
    },
  }),
]);

interface CandidateCriteriaTableProps {
  criteria: MockCriterionScore[];
  checkoutClaimVerified?: boolean;
}

export function CandidateCriteriaTable({
  criteria,
  checkoutClaimVerified = false,
}: CandidateCriteriaTableProps) {
  const resolvedData = useMemo(
    () =>
      criteria.map((row) => {
        if (row.isCheckoutClaimMetric && checkoutClaimVerified) {
          return {
            ...row,
            score: 85,
            evaluation:
              "Klaim peningkatan konversi checkout 40% telah dikonfirmasi langsung oleh referensi (Mas Bangkit).",
            quote: "Dikonfirmasi referensi — TokoKita E-Commerce (Terverifikasi)",
          };
        }
        return row;
      }),
    [criteria, checkoutClaimVerified],
  );

  const table = useTable({
    features,
    columns,
    data: resolvedData,
  });

  return (
    <Table>
      <TableHeader>
        {table.getHeaderGroups().map((headerGroup) => (
          <TableRow key={headerGroup.id} className="hover:bg-transparent">
            {headerGroup.headers.map((header) => (
              <TableHead key={header.id} className="px-3 text-xs font-semibold text-muted-foreground">
                {header.isPlaceholder ? null : <table.FlexRender header={header} />}
              </TableHead>
            ))}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => (
          <TableRow key={row.id} className="align-top hover:bg-slate-50/60">
            {row.getAllCells().map((cell) => (
              <TableCell key={cell.id} className="px-3 py-4 align-top">
                <table.FlexRender cell={cell} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
