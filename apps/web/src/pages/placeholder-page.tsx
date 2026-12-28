import { Info } from "lucide-react";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bridge/ui";
import { IS_MOCK_MODE } from "@/lib/env";

interface PlaceholderPageProps {
  title: string;
  description: string;
  stageLabel: string;
  mockSummary?: string;
}

export function PlaceholderPage({
  title,
  description,
  stageLabel,
  mockSummary,
}: PlaceholderPageProps) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] leading-7 font-semibold text-foreground">{title}</h2>
          <p className="mt-1 text-sm text-text-secondary">{description}</p>
        </div>
        <Badge variant="info">
          <Info /> {stageLabel}
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Fondasi halaman siap digunakan</CardTitle>
          <CardDescription>
            Route, AppShell, dan guard peran sudah aktif. Implementasi antarmuka fitur penuh akan
            dibangun pada tahap berikutnya.
          </CardDescription>
        </CardHeader>
        {mockSummary ? (
          <CardContent className="text-sm text-text-secondary">
            <span className="font-medium text-foreground">
              {IS_MOCK_MODE ? "Ringkasan Mock Store: " : "Sumber data: "}
            </span>
            {mockSummary}
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}
