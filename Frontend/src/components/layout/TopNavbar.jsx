import { Bell, ChevronDown, Menu } from 'lucide-react'
import { Link } from 'react-router-dom'
import Avatar from '../common/Avatar.jsx'
import ProfileSettingsModal from '../profile/ProfileSettingsModal.jsx'
import SearchInput from '../common/SearchInput.jsx'
import { useProfile } from '../../hooks/useProfile.js'
import { useAuth } from '../../hooks/useAuth.js'

function TopNavbar({
  title,
  onOpenSidebar,
  onEditProfile,
  profileEditorOpen,
  onCloseProfileEditor,
}) {
  const { profile } = useProfile()
  const {
    businesses,
    businessId,
    selectBusiness,
    signOut,
    user,
  } = useAuth()

  function openProfileEditor(event) {
    event.currentTarget.closest('details').open = false
    onEditProfile()
  }

  function closeProfileDropdown(event) {
    event.currentTarget.closest('details').open = false
  }

  return (
    <>
      <header className="sticky top-0 z-30 flex h-[72px] items-center justify-between gap-3 border-b border-border bg-white px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button
            aria-label="Open navigation menu"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-control border border-border text-slate-600 transition-colors hover:bg-slate-50 lg:hidden"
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
            aria-label="Notifications (visual only)"
            className="inline-flex size-9 items-center justify-center rounded-control text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            type="button"
          >
            <Bell aria-hidden="true" size={18} strokeWidth={1.8} />
          </button>
          <span aria-hidden="true" className="hidden h-8 w-px bg-slate-200 sm:block" />
          <details className="group relative">
            <summary
              aria-label={`${profile.displayName} profile menu`}
              className="flex cursor-pointer list-none items-center gap-2 rounded-control p-1.5 transition-colors hover:bg-slate-50 [&::-webkit-details-marker]:hidden"
            >
              <Avatar profile={profile} />
              <span className="hidden max-w-36 text-left sm:block">
                <span className="block truncate text-xs font-semibold text-slate-800">
                  {profile.displayName}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-400">
                  Profile
                </span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className="hidden text-slate-400 transition-transform group-open:rotate-180 sm:block"
                size={15}
              />
            </summary>
            <div className="profile-menu absolute right-0 top-[calc(100%+8px)] w-60 rounded-card border border-border bg-white p-2 shadow-popover">
              <div className="flex items-center gap-3 px-3 py-3">
                <Avatar className="size-10" profile={profile} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-800">
                    {profile.displayName}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    {user?.email}
                  </p>
                </div>
              </div>
              {businesses.length > 1 && (
                <label className="block border-t border-border px-3 py-3 text-xs font-medium text-slate-600">
                  Business workspace
                  <select
                    className="mt-1.5 min-h-9 w-full rounded-control border border-border bg-white px-2 text-sm text-slate-800"
                    onChange={(event) => selectBusiness(event.target.value)}
                    value={businessId}
                  >
                    {businesses.map((business) => (
                      <option key={business.business_id} value={business.business_id}>
                        {business.business_name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="space-y-1 border-t border-border pt-2">
                <button
                  className="flex min-h-10 w-full items-center gap-2 rounded-control px-3 text-left text-sm text-slate-700 transition-colors hover:bg-slate-50"
                  onClick={openProfileEditor}
                  type="button"
                >
                  Edit profile
                </button>
                <Link
                  className="flex min-h-10 items-center rounded-control px-3 text-sm text-slate-700 transition-colors hover:bg-slate-50"
                  onClick={closeProfileDropdown}
                  to="/settings"
                >
                  Account settings
                </Link>
                <button
                  aria-label="Log out"
                  className="flex min-h-10 w-full items-center justify-between rounded-control px-3 text-left text-sm text-slate-700 transition-colors hover:bg-slate-50"
                  onClick={(event) => {
                    event.currentTarget.closest('details').open = false
                    signOut()
                  }}
                  type="button"
                >
                  <span>Log out</span>
                </button>
              </div>
            </div>
          </details>
        </div>
      </header>
      {profileEditorOpen && (
        <ProfileSettingsModal onClose={onCloseProfileEditor} />
      )}
    </>
  )
}

export default TopNavbar
