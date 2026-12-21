import { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ScanSyncProvider } from './context/ScanSync'
import RouteGuard, { AdminGuard, LoadingPage, OfficerGuard, ProfileUnavailable } from './components/RouteGuard'
import Layout from './components/Layout'
import RouteTitle from './components/RouteTitle'

const LandingPage = lazy(() => import('./views/LandingPage'))
const ResetPasswordPage = lazy(() => import('./views/ResetPasswordPage'))
const LoginPage = lazy(() => import('./views/LoginPage'))
const SignInPage = lazy(() => import('./views/SignInPage'))
const RegisterPage = lazy(() => import('./views/RegisterPage'))
const LinkProfilePage = lazy(() => import('./views/LinkProfilePage'))
const DashboardPage = lazy(() => import('./views/DashboardPage'))
const FinancePage = lazy(() => import('./views/FinancePage'))
const SettingsPage = lazy(() => import('./views/SettingsPage'))
const AdminPage = lazy(() => import('./views/AdminPage'))
const OfficerPage = lazy(() => import('./views/OfficerPage'))
const EventsPage = lazy(() => import('./views/EventsPage'))
const EventDetailPage = lazy(() => import('./views/EventDetailPage'))
const ScanPage = lazy(() => import('./views/ScanPage'))
const MyQrPage = lazy(() => import('./views/MyQrPage'))
const NotificationsPage = lazy(() => import('./views/NotificationsPage'))
const AnnouncementsPage = lazy(() => import('./views/AnnouncementsPage'))
const AnalyticsPage = lazy(() => import('./views/AnalyticsPage'))
const OfflinePage = lazy(() => import('./views/OfflinePage'))
const SuperAdminPage = lazy(() => import('./views/SuperAdminPage'))
const SuperAdminOrgPage = lazy(() => import('./views/SuperAdminOrgPage'))
const SanctionsPage = lazy(() => import('./views/SanctionsPage'))
const ArchivePage = lazy(() => import('./views/ArchivePage'))
const BulkImportPage = lazy(() => import('./views/BulkImportPage'))
const DashboardPickerPage = lazy(() => import('./views/DashboardPickerPage'))

/**
 * `/` serves the public landing page to guests and the student dashboard to
 * signed-in users — same behaviour as the Flask `index()` view.
 */
function HomeRoute() {
  const { profile, loading, profileUnavailable, user } = useAuth()
  if (loading) { return <LoadingPage /> }
  if (profileUnavailable) return <ProfileUnavailable />
  if (!profile && user?.app_metadata.provider === 'email') return <Navigate to="/register" replace />
  if (!profile) return <LandingPage />
  return (
    <RouteGuard>
      <Layout>
        <DashboardPage />
      </Layout>
    </RouteGuard>
  )
}

function App() {
  return (
    <AuthProvider>
      <ScanSyncProvider>
      <BrowserRouter>
        <RouteTitle />
        <Suspense fallback={<LoadingPage />}>
        <Routes>
          <Route path="/" element={<HomeRoute />} />
          {import.meta.env.VITE_FINANCE_FOUNDATIONS === 'true' && (
            <Route path="/finance" element={<RouteGuard><Layout><FinancePage /></Layout></RouteGuard>} />
          )}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/register-email" element={<RegisterPage />} />
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/link-profile" element={<LinkProfilePage />} />
          <Route
            path="/settings"
            element={
              <RouteGuard>
                <Layout>
                  <SettingsPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/officer"
            element={
              <RouteGuard>
                <Layout>
                  <OfficerPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/events"
            element={
              <RouteGuard>
                <Layout>
                  <EventsPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/events/:eventId"
            element={
              <RouteGuard>
                <Layout>
                  <EventDetailPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/scan"
            element={
              <OfficerGuard>
                <Layout>
                  <ScanPage />
                </Layout>
              </OfficerGuard>
            }
          />
          <Route
            path="/my-qr"
            element={
              <RouteGuard>
                <Layout>
                  <MyQrPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/generate-qr"
            element={
              <RouteGuard>
                <Layout>
                  <MyQrPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/admin"
            element={
              <AdminGuard>
                <Layout>
                  <AdminPage />
                </Layout>
              </AdminGuard>
            }
          />
          <Route
            path="/admin/officers"
            element={
              <AdminGuard>
                <Layout>
                  <AdminPage initialTab="officers" />
                </Layout>
              </AdminGuard>
            }
          />
          <Route
            path="/notifications"
            element={
              <RouteGuard>
                <Layout>
                  <NotificationsPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/announcements"
            element={
              <RouteGuard>
                <Layout>
                  <AnnouncementsPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/analytics"
            element={
              <RouteGuard>
                <Layout>
                  <AnalyticsPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/offline"
            element={
              <OfficerGuard>
                <Layout>
                  <OfflinePage />
                </Layout>
              </OfficerGuard>
            }
          />
          <Route
            path="/super-admin"
            element={
              <RouteGuard>
                <Layout>
                  <SuperAdminPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/super-admin/org/:orgId"
            element={
              <RouteGuard>
                <Layout>
                  <SuperAdminOrgPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/sanctions"
            element={
              <RouteGuard>
                <Layout>
                  <SanctionsPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/archive"
            element={
              <RouteGuard>
                <Layout>
                  <ArchivePage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/bulk-import"
            element={
              <RouteGuard>
                <Layout>
                  <BulkImportPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route
            path="/dashboard-picker"
            element={
              <RouteGuard>
                <Layout>
                  <DashboardPickerPage />
                </Layout>
              </RouteGuard>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
      </ScanSyncProvider>
    </AuthProvider>
  )
}

export default App
