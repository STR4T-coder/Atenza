import { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import RouteGuard, { AdminGuard, OfficerGuard } from './components/RouteGuard'
import Layout from './components/Layout'
import RouteTitle from './components/RouteTitle'

const LoginPage = lazy(() => import('./pages/LoginPage'))
const SignInPage = lazy(() => import('./pages/SignInPage'))
const RegisterPage = lazy(() => import('./pages/RegisterPage'))
const LinkProfilePage = lazy(() => import('./pages/LinkProfilePage'))
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))
const OfficerPage = lazy(() => import('./pages/OfficerPage'))
const EventsPage = lazy(() => import('./pages/EventsPage'))
const EventDetailPage = lazy(() => import('./pages/EventDetailPage'))
const ScanPage = lazy(() => import('./pages/ScanPage'))
const MyQrPage = lazy(() => import('./pages/MyQrPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const AnnouncementsPage = lazy(() => import('./pages/AnnouncementsPage'))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'))
const OfflinePage = lazy(() => import('./pages/OfflinePage'))
const SuperAdminPage = lazy(() => import('./pages/SuperAdminPage'))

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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App