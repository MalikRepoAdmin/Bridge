import { useState } from "react";
import { FileText, Minus, Plus } from "lucide-react";
import { cn } from "@bridge/ui";
import { formatDecimalId } from "@/lib/number-format";
import type { MockCvClaim, MockCvData, MockEvidenceRequest } from "@/mocks/mockStore";

const MIN_ZOOM = 85;
const MAX_ZOOM = 125;
const ZOOM_STEP = 10;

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

  // Ambil data pendidikan terstruktur (fallback aman untuk state lama yang tersimpan)
  const [fallbackDegree, fallbackInstitution] = (cvData.educationTitle ?? "")
    .split("—")
    .map((s) => s.trim());
  const institutionName = (
    cvData.educationInstitution !== undefined ? cvData.educationInstitution : fallbackInstitution || ""
  ).trim();
  const degreeName = (
    cvData.educationDegree !== undefined ? cvData.educationDegree : fallbackDegree || ""
  ).trim();
  const educationPeriod = (cvData.educationPeriod ?? "").trim();

  const gpaText =
    cvData.gpa !== null && cvData.gpa !== undefined
      ? `IPK ${formatDecimalId(cvData.gpa, 2)} / 4,00`
      : "";
  const educationSubline = [degreeName, gpaText].filter(Boolean).join(" • ");
  const hasEducationContent = Boolean(institutionName || educationSubline || educationPeriod);

  const formattedHeadline = (cvData.headline ?? "").replace(/\s*•\s*/g, " | ");

  // Gabungkan daftar keahlian secara universal (tanpa label profesi hardcoded)
  const skillList = [...(cvData.skills ?? [])];
  if (
    dockerFieldValue &&
    !skillList.some((s) => s.toLowerCase() === "docker")
  ) {
    skillList.push("Docker");
  }

  // Baris kontak dinamis murni dari field terisi (tanpa email hardcoded)
  const contactParts = [cvData.email, cvData.phone, cvData.location, cvData.linkedin]
    .map((part) => (part ?? "").trim())
    .filter(Boolean);

  const experiences = cvData.experiences ?? [];
  const certifications = (cvData.certifications ?? []).filter(
    (c) => c.name.trim() || c.issuer.trim() || c.yearOrId.trim(),
  );
  const hasProjectItem = Boolean(cvData.projectTitle.trim() || cvData.projectProofLink.trim());

  return (
    <section
      aria-label="Pratinjau dokumen CV"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#F4F6F9]"
    >
      {/* Bar Utilitas Ringkas Atas */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-6 py-3">
        <div className="flex min-w-0 items-center gap-2 text-xs text-slate-600">
          <FileText
            className="size-4 shrink-0 text-slate-500"
            strokeWidth={1.5}
            aria-hidden
          />
          <span className="truncate font-sans font-medium text-slate-900 tabular-nums">
            {cvData.fileName}
          </span>
          <span className="font-sans text-slate-500 tabular-nums">· Halaman 1/1</span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white p-0.5 shadow-2xs">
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
            className="px-1.5 font-sans text-[11px] font-medium text-foreground tabular-nums"
            title="Atur ulang perbesaran ke 100%"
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

      {/* Area Kertas A4 Scrollable di Tengah #F4F6F9 */}
      <div className="flex min-h-0 flex-1 items-start justify-center overflow-x-auto overflow-y-auto px-6 pt-2 pb-8 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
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
              {cvData.fullName.trim() || "Nama Lengkap Anda"}
            </h2>
            <p className="text-[11px] leading-[15px] font-medium text-[#475569]">
              {formattedHeadline.trim() || "Judul Profil / Bidang Keahlian"}
            </p>
            {contactParts.length > 0 ? (
              <p className="font-sans text-[9.5px] leading-[14px] font-normal text-[#64748B] tabular-nums">
                {contactParts.join(" • ")}
              </p>
            ) : null}
          </header>

          {/* RINGKASAN PROFESIONAL */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Ringkasan Profesional
            </h3>
            <p className="mt-[5px] text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
              {cvData.summary.trim() || (
                <span className="text-slate-400 italic">
                  Belum diisi — tulis ringkasan profesional singkat pada panel Data Profil di kanan.
                </span>
              )}
            </p>
          </section>

          {/* PENGALAMAN & PROYEK */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Pengalaman &amp; Proyek
            </h3>

            <div className="mt-2 flex flex-col gap-2.5">
              {/* Daftar Pengalaman Seragam (experiences[]) */}
              {experiences.map((exp) => {
                const lines = exp.description
                  .split("\n")
                  .map((line) => line.replace(/^[•\-*]\s*/, "").trim())
                  .filter(Boolean);
                const showClaimBullet =
                  Boolean(exp.hasCheckoutClaim) && Boolean(cvData.internshipBullet2Claim.trim());

                return (
                  <div key={exp.id} className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] leading-[15px] font-bold text-[#0F172A]">
                        {exp.role.trim() || "Posisi"}
                      </span>
                      {exp.period.trim() ? (
                        <span className="shrink-0 font-sans text-[9.5px] font-normal text-[#475569] tabular-nums">
                          {exp.period.trim()}
                        </span>
                      ) : null}
                    </div>
                    {exp.organization.trim() ? (
                      <span className="text-[10px] leading-[14px] font-medium text-[#475569]">
                        {exp.organization.trim()}
                      </span>
                    ) : null}
                    {lines.length > 0 || showClaimBullet ? (
                      <ul className="mt-1 flex list-disc flex-col gap-1 pl-3.5 text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
                        {lines.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                        {showClaimBullet ? (
                          <li>
                            <button
                              type="button"
                              onClick={
                                isClaimVerified ? onClickVerifiedClaim : onClickUnverifiedClaim
                              }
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
                        ) : null}
                      </ul>
                    ) : null}
                  </div>
                );
              })}

              {/* Catatan Pengalaman Docker (jika diisi melalui Bidang Kosong) */}
              {dockerFieldValue ? (
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] leading-[15px] font-bold text-[#0F172A]">
                    Pengalaman Kontainerisasi (Docker)
                  </span>
                  <ul className="mt-0.5 list-disc pl-3.5 text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
                    <li>{dockerFieldValue}</li>
                  </ul>
                </div>
              ) : null}

              {/* Proyek Mandiri */}
              {hasProjectItem ? (
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] leading-[15px] font-bold text-[#0F172A]">
                      REST API Marketplace
                    </span>
                    <span className="shrink-0 font-sans text-[9.5px] font-normal text-[#475569] tabular-nums">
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
                        title="Tautan Bukti — klik untuk buka tab Terverifikasi"
                      >
                        {cvData.projectProofLink}
                      </button>
                    </li>
                  </ul>
                </div>
              ) : null}

              {experiences.length === 0 && !dockerFieldValue && !hasProjectItem ? (
                <p className="text-[10.5px] text-slate-400 italic">
                  Belum ada pengalaman ditambahkan. Klik Tambah Pengalaman di panel kanan.
                </p>
              ) : null}
            </div>
          </section>

          {/* SERTIFIKASI (Disembunyikan jika daftar kosong) */}
          {certifications.length > 0 ? (
            <section className="flex flex-col">
              <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
                Sertifikasi
              </h3>
              <div className="mt-[5px] flex flex-col gap-1.5">
                {certifications.map((cert) => (
                  <div
                    key={cert.id}
                    className="flex items-center justify-between gap-3 text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]"
                  >
                    <p className="min-w-0">
                      {cert.isVerifiedMock ? (
                        <button
                          type="button"
                          onClick={onClickVerifiedClaim}
                          className={cn(
                            "inline cursor-pointer rounded-[2px] border-b-[1.5px] border-[#059669] bg-[#ECFDF5] px-1 py-[1px] font-semibold text-[#065F46] transition-colors",
                            highlightedClaimId === "clm_deco_01" && "ring-2 ring-emerald-400/50",
                          )}
                          title="Kredensial Terverifikasi — klik untuk buka tab Terverifikasi"
                        >
                          {cert.name.trim() || "Sertifikasi"}
                        </button>
                      ) : (
                        <span className="font-semibold text-[#0F172A]">
                          {cert.name.trim() || "Sertifikasi"}
                        </span>
                      )}
                      {cert.issuer.trim() ? ` — ${cert.issuer.trim()}` : ""}
                    </p>
                    {cert.yearOrId.trim() ? (
                      <span className="shrink-0 font-sans text-[9.5px] font-normal text-[#475569] tabular-nums">
                        {cert.yearOrId.trim()}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* PENDIDIKAN (Institusi + Periode rata kanan + Gelar/Jurusan • IPK) */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Pendidikan
            </h3>
            <div className="mt-[5px] flex flex-col gap-0.5">
              {hasEducationContent ? (
                <>
                  {institutionName || educationPeriod ? (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] leading-[15px] font-bold text-[#0F172A]">
                        {institutionName}
                      </span>
                      {educationPeriod ? (
                        <span className="shrink-0 font-sans text-[9.5px] font-normal text-[#475569] tabular-nums">
                          {educationPeriod}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {educationSubline ? (
                    <span className="font-sans text-[10px] leading-[14px] font-medium text-[#475569] tabular-nums">
                      {educationSubline}
                    </span>
                  ) : null}
                </>
              ) : (
                <p className="text-[10.5px] text-slate-400 italic">
                  Belum diisi — lengkapi Institusi, Gelar / Jurusan, Periode, dan IPK di panel
                  kanan.
                </p>
              )}
            </div>
          </section>

          {/* KEAHLIAN (Universal untuk semua jurusan/profesi) */}
          <section className="flex flex-col">
            <h3 className="border-b border-[#CBD5E1] pb-[3px] text-[9px] leading-[12px] font-bold tracking-[0.1em] text-[#0F172A] uppercase">
              Keahlian
            </h3>
            {skillList.length > 0 ? (
              <p className="mt-[5px] text-[10.5px] leading-[15.5px] font-normal text-[#1E293B]">
                <span className="font-bold text-[#0F172A]">Keahlian: </span>
                {skillList.join(", ")}
              </p>
            ) : (
              <p className="mt-[5px] text-[10.5px] text-slate-400 italic">
                Belum ada keahlian ditambahkan.
              </p>
            )}
          </section>
        </article>
      </div>
    </section>
  );
}
