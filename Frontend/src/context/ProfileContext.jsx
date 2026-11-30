import { useCallback, useMemo, useState } from 'react'
import { ProfileContext } from './ProfileContext.js'
import {
  createDefaultProfile,
  normalizeProfile,
  PROFILE_STORAGE_KEY,
} from '../utils/profile.js'

function readStoredProfile() {
  try {
    const storedProfile = window.localStorage.getItem(PROFILE_STORAGE_KEY)
    return storedProfile
      ? normalizeProfile(JSON.parse(storedProfile))
      : createDefaultProfile()
  } catch {
    return createDefaultProfile()
  }
}

export function ProfileProvider({ children }) {
  const [profile, setProfile] = useState(readStoredProfile)
  const [persistenceError, setPersistenceError] = useState('')

  const updateProfile = useCallback((nextProfile) => {
    const normalizedProfile = normalizeProfile(nextProfile)
    setProfile(normalizedProfile)
    try {
      window.localStorage.setItem(
        PROFILE_STORAGE_KEY,
        JSON.stringify(normalizedProfile),
      )
      setPersistenceError('')
    } catch {
      setPersistenceError(
        'This browser could not store your profile. Changes will remain available for this session only.',
      )
    }
  }, [])

  const value = useMemo(
    () => ({
      profile,
      persistenceError,
      updateProfile,
    }),
    [profile, persistenceError, updateProfile],
  )

  return (
    <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
  )
}
