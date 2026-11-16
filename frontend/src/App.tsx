import { Route, Routes } from 'react-router'
import PreLoginPage from './pages/PreLoginPage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import OnboardingPage from './pages/OnboardingPage'
import DashboardPage from './pages/DashboardPage'
import InvitationPage from './pages/InvitationPage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<PreLoginPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/invite/:token" element={<InvitationPage />} />
      <Route path="/onboarding" element={<OnboardingPage />} />
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/projects" element={<DashboardPage />} />
      <Route path="/projects/:projectId" element={<DashboardPage />} />
      <Route path="/users" element={<DashboardPage />} />
      <Route path="/reports" element={<DashboardPage />} />
      <Route path="/settings" element={<DashboardPage />} />
      <Route path="/settings/*" element={<DashboardPage />} />
      <Route path="/notifications" element={<DashboardPage />} />
      <Route path="/chat" element={<DashboardPage />} />
      <Route path="/calendar" element={<DashboardPage />} />
      <Route path="*" element={<PreLoginPage />} />
    </Routes>
  )
}
