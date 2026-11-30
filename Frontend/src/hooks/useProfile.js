import { useContext } from 'react'
import { ProfileContext } from '../context/ProfileContext.js'

export function useProfile() {
  const context = useContext(ProfileContext)
  if (!context) {
    throw new Error('useProfile must be used within a ProfileProvider')
  }
  return context
}
