import { Navigate, Route, Routes } from 'react-router-dom'
import MainLayout from './components/layout/MainLayout.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import InventoryPage from './pages/InventoryPage.jsx'
import SalesPage from './pages/SalesPage.jsx'
import ForecastingPage from './pages/ForecastingPage.jsx'
import ModulePage from './pages/ModulePage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import { MODULE_PAGES } from './utils/navigation.js'

function App() {
  return (
    <Routes>
      <Route element={<MainLayout />}>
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
                  : page.path === 'settings'
                    ? <SettingsPage page={page} />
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
