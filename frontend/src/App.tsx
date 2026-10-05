import { Route, Routes } from 'react-router'
import PreLoginPage from './pages/PreLoginPage'
import LoginPage from './pages/LoginPage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<PreLoginPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="*" element={<PreLoginPage />} />
    </Routes>
  )
}
