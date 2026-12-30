import { useRef, type PointerEvent, type ReactNode } from "react";
import { cn } from "@bridge/ui";

interface BorderGlowProps {
  children: ReactNode;
  className?: string;
  innerClassName?: string;
  disabled?: boolean;
}

/**
 * Efek Border Glow bergaya React Bits yang dikalibrasi khusus untuk Light Mode Bridge.
 * Menggunakan palet biru AI Bridge (#1D4ED8, #3B82F6, #6366F1) dengan intensitas lembut,
 * menghormati prefers-reduced-motion, dan menjaga focus-within ring tetap jelas.
 */
export function BorderGlow({
  children,
  className,
  innerClassName,
  disabled = false,
}: BorderGlowProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const el = wrapperRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Hitung kedekatan kursor ke tepi panel agar pendaran menguat saat mendekati border
    const distEdge = Math.min(x, y, rect.width - x, rect.height - y);
    const maxDist = Math.min(rect.width, rect.height) * 0.5 || 1;
    const edgeFactor = Math.max(0.55, Math.min(1, 1 - distEdge / maxDist + 0.4));

    const angle =
      (Math.atan2(y - rect.height / 2, x - rect.width / 2) * 180) / Math.PI + 90;

    el.style.setProperty("--glow-x", `${x}px`);
    el.style.setProperty("--glow-y", `${y}px`);
    el.style.setProperty("--glow-angle", `${angle}deg`);
    el.style.setProperty("--glow-opacity", (0.65 * edgeFactor).toFixed(3));
  };

  const handlePointerLeave = () => {
    const el = wrapperRef.current;
    if (!el) return;
    el.style.setProperty("--glow-opacity", "0");
  };

  return (
    <div
      ref={wrapperRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn("relative rounded-2xl p-[1.5px]", className)}
    >
      {/* Lapisan mesh-gradient border biru AI Bridge (mengikuti arah kursor, pudar mulus saat keluar) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-2xl transition-opacity duration-300"
        style={{
          opacity: "var(--glow-opacity, 0)",
          background:
            "radial-gradient(300px circle at var(--glow-x, 50%) var(--glow-y, 50%), rgba(29, 78, 216, 0.72), rgba(59, 130, 246, 0.6) 44%, rgba(99, 102, 241, 0.45) 72%, transparent 100%)",
        }}
      />
      {/* Halo tepi sangat halus saat kursor bergerak di atas composer */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-[1px] rounded-2xl blur-[8px] transition-opacity duration-300"
        style={{
          opacity: "calc(var(--glow-opacity, 0) * 0.52)",
          background:
            "conic-gradient(from var(--glow-angle, 0deg) at var(--glow-x, 50%) var(--glow-y, 50%), rgba(29, 78, 216, 0.65), rgba(59, 130, 246, 0.58), rgba(99, 102, 241, 0.55), rgba(29, 78, 216, 0.65))",
        }}
      />

      {/* Permukaan putih bersih Light Mode Bridge dengan border tipis statis */}
      <div
        className={cn(
          "relative overflow-hidden rounded-[14.5px] border border-slate-200/80 bg-white/95 shadow-xs",
          innerClassName,
        )}
      >
        {children}
      </div>
    </div>
  );
}
