import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../services/api.js'
import AuthContext from './AuthContext.jsx'

function accountState(payload) {
  return {
    user: payload.user,
    businesses: payload.businesses ?? [],
    businessId: payload.businesses?.[0]?.business_id ?? '',
  }
}

export function AuthProvider({ children }) {
  const [account, setAccount] = useState(null)
  const [selectedBusinessId, setSelectedBusinessId] = useState('')
  const [ready, setReady] = useState(false)
  const [authError, setAuthError] = useState('')

  const clearAccount = useCallback(() => {
    setAccount(null)
    setSelectedBusinessId('')
  }, [])

  const updateAccount = useCallback((payload) => {
    const nextAccount = accountState(payload)
    setAccount(nextAccount)
    setSelectedBusinessId((current) => (
      nextAccount.businesses.some((business) => business.business_id === current)
        ? current
        : nextAccount.businessId
    ))
  }, [])

  useEffect(() => {
    let active = true
    const handleUnauthorized = () => {
      if (active) clearAccount()
    }

    window.addEventListener('auth:unauthorized', handleUnauthorized)
    async function restoreSession() {
      try {
        await api.get('/auth/csrf')
        const response = await api.get('/auth/me')
        if (active) updateAccount(response.data)
      } catch (error) {
        if (active && error.response?.status !== 401) {
          setAuthError('Unable to verify your session. Check the API connection.')
        }
      } finally {
        if (active) setReady(true)
      }
    }

    restoreSession()
    return () => {
      active = false
      window.removeEventListener('auth:unauthorized', handleUnauthorized)
    }
  }, [clearAccount, updateAccount])

  const signIn = useCallback(async (credentials) => {
    setAuthError('')
    const response = await api.post('/auth/login', credentials)
    updateAccount(response.data)
  }, [updateAccount])

  const register = useCallback(async (details) => {
    setAuthError('')
    const response = await api.post('/auth/register', details)
    updateAccount(response.data)
  }, [updateAccount])

  const selectBusiness = useCallback((id) => {
    if (account?.businesses.some((business) => business.business_id === id)) {
      setSelectedBusinessId(id)
    }
  }, [account])

  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout')
      setAuthError('')
    } catch {
      setAuthError('The server could not confirm logout. Your local session was cleared.')
    } finally {
      clearAccount()
    }
  }, [clearAccount])

  const value = useMemo(() => ({
    ...account,
    businessId: selectedBusinessId || account?.businessId || '',
    ready,
    authError,
    signIn,
    register,
    signOut,
    selectBusiness,
  }), [account, authError, ready, register, selectBusiness, signIn, signOut, selectedBusinessId])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
