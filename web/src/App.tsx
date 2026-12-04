import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout } from './components/Layout'
import { Loading } from './components/ui'
import { AuthProvider, EventsProvider, useAuth } from './lib/state'
import Landing from './pages/Landing'
import { Privacy, Terms } from './pages/Legal'
import Login from './pages/Login'

const Overview = lazy(() => import('./pages/Overview'))
const Live = lazy(() => import('./pages/Live'))
const Activity = lazy(() => import('./pages/Activity'))
const Alerts = lazy(() => import('./pages/Alerts'))
const Recordings = lazy(() => import('./pages/Recordings'))
const People = lazy(() => import('./pages/People'))
const Spaces = lazy(() => import('./pages/Spaces'))
const Cameras = lazy(() => import('./pages/Cameras'))
const Billing = lazy(() => import('./pages/Billing'))
const Account = lazy(() => import('./pages/Account'))
const Agent = lazy(() => import('./pages/Agent'))
const GetApp = lazy(() => import('./pages/GetApp'))

function RequireAuth({ children, needsPlan = true }: { children: ReactNode; needsPlan?: boolean }) {
  const { user, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <Loading />
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />
  if (needsPlan && !user.subscribed) return <Navigate to="/app/billing" replace />
  return <>{children}</>
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/get-app" element={<GetApp />} />
            <Route path="/camera" element={<Agent />} />
            <Route
              path="/app"
              element={
                <RequireAuth needsPlan={false}>
                  <EventsProvider>
                    <AppLayout />
                  </EventsProvider>
                </RequireAuth>
              }
            >
              <Route index element={<RequireAuth><Overview /></RequireAuth>} />
              <Route path="live" element={<RequireAuth><Live /></RequireAuth>} />
              <Route path="live/:id" element={<RequireAuth><Live /></RequireAuth>} />
              <Route path="activity" element={<RequireAuth><Activity /></RequireAuth>} />
              <Route path="alerts" element={<RequireAuth><Alerts /></RequireAuth>} />
              <Route path="recordings" element={<RequireAuth><Recordings /></RequireAuth>} />
              <Route path="people" element={<RequireAuth><People /></RequireAuth>} />
              <Route path="spaces" element={<RequireAuth><Spaces /></RequireAuth>} />
              <Route path="zones" element={<Navigate to="/app/spaces" replace />} />
              <Route path="cameras" element={<RequireAuth><Cameras /></RequireAuth>} />
              <Route path="billing" element={<Billing />} />
              <Route path="account" element={<Account />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  )
}
