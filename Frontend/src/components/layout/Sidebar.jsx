import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react'
import { NavLink } from 'react-router-dom'
import Avatar from '../common/Avatar.jsx'
import { NAV_ITEMS } from '../../utils/navigation.js'

function Sidebar({
  collapsed,
  mobileOpen,
  onCloseMobile,
  onToggleCollapsed,
}) {
  return (
    <>
      {mobileOpen && (
        <button
          aria-label="Close navigation menu"
          className="fixed inset-0 z-40 bg-slate-950/45 lg:hidden"
          onClick={onCloseMobile}
          type="button"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col border-r border-slate-800 bg-[#101b2d] text-slate-300 transition-[width,transform] duration-200 lg:w-[250px] ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${collapsed ? 'lg:w-[76px]' : ''}`}
      >
        <div className="flex h-[72px] shrink-0 items-center gap-3 border-b border-white/10 px-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm shadow-blue-950/30">
            <BarChart3 aria-hidden="true" size={20} strokeWidth={2.2} />
          </span>
          <div className={`min-w-0 flex-1 ${collapsed ? 'lg:hidden' : ''}`}>
            <p className="truncate text-sm font-semibold tracking-wide text-white">
              Business Analytics
            </p>
            <p className="mt-0.5 truncate text-[11px] text-slate-400">
              Inventory &amp; Decision Support
            </p>
          </div>
          <button
            aria-label="Close navigation"
            className="ml-auto rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            onClick={onCloseMobile}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>

        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-6">
          <p
            className={`mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 ${
              collapsed ? 'lg:sr-only' : ''
            }`}
          >
            Workspace
          </p>
          <ul className="space-y-1">
            {NAV_ITEMS.map(({ label, to, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  aria-label={collapsed ? label : undefined}
                  className={({ isActive }) =>
                    `group flex min-h-10 items-center gap-3 rounded-lg border-l-2 px-3 text-[13px] font-medium transition-colors ${
                      isActive
                        ? 'border-blue-400 bg-white/10 text-white'
                        : 'border-transparent text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
                    } ${collapsed ? 'lg:justify-center lg:px-0' : ''}`
                  }
                  onClick={onCloseMobile}
                  title={collapsed ? label : undefined}
                  to={to}
                >
                  <Icon
                    aria-hidden="true"
                    className="shrink-0"
                    size={18}
                    strokeWidth={1.8}
                  />
                  <span className={collapsed ? 'lg:hidden' : ''}>{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="shrink-0 border-t border-white/10 p-3">
          <div className={`flex items-center gap-3 rounded-lg px-2 py-2 ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
            <Avatar className="size-8 bg-slate-700 text-slate-100 ring-slate-600" />
            <div className={`min-w-0 flex-1 ${collapsed ? 'lg:hidden' : ''}`}>
              <p className="truncate text-xs font-semibold text-slate-100">
                Business Owner
              </p>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                Workspace
              </p>
            </div>
          </div>
          <button
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="mt-2 hidden h-9 w-full items-center justify-center gap-2 rounded-lg text-xs text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white lg:flex"
            onClick={onToggleCollapsed}
            type="button"
          >
            {collapsed ? (
              <ChevronRight aria-hidden="true" size={16} />
            ) : (
              <>
                <ChevronLeft aria-hidden="true" size={16} />
                <span>Collapse sidebar</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  )
}

export default Sidebar
