import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import RouteGuard, { AdminGuard, OfficerGuard } from './components/RouteGuard'
import Layout from './components/Layout'
import RouteTitle from './components/RouteTitle'
import LoginPage from './pages/LoginPage'
import SignInPage from './pages/SignInPage'
import RegisterPage from './pages/RegisterPage'
import LinkProfilePage from './pages/LinkProfilePage'
import DashboardPage from './pages/DashboardPage'
import SettingsPage from './pages/SettingsPage'
import AdminPage from './pages/AdminPage'
import OfficerPage from './pages/OfficerPage'
import EventsPage from './pages/EventsPage'
import EventDetailPage from './pages/EventDetailPage'
import ScanPage from './pages/ScanPage'
import MyQrPage from './pages/MyQrPage'
import NotificationsPage from './pages/NotificationsPage'
import AnnouncementsPage from './pages/AnnouncementsPage'
import AnalyticsPage from './pages/AnalyticsPage'
import OfflinePage from './pages/OfflinePage'

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <RouteTitle />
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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App