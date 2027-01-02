import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  CheckCircle2,
  FileEdit,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@bridge/ui";
import type { RecruitmentAnalyticsJobRow } from "@/lib/api/employer-api";

type SortColumn = "applicantsCount" | "averageScore" | "avgProcessDays";
type SortDir = "desc" | "asc";

function JobStatusBadge({ status }: { status: RecruitmentAnalyticsJobRow["status"] }) {
  if (status === "open") {
    return (
      <Badge variant="success" size="sm">
        <CheckCircle2 /> Terbuka
      </Badge>
    );
  }
  if (status === "draft") {
    return (
      <Badge variant="neutral" size="sm">
        <FileEdit /> Draf
      </Badge>
    );
  }
  return (
    <Badge variant="warning" size="sm">
      <Archive /> Ditutup
    </Badge>
  );
}

function formatDecimalId(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

const features = tableFeatures({});
const columnHelper = createColumnHelper<typeof features, RecruitmentAnalyticsJobRow>();

interface AnalyticsJobsTableProps {
  rows: RecruitmentAnalyticsJobRow[];
}

export function AnalyticsJobsTable({ rows }: AnalyticsJobsTableProps) {
  const [sortBy, setSortBy] = useState<SortColumn>("applicantsCount");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const toggleSort = useCallback((col: SortColumn) => {
    setSortBy((current) => {
      if (current === col) {
        setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
        return current;
      }
      setSortDir("desc");
      return col;
    });
  }, []);

  const sortedRows = useMemo(() => {
    return [...rows].sort((a, b) => {
      const av = a[sortBy] ?? -1;
      const bv = b[sortBy] ?? -1;
      return sortDir === "desc" ? bv - av : av - bv;
    });
  }, [rows, sortBy, sortDir]);

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("title", {
          header: "Lowongan",
          cell: (info) => {
            const row = info.row.original;
            return (
              <div className="flex flex-col gap-0.5 py-0.5">
                <span className="text-sm font-semibold text-slate-900">{row.title}</span>
                <span className="text-xs text-slate-600">
                  {row.location} • {row.jobTypeLabel}
                </span>
              </div>
            );
          },
        }),
        columnHelper.accessor("status", {
          header: "Status",
          cell: (info) => <JobStatusBadge status={info.getValue()} />,
        }),
        columnHelper.accessor("applicantsCount", {
          header: () => (
            <button
              type="button"
              onClick={() => toggleSort("applicantsCount")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Pelamar
              {sortBy === "applicantsCount" ? (
                sortDir === "desc" ? (
                  <ArrowDown className="size-3.5" strokeWidth={1.5} />
                ) : (
                  <ArrowUp className="size-3.5" strokeWidth={1.5} />
                )
              ) : (
                <ArrowUpDown className="size-3.5 text-slate-400" strokeWidth={1.5} />
              )}
            </button>
          ),
          cell: (info) => (
            <span className="font-sans text-sm font-semibold text-slate-900 tabular-nums">
              {info.getValue()}
            </span>
          ),
        }),
        columnHelper.accessor("averageScore", {
          header: () => (
            <button
              type="button"
              onClick={() => toggleSort("averageScore")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Rata-rata Skor
              {sortBy === "averageScore" ? (
                sortDir === "desc" ? (
                  <ArrowDown className="size-3.5" strokeWidth={1.5} />
                ) : (
                  <ArrowUp className="size-3.5" strokeWidth={1.5} />
                )
              ) : (
                <ArrowUpDown className="size-3.5 text-slate-400" strokeWidth={1.5} />
              )}
            </button>
          ),
          cell: (info) => {
            const val = info.getValue();
            if (val === null) {
              return (
                <Badge variant="neutral" size="sm">
                  <Archive /> Belum dinilai
                </Badge>
              );
            }
            return (
              <span className="font-sans text-sm font-semibold text-slate-900 tabular-nums">
                {formatDecimalId(val)}
                <span className="text-xs font-normal text-slate-500"> /100</span>
              </span>
            );
          },
        }),
        columnHelper.accessor("avgProcessDays", {
          header: () => (
            <button
              type="button"
              onClick={() => toggleSort("avgProcessDays")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Rata-rata Proses
              {sortBy === "avgProcessDays" ? (
                sortDir === "desc" ? (
                  <ArrowDown className="size-3.5" strokeWidth={1.5} />
                ) : (
                  <ArrowUp className="size-3.5" strokeWidth={1.5} />
                )
              ) : (
                <ArrowUpDown className="size-3.5 text-slate-400" strokeWidth={1.5} />
              )}
            </button>
          ),
          cell: (info) => {
            const val = info.getValue();
            if (val === null) {
              return <span className="text-xs text-slate-500">—</span>;
            }
            return (
              <span className="font-sans text-sm font-medium text-slate-700 tabular-nums">
                {formatDecimalId(val)} hari
              </span>
            );
          },
        }),
        columnHelper.display({
          id: "actions",
          header: "Aksi",
          cell: (info) => (
            <Button asChild variant="secondary" size="sm" className="h-8 text-xs">
              <Link to={`/hr/candidates?jobId=${encodeURIComponent(info.row.original.jobId)}`}>
                Lihat Kandidat
                <ArrowUpRight data-icon="inline-end" strokeWidth={1.5} />
              </Link>
            </Button>
          ),
        }),
      ]),
    [sortBy, sortDir, toggleSort],
  );

  const table = useTable({
    features,
    columns,
    data: sortedRows,
  });

  if (sortedRows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs text-slate-600">
        Tidak ada lowongan yang cocok dengan filter dan pencarian saat ini.
      </div>
    );
  }

  return (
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
                <TableCell key={cell.id} className="px-3 py-3.5 whitespace-nowrap">
                  <table.FlexRender cell={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
