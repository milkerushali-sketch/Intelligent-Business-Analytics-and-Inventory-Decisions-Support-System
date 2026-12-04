import { Monitor, Moon, Sun } from 'lucide-react'
import Card from '../components/common/Card.jsx'
import PageHeader from '../components/common/PageHeader.jsx'
import { useTheme } from '../hooks/useTheme.js'

const THEME_OPTIONS = [
  {
    value: 'light',
    label: 'Light Mode',
    description: 'A bright workspace for daytime use.',
    icon: Sun,
  },
  {
    value: 'dark',
    label: 'Dark Mode',
    description: 'A low-light appearance with readable contrast.',
    icon: Moon,
  },
  {
    value: 'system',
    label: 'System Default',
    description: 'Automatically follow your device appearance.',
    icon: Monitor,
  },
]

function SettingsPage({ page }) {
  const {
    persistenceError,
    preference,
    resolvedTheme,
    setPreference,
  } = useTheme()

  return (
    <div className="space-y-6">
      <PageHeader
        description={page.description}
        icon={page.icon}
        title={page.title}
      />

      <Card className="max-w-4xl p-5 sm:p-7">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Appearance</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Choose how Business Analytics System looks on this device.
            Light and dark selections are saved in this browser.
          </p>
        </div>

        <fieldset className="mt-6">
          <legend className="mb-3 text-sm font-medium text-slate-700">
            Theme preference
          </legend>
          <div className="grid gap-3 md:grid-cols-3">
            {THEME_OPTIONS.map(({ value, label, description, icon: Icon }) => {
              const selected = preference === value
              return (
                <label
                  className={`flex min-h-36 cursor-pointer gap-3 rounded-card border p-4 transition-colors ${
                    selected
                      ? 'border-brand-300 bg-brand-50'
                      : 'border-border bg-white hover:bg-slate-50'
                  }`}
                  key={value}
                >
                  <input
                    checked={selected}
                    className="mt-1 size-4 shrink-0 accent-brand-700"
                    name="theme-preference"
                    onChange={() => setPreference(value)}
                    type="radio"
                    value={value}
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Icon aria-hidden="true" className="text-brand-700" size={17} />
                      {label}
                    </span>
                    <span className="mt-2 block text-sm leading-5 text-slate-500">
                      {description}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>

        <p className="mt-5 text-sm text-slate-600" role="status">
          Current appearance: <span className="font-semibold text-slate-900">
            {resolvedTheme === 'dark' ? 'Dark' : 'Light'}
          </span>
          {preference === 'system' && ' (following your device)'}
        </p>
        {persistenceError && (
          <p
            className="mt-4 rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
            role="status"
          >
            {persistenceError}
          </p>
        )}
      </Card>
    </div>
  )
}

export default SettingsPage
