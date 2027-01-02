import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { TooltipProvider } from "@bridge/ui";
import { GuestOnlyRoute } from "@/components/auth/guest-only-route";
import { ProtectedRoute } from "@/components/auth/protected-route";
import { AppShell } from "@/components/layout/app-shell";
import { AdminAgentsConsolePage } from "@/pages/admin/agents-console-page";
import { AdminCompanyVerificationPage } from "@/pages/admin/company-verification-page";
import { AdminModerationPage } from "@/pages/admin/moderation-page";
import { DesignSystemPreview } from "@/pages/design-system-preview";
import { EmployerAnalyticsPage } from "@/pages/employer/analytics-page";
import { EmployerCandidatesPage } from "@/pages/employer/candidates-page";
import { EmployerCompanyProfilePage } from "@/pages/employer/company-profile-page";
import { EmployerJobBuilderPage } from "@/pages/employer/job-builder-page";
import { ErrorPage } from "@/pages/error-page";
import { ForgotPasswordPage } from "@/pages/forgot-password-page";
import { LoginPage } from "@/pages/login-page";
import { EvidenceVerifyPage } from "@/pages/public/evidence-verify-page";
import { RegisterPage } from "@/pages/register-page";
import { ResetPasswordPage } from "@/pages/reset-password-page";
import { SeekerApplicationsPage } from "@/pages/seeker/applications-page";
import { SeekerApplyDiffPage } from "@/pages/seeker/apply-diff-page";
import { SeekerAssistantPage } from "@/pages/seeker/assistant-page";
import { SeekerCvPage } from "@/pages/seeker/cv-page";
import { SeekerProfilePage } from "@/pages/seeker/profile-page";
import { SeekerJobsPage } from "@/pages/seeker-jobs-page";
import { useAuthStore } from "@/stores/auth-store";

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

function AppRoutes() {
  return (
    <Routes>
      {/* Sementara redirect ke /seeker/jobs — diganti Landing Page di Tahap 5 */}
      <Route path="/" element={<Navigate to="/seeker/jobs" replace />} />
      <Route path="/design-system" element={<DesignSystemPreview />} />
      {/* Portal Verifikasi Publik — tanpa login dan tanpa AppShell */}
      <Route path="/evidence/:token" element={<EvidenceVerifyPage />} />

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
          <Route path="/seeker/apply/:jobId" element={<SeekerApplyDiffPage />} />
          <Route path="/seeker/cv" element={<SeekerCvPage />} />
          <Route path="/seeker/applications" element={<SeekerApplicationsPage />} />
          <Route path="/seeker/assistant" element={<SeekerAssistantPage />} />
          <Route path="/seeker/profile" element={<SeekerProfilePage />} />
        </Route>
      </Route>

      {/* Employer / HR Routes */}
      <Route element={<ProtectedRoute allowedRoles={["employer"]} />}>
        <Route element={<AppShell />}>
          <Route path="/hr/candidates" element={<EmployerCandidatesPage />} />
          <Route path="/employer/candidates" element={<EmployerCandidatesPage />} />
          <Route path="/hr/jobs/new" element={<EmployerJobBuilderPage />} />
          <Route path="/employer/jobs/new" element={<EmployerJobBuilderPage />} />
          <Route path="/hr/analytics" element={<EmployerAnalyticsPage />} />
          <Route path="/employer/analytics" element={<EmployerAnalyticsPage />} />
          <Route path="/hr/company" element={<EmployerCompanyProfilePage />} />
          <Route path="/employer/company" element={<EmployerCompanyProfilePage />} />
        </Route>
      </Route>

      {/* Admin Routes */}
      <Route element={<ProtectedRoute allowedRoles={["admin"]} />}>
        <Route element={<AppShell />}>
          <Route path="/admin/console" element={<AdminAgentsConsolePage />} />
          <Route path="/admin/agents" element={<AdminAgentsConsolePage />} />
          <Route path="/admin/verifications" element={<AdminCompanyVerificationPage />} />
          <Route path="/admin/verification" element={<AdminCompanyVerificationPage />} />
          <Route path="/admin/moderation" element={<AdminModerationPage />} />
        </Route>
      </Route>

      {/* Error Pages */}
      <Route path="/401" element={<ErrorPage code={401} />} />
      <Route path="/403" element={<ErrorPage code={403} />} />
      <Route path="/404" element={<ErrorPage code={404} />} />
      <Route path="/500" element={<ErrorPage code={500} />} />
      <Route path="*" element={<ErrorPage code={404} />} />
    </Routes>
  );
}

export function App() {
  const hydrateSession = useAuthStore((s) => s.hydrateSession);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={200}>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </TooltipProvider>
        <Toaster position="top-center" richColors closeButton offset={16} />
      </QueryClientProvider>
    </MotionConfig>
  );
}
