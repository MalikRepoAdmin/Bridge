import { Building2 } from "lucide-react";
import { cn } from "@bridge/ui";
import type { DiscoveryJob } from "@/mocks/mockStore";

interface CompanyMarkProps {
  brand: DiscoveryJob["companyBrand"];
  size?: "sm" | "md";
  className?: string;
}

export function CompanyMark({ brand, size = "md", className }: CompanyMarkProps) {
  const boxClass = cn(
    "flex shrink-0 items-center justify-center rounded-xl border",
    size === "sm"
      ? "size-10 border-slate-200/80 bg-white"
      : "size-11 border-border bg-card",
    className,
  );

  if (brand === "google") {
    return (
      <div aria-hidden className={boxClass}>
        <svg viewBox="0 0 24 24" className="size-5">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
      </div>
    );
  }

  if (brand === "aws") {
    return (
      <div aria-hidden className={boxClass}>
        <svg viewBox="0 0 40 28" className="h-5 w-8">
          <text
            x="20"
            y="14"
            textAnchor="middle"
            fill="#0F172A"
            fontSize="12"
            fontWeight="700"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            aws
          </text>
          <path
            d="M7 19.5c4.5 3 12.5 3.6 20 0.8"
            fill="none"
            stroke="#FF9900"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M25.5 18.5l3.2 1.1-1.3 3"
            fill="none"
            stroke="#FF9900"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  if (brand === "nusantara") {
    return (
      <div aria-hidden className={boxClass}>
        <svg viewBox="0 0 28 28" className="size-5">
          <path
            d="M14 3.5L23 8.5V19.5L14 24.5L5 19.5V8.5L14 3.5Z"
            fill="#E0F2FE"
            stroke="#0284C7"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M14 14L23 8.5M14 14L5 8.5M14 14V24.5"
            stroke="#0F766E"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M17.5 16.5L21 14.5M21 14.5L20.5 18M21 14.5L17.5 14"
            fill="none"
            stroke="#0284C7"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  if (brand === "goto") {
    return (
      <div
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 font-sans text-xs font-bold tracking-tight text-emerald-700",
          size === "sm" ? "size-10" : "size-11",
          className,
        )}
      >
        goto
      </div>
    );
  }

  return (
    <div
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl border text-muted-foreground",
        size === "sm"
          ? "size-10 border-slate-200/80 bg-white"
          : "size-11 border-border bg-background",
        className,
      )}
    >
      <Building2 className="size-5" strokeWidth={1.5} />
    </div>
  );
}
