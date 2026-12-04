import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ThemeContext } from './ThemeContext.js'

const THEME_STORAGE_KEY = 'iba-theme-preference'
const THEME_PREFERENCES = new Set(['light', 'dark', 'system'])

function readPreference() {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    return THEME_PREFERENCES.has(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

function readSystemTheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

function applyTheme(preference, systemTheme) {
  const resolvedTheme = preference === 'system' ? systemTheme : preference
  const root = document.documentElement
  root.dataset.theme = resolvedTheme
  root.dataset.themePreference = preference
  root.style.colorScheme = resolvedTheme
}

export function ThemeProvider({ children }) {
  const [preference, setPreferenceState] = useState(readPreference)
  const [systemTheme, setSystemTheme] = useState(readSystemTheme)
  const [persistenceError, setPersistenceError] = useState('')
  const preferenceRef = useRef(preference)
  const resolvedTheme = preference === 'system' ? systemTheme : preference

  useEffect(() => {
    preferenceRef.current = preference
    applyTheme(preference, systemTheme)
  }, [preference, systemTheme])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = (event) => {
      const nextTheme = event.matches ? 'dark' : 'light'
      setSystemTheme(nextTheme)
      if (preferenceRef.current === 'system') {
        applyTheme('system', nextTheme)
      }
    }
    const updateStoredPreference = (event) => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return
      const nextPreference = THEME_PREFERENCES.has(event.newValue)
        ? event.newValue
        : 'system'
      preferenceRef.current = nextPreference
      setPreferenceState(nextPreference)
      applyTheme(nextPreference, readSystemTheme())
      setPersistenceError('')
    }

    mediaQuery.addEventListener('change', updateSystemTheme)
    window.addEventListener('storage', updateStoredPreference)
    return () => {
      mediaQuery.removeEventListener('change', updateSystemTheme)
      window.removeEventListener('storage', updateStoredPreference)
    }
  }, [])

  const setPreference = useCallback((nextPreference) => {
    if (!THEME_PREFERENCES.has(nextPreference)) {
      throw new RangeError('Theme preference must be light, dark, or system.')
    }
    preferenceRef.current = nextPreference
    setPreferenceState(nextPreference)
    applyTheme(
      nextPreference,
      nextPreference === 'system' ? readSystemTheme() : systemTheme,
    )
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextPreference)
      setPersistenceError('')
    } catch {
      setPersistenceError(
        'Theme changes apply for this session, but this browser could not save the preference.',
      )
    }
  }, [systemTheme])

  const value = useMemo(
    () => ({
      preference,
      resolvedTheme,
      persistenceError,
      setPreference,
    }),
    [preference, resolvedTheme, persistenceError, setPreference],
  )

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  )
}
