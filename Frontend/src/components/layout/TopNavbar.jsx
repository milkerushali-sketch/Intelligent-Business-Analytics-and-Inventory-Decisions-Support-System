import { Bell, ChevronDown, Menu } from 'lucide-react'
import { Link } from 'react-router-dom'
import Avatar from '../common/Avatar.jsx'
import SearchInput from '../common/SearchInput.jsx'

function TopNavbar({ title, onOpenSidebar }) {
  return (
    <header className="sticky top-0 z-30 flex h-[72px] items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          aria-label="Open navigation menu"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
          onClick={onOpenSidebar}
          type="button"
        >
          <Menu aria-hidden="true" size={18} />
        </button>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900 sm:text-[15px]">
            {title}
          </p>
          <p className="mt-0.5 hidden text-[11px] text-slate-400 sm:block">
            Workspace <span className="px-1.5 text-slate-300">/</span>{' '}
            <span className="text-slate-500">{title}</span>
          </p>
        </div>
      </div>

      <div className="hidden w-full max-w-[220px] lg:block">
        <SearchInput />
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <button
          aria-label="Notifications, coming soon"
          className="relative inline-flex size-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          type="button"
        >
          <Bell aria-hidden="true" size={18} strokeWidth={1.8} />
          <span className="absolute right-2 top-2 size-1.5 rounded-full bg-teal-500 ring-2 ring-white" />
        </button>
        <span aria-hidden="true" className="hidden h-8 w-px bg-slate-200 sm:block" />
        <details className="group relative">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg p-1.5 transition-colors hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
            <Avatar />
            <span className="hidden text-left sm:block">
              <span className="block text-xs font-semibold text-slate-800">
                Business Owner
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-400">
                Workspace
              </span>
            </span>
            <ChevronDown
              aria-hidden="true"
              className="hidden text-slate-400 transition-transform group-open:rotate-180 sm:block"
              size={15}
            />
          </summary>
          <div className="absolute right-0 top-[calc(100%+8px)] w-52 rounded-lg border border-slate-200 bg-white p-2 shadow-lg shadow-slate-900/10">
            <p className="px-3 py-2 text-xs font-semibold text-slate-500">
              Business Owner
            </p>
            <Link
              className="block rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
              to="/settings"
            >
              Workspace settings
            </Link>
          </div>
        </details>
      </div>
    </header>
  )
}

export default TopNavbar
