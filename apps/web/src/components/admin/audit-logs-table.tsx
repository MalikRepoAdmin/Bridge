import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@bridge/ui";
import type { AgentActionState, MockAgentAuditEntry } from "@/mocks/mockStore";

export function AgentStateEnumBadge({ state }: { state: AgentActionState | "RECORDED" }) {
  switch (state) {
    case "RECORDED":
      return <Badge variant="neutral" mono>RECORDED</Badge>;
    case "PENDING_APPROVAL":
      return (
        <Badge variant="warning" mono>
          <AlertTriangle />
          PENDING_APPROVAL
        </Badge>
      );
    case "EDIT_AND_APPROVED":
      return (
        <Badge variant="info" mono>
          <CheckCircle2 />
          EDIT_AND_APPROVED
        </Badge>
      );
    case "APPROVED":
      return (
        <Badge variant="success" mono>
          <CheckCircle2 />
          APPROVED
        </Badge>
      );
    case "REJECTED":
      return (
        <Badge variant="destructive" mono>
          <XCircle />
          REJECTED
        </Badge>
      );
    case "FAILED":
      return (
        <Badge variant="destructive" mono>
          <XCircle />
          FAILED
        </Badge>
      );
  }
}

function inferEntityType(entry: MockAgentAuditEntry): string {
  if (entry.entityType) return entry.entityType;
  if (entry.entityId.startsWith("app_")) return "application";
  if (entry.entityId.startsWith("clm_")) return "claim";
  if (entry.entityId.startsWith("cv_")) return "cv";
  if (entry.entityId.startsWith("job_")) return "job";
  if (entry.entityId.startsWith("cmp_")) return "company";
  return "entity";
}

function formatAuditTime(entry: MockAgentAuditEntry): string {
  if (entry.timeLabel) return entry.timeLabel;
  const date = new Date(entry.timestamp);
  if (Number.isNaN(date.getTime())) return entry.timestamp.slice(11, 19) || "09:42:00";
  return date.toTimeString().slice(0, 8);
}

const features = tableFeatures({});
const columnHelper = createColumnHelper<typeof features, MockAgentAuditEntry>();

const columns = columnHelper.columns([
  columnHelper.accessor((row) => formatAuditTime(row), {
    id: "time",
    header: "Waktu",
    cell: (info) => (
      <span className="font-mono text-xs text-muted-foreground tabular-nums">
        {info.getValue()}
      </span>
    ),
  }),
  columnHelper.accessor("actor", {
    header: "Aktor",
    cell: (info) => (
      <span className="font-mono text-xs font-medium text-foreground">{info.getValue()}</span>
    ),
  }),
  columnHelper.accessor("toolName", {
    header: "Aksi",
    cell: (info) => (
      <span className="font-mono text-xs font-medium text-foreground">{info.getValue()}</span>
    ),
  }),
  columnHelper.accessor((row) => `${inferEntityType(row)} / ${row.entityId}`, {
    id: "entity",
    header: "Entitas",
    cell: (info) => (
      <span className="font-mono text-xs text-text-secondary">{info.getValue()}</span>
    ),
  }),
  columnHelper.accessor("state", {
    header: "Status",
    cell: (info) => <AgentStateEnumBadge state={info.getValue()} />,
  }),
]);

interface AuditLogsTableProps {
  logs: MockAgentAuditEntry[];
}

export function AuditLogsTable({ logs }: AuditLogsTableProps) {
  const table = useTable({
    features,
    columns,
    data: logs,
  });

  if (logs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-slate-50/70 px-4 py-8 text-center text-xs text-muted-foreground">
        Tidak ada catatan audit pada filter status ini.
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        {table.getHeaderGroups().map((headerGroup) => (
          <TableRow key={headerGroup.id} className="hover:bg-transparent">
            {headerGroup.headers.map((header) => (
              <TableHead
                key={header.id}
                className="px-3 text-xs font-medium text-muted-foreground"
              >
                {header.isPlaceholder ? null : <table.FlexRender header={header} />}
              </TableHead>
            ))}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => (
          <TableRow
            key={row.id}
            title={row.original.summary}
            className="hover:bg-slate-50/70"
          >
            {row.getAllCells().map((cell) => (
              <TableCell key={cell.id} className="px-3 py-3">
                <table.FlexRender cell={cell} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
