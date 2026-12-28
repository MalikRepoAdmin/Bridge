import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { TooltipProvider } from "@bridge/ui";
import { GuestOnlyRoute } from "@/components/auth/guest-only-route";
import { ProtectedRoute } from "@/components/auth/protected-route";
import { AppShell } from "@/components/layout/app-shell";
import { useMockStore } from "@/mocks/mockStore";
import { DesignSystemPreview } from "@/pages/design-system-preview";
import { ErrorPage } from "@/pages/error-page";
import { ForgotPasswordPage } from "@/pages/forgot-password-page";
import { LoginPage } from "@/pages/login-page";
import { PlaceholderPage } from "@/pages/placeholder-page";
import { RegisterPage } from "@/pages/register-page";
import { ResetPasswordPage } from "@/pages/reset-password-page";
import { SeekerJobsPage } from "@/pages/seeker-jobs-page";

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

function AppRoutes() {
  const claimsCount = useMockStore((s) => s.cvClaims.length);
  const hrTotal = useMockStore((s) => s.hrPipelineSummary.total);
  const auditCount = useMockStore((s) => s.agentAuditLogs.length);

  return (
    <Routes>
      {/* Sementara redirect ke /seeker/jobs — diganti Landing Page di Tahap 5 */}
      <Route path="/" element={<Navigate to="/seeker/jobs" replace />} />
      <Route path="/design-system" element={<DesignSystemPreview />} />

      {/* Auth Routes (pengguna yang sudah login dialihkan otomatis ke dashboard perannya) */}
      <Route element={<GuestOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Route>

      {/* Seeker Routes */}
      <Route element={<ProtectedRoute allowedRoles={["seeker"]} />}>
        <Route element={<AppShell />}>
          <Route path="/seeker/jobs" element={<SeekerJobsPage />} />
          <Route
            path="/seeker/apply/:jobId"
            element={
              <PlaceholderPage
                title="Siapkan Paket Lamaran (Diff Review & HITL)"
                description="Tinjau autofill profil terverifikasi, diff surat lamaran, dan persetujuan HITL sebelum dikirim."
                stageLabel="Tahap 2"
                mockSummary="Siap menerima jobId dari halaman Lowongan untuk alur Safe Template Autofill + Diff Review."
              />
            }
          />
          <Route
            path="/seeker/cv"
            element={
              <PlaceholderPage
                title="CV & Claim Guard"
                description="Tinjau hasil ekstraksi CV, status bukti klaim, dan draf permintaan bukti."
                stageLabel="Tahap 2"
                mockSummary={`${claimsCount} klaim CV terdeteksi untuk Deco Akbar (CV_Deco_Akbar_2026.pdf).`}
              />
            }
          />
          <Route
            path="/seeker/applications"
            element={
              <PlaceholderPage
                title="Lamaran Saya"
                description="Pantau progres lamaran, diff review autofill, dan riwayat status."
                stageLabel="Tahap 2"
                mockSummary="Lamaran aktif: Software Engineer (Backend) — Google (Screening)."
              />
            }
          />
          <Route
            path="/seeker/profile"
            element={
              <PlaceholderPage
                title="Profil & Privasi"
                description="Kelola data profil terverifikasi, visibilitas HR, dan ekspor data pribadi."
                stageLabel="Tahap 2"
                mockSummary="Deco Akbar · S1 Teknik Informatika UI · Profil dapat dicari HR."
              />
            }
          />
        </Route>
      </Route>

      {/* Employer / HR Routes */}
      <Route element={<ProtectedRoute allowedRoles={["employer"]} />}>
        <Route element={<AppShell />}>
          <Route
            path="/hr/candidates"
            element={
              <PlaceholderPage
                title="Skor Kandidat"
                description="Tinjau peringkat kandidat, bukti kutipan CV, dan informasi yang belum tersedia."
                stageLabel="Tahap 3"
                mockSummary={`${hrTotal} pelamar aktif (Screening 8, Interview 5, Terkirim 11).`}
              />
            }
          />
          <Route
            path="/hr/jobs/new"
            element={
              <PlaceholderPage
                title="Buat Lowongan"
                description="Susun deskripsi lowongan, kriteria penilaian berbobot 100%, dan mode kerja."
                stageLabel="Tahap 3"
              />
            }
          />
          <Route
            path="/hr/company"
            element={
              <PlaceholderPage
                title="Profil Perusahaan"
                description="Kelola identitas perusahaan dan status verifikasi resmi di Bridge."
                stageLabel="Tahap 3"
              />
            }
          />
        </Route>
      </Route>

      {/* Admin Routes */}
      <Route element={<ProtectedRoute allowedRoles={["admin"]} />}>
        <Route element={<AppShell />}>
          <Route
            path="/admin/console"
            element={
              <PlaceholderPage
                title="Konsol Agen & HITL"
                description="Pantau antrean persetujuan HITL, jejak alat agen, fallback aman, dan log audit."
                stageLabel="Tahap 4"
                mockSummary={`${auditCount} entri audit kronologis siap ditinjau (2 PENDING_APPROVAL, 1 FAILED fallback).`}
              />
            }
          />
          <Route
            path="/admin/verifications"
            element={
              <PlaceholderPage
                title="Verifikasi Perusahaan"
                description="Tinjau pengajuan verifikasi domain dan legalitas perusahaan."
                stageLabel="Tahap 4"
              />
            }
          />
        </Route>
      </Route>

      {/* Error Pages */}
      <Route path="/401" element={<ErrorPage code={401} />} />
      <Route path="/403" element={<ErrorPage code={403} />} />
      <Route path="/404" element={<ErrorPage code={404} />} />
      <Route path="*" element={<ErrorPage code={404} />} />
    </Routes>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={200}>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </TooltipProvider>
        <Toaster position="bottom-right" richColors />
      </QueryClientProvider>
    </MotionConfig>
  );
}
