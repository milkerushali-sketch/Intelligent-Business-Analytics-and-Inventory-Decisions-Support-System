import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from './Sidebar.jsx'
import TopNavbar from './TopNavbar.jsx'
import { NAV_ITEMS } from '../../utils/navigation.js'

function MainLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const { pathname } = useLocation()
  const currentPage = NAV_ITEMS.find((item) => item.to === pathname)
  const pageTitle = currentPage?.label ?? 'Page not found'

  return (
    <div className="min-h-screen bg-[#f5f7fa]">
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
      />
      <div
        className={`min-h-screen transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-[250px]'
        }`}
      >
        <TopNavbar
          onOpenSidebar={() => setMobileSidebarOpen(true)}
          title={pageTitle}
        />
        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 sm:py-7 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export default MainLayout
