import { useState } from "react";
import { FileText, Minus, Plus } from "lucide-react";
import { cn } from "@bridge/ui";
import type { MockCvClaim, MockCvData, MockEvidenceRequest } from "@/mocks/mockStore";

const MIN_ZOOM = 85;
const MAX_ZOOM = 125;
const ZOOM_STEP = 10;

const BACKEND_SKILL_KEYS = new Set([
  "node.js",
  "typescript",
  "javascript",
  "express",
  "rest api",
  "postgresql",
  "go",
  "python",
  "sql",
  "prisma",
]);

interface CvDocumentPreviewProps {
  cvData: MockCvData;
  checkoutClaim?: MockCvClaim;
  checkoutEvidence?: MockEvidenceRequest;
  dockerFieldValue?: string | null;
  highlightedClaimId?: string | null;
  onClickUnverifiedClaim: () => void;
  onClickVerifiedClaim: () => void;
}

export function CvDocumentPreview({
  cvData,
  checkoutClaim,
  checkoutEvidence,
  dockerFieldValue,
  highlightedClaimId,
  onClickUnverifiedClaim,
  onClickVerifiedClaim,
}: CvDocumentPreviewProps) {
  const [zoom, setZoom] = useState(100);

  const isClaimVerified = checkoutClaim?.status === "VERIFIED_CREDENTIAL";
  const isAwaitingReference = !isClaimVerified && checkoutEvidence?.status === "sent";

  // Pisahkan judul peran dan nama organisasi dari cvData agar tetap sinkron dengan form Data Profil
  const [rolePart, orgPart] = cvData.internshipRole.split("—").map((s) => s.trim());
  const internshipTitle = rolePart || cvData.internshipRole;
  const internshipOrg = orgPart ? `${orgPart} — ${cvData.location}` : cvData.location;

  const [eduDegree, eduInstitution] = cvData.educationTitle.split("—").map((s) => s.trim());
  const universityName = eduInstitution || "Universitas Indonesia";
  const degreeSubtitle = eduDegree
    ? `${eduDegree} — Depok, Jawa Barat`
    : "S1 Teknik Informatika — Depok, Jawa Barat";

  const formattedHeadline = cvData.headline.replace(/\s*•\s*/g, " | ");

  // Susun 2 baris keahlian teknis dari state cvData.skills (+ Docker otomatis hanya bila sudah diisi user)
  const backendSkills = cvData.skills.filter((s) => BACKEND_SKILL_KEYS.has(s.toLowerCase()));
  const otherSkills = cvData.skills.filter((s) => !BACKEND_SKILL_KEYS.has(s.toLowerCase()));
  const cloudAndTools: string[] = ["Google Cloud Platform", ...otherSkills];
  if (
    dockerFieldValue &&
    !cloudAndTools.some((s) => s.toLowerCase() === "docker") &&
    !backendSkills.some((s) => s.toLowerCase() === "docker")
  ) {
    cloudAndTools.splice(1, 0, "Docker");
  }

  return (
    <section
      aria-label="Pratinjau dokumen CV"
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-[#F4F6F9]"
    >
      {/* Bar Utilitas Atas */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-text-secondary">
          <FileText
            className="size-4 shrink-0 text-muted-foreground"
            strokeWidth={1.5}
            aria-hidden
          />
          <span className="truncate font-medium text-foreground">{cvData.fileName}</span>
          <span className="text-muted-foreground">· Halaman 1/1</span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-0.5">
          <button
            type="button"
            aria-label="Perkecil pratinjau CV"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP))}
            className="flex size-6 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <Minus className="size-3.5" strokeWidth={1.5} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setZoom(100)}
            className="px-1.5 font-mono text-[11px] font-medium text-foreground tabular-nums"
            title="Reset zoom ke 100%"
          >
            {zoom}%
          </button>
          <button
            type="button"
            aria-label="Perbesar pratinjau CV"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP))}
            className="flex size-6 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <Plus className="size-3.5" strokeWidth={1.5} aria-hidden />
          </button>
        </div>
      </div>

      {/* A4CanvasBackdrop */}
      <div className="flex flex-col items-center justify-start overflow-x-auto overflow-y-auto rounded-b-2xl bg-transparent px-6 pt-4 pb-12">
        {/* A4_PaperSheet */}
        <article
          style={{
            transform: `scale(${zoom / 100})`,
            transformOrigin: "top center",
          }}
          className="flex min-h-[672px] w-full max-w-[560px] flex-col gap-3 rounded-[2px] border border-slate-300 bg-white px-[34px] pt-[26px] pb-[24px] shadow-[0_1px_3px_rgba(15,23,42,0.06),0_10px_24px_-4px_rgba(15,23,42,0.10)] transition-transform duration-150"
        >
          {/* CV_Header — Monokrom Penuh */}
          <header className="flex flex-col items-center gap-[3px] border-b-[1.5px] border-slate-900 pb-[10px] text-center">
            <h2 className="text-[20px] leading-[24px] font-bold tracking-[0.3px] text-[#0F172A]">
              {cvData.fullName}
            </h2>
            <p className="text-[11px] leading-[15px] font-medium text-[#475569]">
              {formattedHeadline}
            </p>
            <p className="text-[9.5px] leading-[14px] font-normal text-[#64748B]">
              {cvData.email} • {cvData.phone} • {cvData.location} • {cvData.linkedin}
            </p>
          </header>

          {/* RINGKASAN PROFESIONAL */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Ringkasan Profesional
            </h3>
            <p className="mt-[5px] text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
              {cvData.summary}
            </p>
          </section>

          {/* PENGALAMAN & PROYEK */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Pengalaman &amp; Proyek
            </h3>

            <div className="mt-2 flex flex-col gap-2.5">
              {/* Item 1: Pengalaman Magang */}
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] leading-[15px] font-bold text-[#0F172A]">
                    {internshipTitle}
                  </span>
                  <span className="shrink-0 font-mono text-[9.5px] font-normal text-[#475569] tabular-nums">
                    {cvData.internshipPeriod}
                  </span>
                </div>
                <span className="text-[10px] leading-[14px] font-medium text-[#475569]">
                  {internshipOrg}
                </span>
                <ul className="mt-1 flex list-disc flex-col gap-1 pl-3.5 text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
                  <li>
                    Merancang endpoint checkout dan integrasi pembayaran menggunakan Node.js &amp;
                    PostgreSQL.
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={isClaimVerified ? onClickVerifiedClaim : onClickUnverifiedClaim}
                      className={cn(
                        "inline cursor-pointer rounded-[2px] text-left transition-colors",
                        isClaimVerified
                          ? "border-b-[1.5px] border-[#059669] bg-[#ECFDF5] px-1 py-[1px] font-semibold text-[#065F46]"
                          : isAwaitingReference
                            ? "border-b-[1.5px] border-[#2563EB] bg-[#EFF6FF] px-[3px] py-[1px] font-medium text-[#1D4ED8]"
                            : "border-b-2 border-[#D97706] bg-[#FEF3C7] px-1 py-[1px] font-medium text-[#78350F]",
                        highlightedClaimId === "clm_deco_03" &&
                          (isClaimVerified
                            ? "ring-2 ring-emerald-400/50"
                            : isAwaitingReference
                              ? "ring-2 ring-blue-400/50"
                              : "ring-2 ring-amber-400/50"),
                      )}
                      title={
                        isClaimVerified
                          ? "Klaim terverifikasi — klik untuk lihat rincian"
                          : "Klaim perlu bukti — klik untuk tinjau di Claim Guard"
                      }
                    >
                      {cvData.internshipBullet2Claim}
                    </button>
                    {cvData.internshipBullet2Suffix}
                  </li>
                </ul>
              </div>

              {/* Item 2: Proyek Mandiri */}
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] leading-[15px] font-bold text-[#0F172A]">
                    REST API Marketplace
                  </span>
                  <span className="shrink-0 font-mono text-[9.5px] font-normal text-[#475569] tabular-nums">
                    {cvData.projectPeriod}
                  </span>
                </div>
                <span className="text-[10px] leading-[14px] font-medium text-[#475569]">
                  Proyek Mandiri — Node.js, Express, PostgreSQL
                </span>
                <ul className="mt-1 list-disc pl-3.5 text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
                  <li>
                    {cvData.projectDescription}
                    <button
                      type="button"
                      onClick={onClickVerifiedClaim}
                      className={cn(
                        "inline cursor-pointer rounded-[2px] border-b-[1.5px] border-[#2563EB] bg-[#EFF6FF] px-[3px] py-[1px] font-medium text-[#1D4ED8] transition-colors",
                        highlightedClaimId === "clm_deco_02" && "ring-2 ring-blue-400/50",
                      )}
                      title="Tautan Bukti (PROOF_LINK) — klik untuk buka tab Terverifikasi"
                    >
                      {cvData.projectProofLink}
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* SERTIFIKASI */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Sertifikasi
            </h3>
            <div className="mt-[5px] flex items-center justify-between gap-3 text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
              <p className="min-w-0">
                <button
                  type="button"
                  onClick={onClickVerifiedClaim}
                  className={cn(
                    "inline cursor-pointer rounded-[2px] border-b-[1.5px] border-[#059669] bg-[#ECFDF5] px-1 py-[1px] font-semibold text-[#065F46] transition-colors",
                    highlightedClaimId === "clm_deco_01" && "ring-2 ring-emerald-400/50",
                  )}
                  title="Kredensial Terverifikasi — klik untuk buka tab Terverifikasi"
                >
                  {cvData.certificationTitle}
                </button>
                {" — Bangkit Academy (ID: GCP-2026-8841)"}
              </p>
              <span className="shrink-0 font-mono text-[9.5px] font-normal text-[#475569] tabular-nums">
                2026
              </span>
            </div>
          </section>

          {/* PENDIDIKAN */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Pendidikan
            </h3>
            <div className="mt-[5px] flex flex-col gap-0.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] leading-[15px] font-bold text-[#0F172A]">
                  {universityName}
                </span>
                <span className="shrink-0 font-mono text-[9.5px] font-normal text-[#475569] tabular-nums">
                  {cvData.educationPeriod}
                </span>
              </div>
              <span className="text-[10px] leading-[14px] font-medium text-[#475569]">
                {degreeSubtitle}
              </span>
            </div>
          </section>

          {/* KEAHLIAN TEKNIS */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Keahlian Teknis
            </h3>
            <div className="mt-[5px] flex flex-col gap-1 text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
              <p>
                <span className="font-bold text-[#0F172A]">Bahasa &amp; Backend: </span>
                {backendSkills.join(", ")}
              </p>
              <p>
                <span className="font-bold text-[#0F172A]">Cloud &amp; Perkakas: </span>
                {cloudAndTools.join(", ")}
              </p>
            </div>
          </section>
        </article>
      </div>
    </section>
  );
}
