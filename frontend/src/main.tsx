import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App'
import { NotificationsProvider } from './components/feedback/Notifications'
import { AuthSessionProvider } from './features/auth/AuthSession'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <NotificationsProvider><AuthSessionProvider><App /></AuthSessionProvider></NotificationsProvider>
    </BrowserRouter>
  </StrictMode>,
)
