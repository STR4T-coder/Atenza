import { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import RouteGuard, { AdminGuard, OfficerGuard } from './components/RouteGuard'
import Layout from './components/Layout'
import RouteTitle from './components/RouteTitle'

const LoginPage = lazy(() => import('./views/LoginPage'))
const SignInPage = lazy(() => import('./views/SignInPage'))
const RegisterPage = lazy(() => import('./views/RegisterPage'))
const LinkProfilePage = lazy(() => import('./views/LinkProfilePage'))
const DashboardPage = lazy(() => import('./views/DashboardPage'))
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
const SanctionsPage = lazy(() => import('./views/SanctionsPage'))
const ArchivePage = lazy(() => import('./views/ArchivePage'))
const BulkImportPage = lazy(() => import('./views/BulkImportPage'))
const DashboardPickerPage = lazy(() => import('./views/DashboardPickerPage'))

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <RouteTitle />
        <Suspense fallback={<div className="spinner" />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/link-profile" element={<LinkProfilePage />} />
          <Route
            path="/"
            element={
              <RouteGuard>
                <Layout>
                  <DashboardPage />
                </Layout>
              </RouteGuard>
            }
          />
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
              <RouteGuard>
                <Layout>
                  <OfflinePage />
                </Layout>
              </RouteGuard>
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
    </AuthProvider>
  )
}

export default App