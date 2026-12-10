import { Navigate, Route, Routes } from 'react-router-dom'
import MainLayout from './components/layout/MainLayout.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import InventoryPage from './pages/InventoryPage.jsx'
import SalesPage from './pages/SalesPage.jsx'
import ForecastingPage from './pages/ForecastingPage.jsx'
import AIAssistantPage from './pages/AIAssistantPage.jsx'
import AnalyticsPage from './pages/AnalyticsPage.jsx'
import ModulePage from './pages/ModulePage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import { MODULE_PAGES } from './utils/navigation.js'
import ProtectedRoute from './components/auth/ProtectedRoute.jsx'
import AuthPage from './pages/AuthPage.jsx'

function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route element={<ProtectedRoute><MainLayout /></ProtectedRoute>}>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        {MODULE_PAGES.map((page) => (
          <Route
            key={page.path}
            path={`/${page.path}`}
            element={
              page.path === 'inventory'
                ? <InventoryPage page={page} />
                : page.path === 'sales'
                  ? <SalesPage page={page} />
                : page.path === 'forecasting'
                  ? <ForecastingPage page={page} />
                : page.path === 'analytics'
                  ? <AnalyticsPage page={page} />
                  : page.path === 'settings'
                    ? <SettingsPage page={page} />
                  : page.path === 'ai-assistant'
                    ? <AIAssistantPage page={page} />
                  : <ModulePage page={page} />
            }
          />
        ))}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

export default App
