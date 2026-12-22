import { Suspense, lazy } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, useLocation, useParams } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { OrganizationProvider, useOrganizationOptional } from "@/contexts/OrganizationContext";
import RouteErrorBoundary from "@/components/error/RouteErrorBoundary";
import AppLayout from "@/components/layout/AppLayout";
import LandingPage from "@/pages/LandingPage";
import LoginPage from "@/pages/LoginPage";
import RegisterOrganization from "@/pages/RegisterOrganization";
import PendingApproval from "@/pages/PendingApproval";
import ResetPassword from "@/pages/ResetPassword";
import RecoveryNavigation from "@/RecoveryNavigation";
import AcceptInvitation from "@/pages/AcceptInvitation";
import MonthlyReportSharedPage from "@/pages/MonthlyReportSharedPage";
import ActivateVolunteer from "@/pages/ActivateVolunteer";
import DispatchConsole from "@/pages/DispatchConsole";
import ActiveEmergencies from "@/pages/ActiveEmergencies";
import DispatchNotes from "@/pages/DispatchNotes";
import EmergencyHistory from "@/pages/EmergencyHistory";
const Dashboard = lazy(() => import("@/pages/Dashboard"));
import Volunteers from "@/pages/Volunteers";
import Vehicles from "@/pages/Vehicles";
import Companies from "@/pages/Companies";
import EmergencyKeysAdmin from "@/pages/EmergencyKeysAdmin";
import PlaceholderPage from "@/components/shared/PlaceholderPage";
const AdminPanel = lazy(() => import("@/pages/AdminPanel"));
const OperativeMap = lazy(() => import("@/pages/OperativeMap"));
const SectorsAdmin = lazy(() => import("@/pages/SectorsAdmin"));
const TvScreen = lazy(() => import("@/pages/TvScreen"));
const EquipmentPage = lazy(() => import("@/pages/Equipment"));
const CentralScreen = lazy(() => import("@/pages/CentralScreen"));
const MapScreen = lazy(() => import("@/pages/MapScreen"));
const AlertsPage = lazy(() => import("@/pages/AlertsPage"));
const SimulationPage = lazy(() => import("@/pages/SimulationPage"));
const TrainingPage = lazy(() => import("@/pages/TrainingPage"));
const CompanyDuty = lazy(() => import("@/pages/CompanyDuty"));
const AuditPage = lazy(() => import("@/pages/AuditPage"));
const MonthlyReportPage = lazy(() => import("@/pages/MonthlyReportPage"));
const ExportsPage = lazy(() => import("@/pages/ExportsPage"));
import NotificationsPage from "@/pages/NotificationsPage";
import ProfilePage from "@/pages/ProfilePage";
import SuperadminLayout from "@/pages/superadmin/SuperadminLayout";
import SuperadminDashboard from "@/pages/superadmin/SuperadminDashboard";
import SuperadminOrganizations from "@/pages/superadmin/SuperadminOrganizations";
import SuperadminRequests from "@/pages/superadmin/SuperadminRequests";
import SuperadminSupport from "@/pages/superadmin/SuperadminSupport";
import SuperadminHealth from "@/pages/superadmin/SuperadminHealth";
import SuperadminFeedback from "@/pages/superadmin/SuperadminFeedback";
import SupportPage from "@/pages/SupportPage";
import NotFound from "./pages/NotFound";
import OnboardingPage from "@/pages/admin/OnboardingPage";
import VoluntarioApp from "@/pages/voluntario/VoluntarioApp";
import SharedLocationPage from "@/pages/SharedLocationPage";
import TermsPage from "@/pages/legal/TermsPage";
import PrivacyPage from "@/pages/legal/PrivacyPage";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsNativeMobile } from "@/hooks/useIsNativeMobile";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import SecurityGuard from "@/components/security/SecurityGuard";
import UserWatermark from "@/components/security/UserWatermark";
import ForcePasswordChange from "@/components/security/ForcePasswordChange";
import { canAccessPath, defaultPathFor } from "@/lib/rolePermissions";
import { requiresPasswordChange } from "@/lib/temporaryPassword";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});

function PageFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-emergency" />
    </div>
  );
}

function NativePushRegistration() {
  usePushNotifications();
  return null;
}

function LegacyMobileEmergencyRedirect() {
  const { id } = useParams();
  return <Navigate to={id ? `/voluntario/emergencia/${id}` : "/voluntario"} replace />;
}

function AppRoutes() {
  const { user, loading: authLoading, isSuperadmin, isPendingValidation, retryValidation, signOut } = useAuth();
  const orgCtx = useOrganizationOptional();
  const location = useLocation();
  const isNativeMobile = useIsNativeMobile();

  if (isPendingValidation && !user) {
    return (
      <div className="flex flex-col min-h-screen items-center justify-center bg-background space-y-4 text-center p-6">
        <AlertTriangle className="h-10 w-10 text-warning" />
        <h2 className="text-lg font-semibold">Validación pendiente</h2>
        <p className="text-sm text-muted-foreground">
          Se encontraron credenciales guardadas, pero no hay conexión a internet para verificarlas en este momento.
        </p>
        <div className="flex flex-col w-full max-w-xs space-y-2 mt-4">
          <Button onClick={retryValidation}>Reintentar conexión</Button>
          <Button variant="outline" onClick={signOut}>Cerrar sesión</Button>
        </div>
      </div>
    );
  }

  if (!orgCtx) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-emergency" />
      </div>
    );
  }

  const { orgId, currentOrg, loading: orgLoading, memberships } = orgCtx;

  if (authLoading || (user && orgLoading)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-emergency" />
      </div>
    );
  }

  if (!user) {
    if (isNativeMobile && location.pathname === '/') {
      return <Navigate to="/voluntario/login" replace />;
    }
    return (
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterOrganization />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/invite/:token" element={<AcceptInvitation />} />
        <Route path="/activar" element={<ActivateVolunteer />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  // Recovery links sign the user in temporarily; never redirect away from the new-password form.
  if (location.pathname === '/reset-password') {
    return <ResetPassword />;
  }

  if (requiresPasswordChange(user)) {
    return <ForcePasswordChange />;
  }

  // Si estamos en la app nativa (APK), SIEMPRE redirigimos a la interfaz de Voluntario
  // sin importar qué rol tenga (Oficial, Admin, etc.) porque la app móvil nativa
  // es de uso exclusivo para lectura operativa de emergencias.
  if (isNativeMobile && !location.pathname.startsWith('/voluntario')) {
    return <Navigate to="/voluntario" replace />;
  }

  if (location.pathname === '/pantalla-central') {
    return (
      <Suspense fallback={<PageFallback />}>
        <CentralScreen />
      </Suspense>
    );
  }

  if (location.pathname === '/pantalla-mapa') {
    return (
      <Suspense fallback={<PageFallback />}>
        <MapScreen />
      </Suspense>
    );
  }

  if (location.pathname === '/pantalla-emergencias') {
    return (
      <Suspense fallback={<PageFallback />}>
        <main className="min-h-screen bg-background">
          <ActiveEmergencies />
        </main>
      </Suspense>
    );
  }

  if (location.pathname.startsWith('/superadmin')) {
    if (!isSuperadmin) return <Navigate to="/" replace />;
    return (
      <SuperadminLayout>
        <Routes>
          <Route path="/superadmin" element={<SuperadminDashboard />} />
          <Route path="/superadmin/organizaciones" element={<SuperadminOrganizations />} />
          <Route path="/superadmin/solicitudes" element={<SuperadminRequests />} />
          <Route path="/superadmin/soporte" element={<SuperadminSupport />} />
          <Route path="/superadmin/salud" element={<SuperadminHealth />} />
          <Route path="/superadmin/feedback" element={<SuperadminFeedback />} />
          <Route path="*" element={<Navigate to="/superadmin" replace />} />
        </Routes>
      </SuperadminLayout>
    );
  }

  // If user is voluntario-only (no admin/operador/oficial/visor membership), redirect to /voluntario
  const nonVolunteerMemberships = memberships.filter(m => m.role !== 'voluntario' && m.role !== 'visor');
  if (memberships.length > 0 && nonVolunteerMemberships.length === 0 && !isSuperadmin) {
    return <Navigate to="/voluntario" replace />;
  }

  if (memberships.length === 0 && !isSuperadmin) {
    return (
      <Routes>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<PendingApproval />} />
      </Routes>
    );
  }

  if (memberships.length === 0 && isSuperadmin) {
    return (
      <Routes>
        <Route path="*" element={<Navigate to="/superadmin" replace />} />
      </Routes>
    );
  }

  if (currentOrg && currentOrg.organization?.status !== 'active') {
    return (
      <Routes>
        <Route path="*" element={<PendingApproval />} />
      </Routes>
    );
  }

  // Legacy /mobile/* routes redirect to the volunteer app below (routes section).

  // Restricciones por rol (admin de compañía / operador)
  const accessCtx = {
    orgRole: orgCtx.orgRole,
    isCompanyAdmin: orgCtx.isCompanyAdmin,
    isSuperadmin,
  };
  if (!canAccessPath(location.pathname, accessCtx)) {
    return <Navigate to={defaultPathFor(accessCtx)} replace />;
  }

  return (
    <AppLayout>
      <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/" element={<DispatchConsole />} />
        <Route path="/emergencias" element={<ActiveEmergencies />} />
        <Route path="/comunicados" element={<DispatchNotes />} />
        <Route path="/historial" element={<EmergencyHistory />} />
        <Route path="/mapa" element={<OperativeMap />} />
        <Route path="/sectores" element={<SectorsAdmin />} />
        <Route path="/voluntarios" element={<Volunteers />} />
        <Route path="/moviles" element={<Vehicles />} />
        <Route path="/companias" element={<Companies />} />
        <Route path="/guardias" element={<CompanyDuty />} />
        <Route path="/claves" element={<EmergencyKeysAdmin />} />
        <Route path="/equipamiento" element={<EquipmentPage />} />
        <Route path="/capacitaciones" element={<TrainingPage />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/auditoria" element={<AuditPage />} />
        <Route path="/reportes/mensual" element={<MonthlyReportPage />} />
        <Route path="/exportaciones" element={<ExportsPage />} />
        <Route path="/simulacion" element={<SimulationPage />} />
        <Route path="/alertas" element={<AlertsPage />} />
        <Route path="/perfil" element={<ProfilePage />} />
        <Route path="/soporte" element={<SupportPage />} />
        <Route path="/notificaciones" element={<NotificationsPage />} />
        <Route path="/admin" element={<AdminPanel />} />
        <Route path="/admin/onboarding" element={<OnboardingPage />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/register" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
    </AppLayout>
  );
}

const App = () => window.location.pathname.startsWith('/reportes/consulta') ? (
  <MonthlyReportSharedPage />
) : (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <RouteErrorBoundary>
          <RecoveryNavigation>
          <AuthProvider>
            <OrganizationProvider>
              <NativePushRegistration />
              <SecurityGuard />
              <UserWatermark />
              <Routes>
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/invite/:token" element={<AcceptInvitation />} />
        <Route path="/activar" element={<ActivateVolunteer />} />
                <Route path="/location/:token" element={<SharedLocationPage />} />
                <Route path="/tv" element={<Suspense fallback={<PageFallback />}><TvScreen /></Suspense>} />
                <Route path="/terminos" element={<TermsPage />} />
                <Route path="/privacidad" element={<PrivacyPage />} />
                <Route path="/voluntario/*" element={<VoluntarioApp />} />
                <Route path="/mobile" element={<Navigate to="/voluntario" replace />} />
                <Route path="/mobile/feed" element={<Navigate to="/voluntario" replace />} />
                <Route path="/mobile/map" element={<Navigate to="/voluntario/mapa" replace />} />
                <Route path="/mobile/profile" element={<Navigate to="/voluntario/perfil" replace />} />
                <Route path="/mobile/emergency/:id" element={<LegacyMobileEmergencyRedirect />} />
                <Route path="/mobile/*" element={<Navigate to="/voluntario" replace />} />
                <Route path="*" element={<AppRoutes />} />
              </Routes>
            </OrganizationProvider>
          </AuthProvider>
          </RecoveryNavigation>
        </RouteErrorBoundary>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
