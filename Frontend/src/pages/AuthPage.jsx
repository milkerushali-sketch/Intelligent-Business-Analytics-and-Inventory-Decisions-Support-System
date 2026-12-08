import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'

function AuthPage({ mode }) {
  const { user, ready, signIn, register, authError } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const isRegistering = mode === 'register'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (!ready) {
    return (
      <main className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Checking your session…
      </main>
    )
  }
  if (user) return <Navigate to="/dashboard" replace />

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (isRegistering) {
        await register({
          email,
          password,
          business_name: businessName,
        })
      } else {
        await signIn({ email, password })
      }
      navigate(location.state?.from?.pathname ?? '/dashboard', { replace: true })
    } catch (requestError) {
      const responseData = requestError.response?.data
      const validationDetails = Object.entries(responseData?.errors ?? {})
        .map(([field, detail]) => `${field.replaceAll('_', ' ')}: ${detail}`)
        .join(' ')
      const message = responseData?.message
        ?? authError
        ?? 'Unable to complete sign-in. Please try again.'
      setError(validationDetails ? `${message} ${validationDetails}` : message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="relative isolate flex min-h-screen overflow-hidden bg-gradient-to-br from-[#dceaf7] via-[#7ba3c7] to-[#0f2439]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 select-none">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_18%_18%,rgba(255,255,255,0.42),transparent_42%),radial-gradient(ellipse_at_86%_78%,rgba(8,28,48,0.45),transparent_48%)]" />
        <svg
          aria-hidden="true"
          className="absolute inset-0 h-full w-full text-white opacity-20"
          fill="none"
          focusable="false"
          preserveAspectRatio="xMidYMid slice"
          viewBox="0 0 1440 900"
        >
          <g stroke="currentColor" strokeWidth="2">
            <path d="M0 690h1440M0 760h1440M115 690V510l130-74 132 74v180M154 690V560h72v130M263 690V548h78v142" />
            <path d="M421 690V548h178v142M421 578h178M421 610h178M421 642h178M464 548v142M511 548v142M558 548v142" />
            <path d="M690 690V525h180v165M690 562h180M690 601h180M690 640h180M735 525v165M780 525v165M825 525v165" />
            <path d="M978 690h270V550h-82l-44-44h-89l-55 44v140ZM1034 550v-44M1186 550v-44M1018 690a27 27 0 1 0 54 0M1152 690a27 27 0 1 0 54 0" />
            <path d="M100 385h198M100 385l30-30M100 385l30 30M1340 300h-198M1340 300l-30-30M1340 300l-30 30" />
            <path d="m160 285 86-55 76 24 74-82 76 30 80-60M552 142h42v42" />
            <path d="M700 250h170M700 250v-92h170v92M726 223l34-36 32 19 40-48" />
            <path d="m936 270 58-48 54 22 58-70 58 22 68-56" />
          </g>
          <g fill="currentColor">
            <circle cx="160" cy="285" r="7" />
            <circle cx="246" cy="230" r="7" />
            <circle cx="322" cy="254" r="7" />
            <circle cx="396" cy="172" r="7" />
            <circle cx="472" cy="202" r="7" />
            <circle cx="552" cy="142" r="7" />
            <circle cx="760" cy="187" r="6" />
            <circle cx="792" cy="206" r="6" />
            <circle cx="832" cy="158" r="6" />
            <circle cx="994" cy="222" r="7" />
            <circle cx="1048" cy="244" r="7" />
            <circle cx="1106" cy="174" r="7" />
            <circle cx="1164" cy="196" r="7" />
            <circle cx="1232" cy="140" r="7" />
          </g>
        </svg>
      </div>

      <header className="absolute inset-x-0 top-0 z-20 hidden border-b border-white/25 bg-white/10 px-8 py-4 backdrop-blur-md md:block lg:px-14">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-wide text-[#112132]">
            Inventory Decisions
          </span>
          <nav aria-label="Main navigation" className="flex items-center gap-8 text-sm font-medium text-slate-800">
            <span>Home</span>
            <span>About</span>
            <span>Services</span>
            <span>Contact</span>
          </nav>
          <span className="rounded-lg border border-slate-700/70 px-5 py-2 text-sm font-semibold text-[#112132]">
            {isRegistering ? 'Sign in' : 'Register'}
          </span>
        </div>
      </header>

      <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between border-b border-white/25 bg-white/10 px-4 py-4 backdrop-blur-md md:hidden">
        <svg aria-hidden="true" className="size-6 text-[#112132]" fill="none" viewBox="0 0 24 24">
          <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
        </svg>
        <span className="text-sm font-bold tracking-wide text-[#112132]">Inventory Decisions</span>
        <svg aria-hidden="true" className="size-6 text-[#112132]" fill="none" viewBox="0 0 24 24">
          <circle cx="12" cy="8" r="3.25" stroke="currentColor" strokeWidth="1.7" />
          <path d="M5.5 20c.5-3.1 2.8-5 6.5-5s6 1.9 6.5 5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
        </svg>
      </header>

      <div className="relative z-10 flex min-h-screen w-full items-center justify-center px-4 pb-8 pt-24 md:pt-28">
        <section className="mx-4 w-full max-w-md rounded-2xl border border-white/60 bg-white/45 p-8 shadow-xl backdrop-blur-md">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-700">
              Inventory Decisions
            </p>
            <h1 className="mt-3 text-center text-3xl font-bold tracking-tight text-[#112132]">
              {isRegistering ? 'Create your workspace' : 'Sign in'}
            </h1>
            <p className="mt-2 text-center text-sm leading-6 text-slate-800">
              {isRegistering
                ? 'Registration creates a new business workspace and its owner membership.'
                : 'Sign in to access your authorized business workspace.'}
            </p>
          </div>
          <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
            {isRegistering && (
              <label className="block text-sm font-semibold text-slate-800">
                <span>Business name</span>
                <span className="relative mt-1.5 block">
                  <input
                    autoComplete="organization"
                    className="w-full border-b-2 border-slate-700/70 bg-transparent py-2.5 pr-8 text-slate-900 outline-none transition-colors placeholder:text-slate-700 focus:border-slate-900"
                    maxLength={200}
                    onChange={(event) => setBusinessName(event.target.value)}
                    required
                    value={businessName}
                  />
                  <svg aria-hidden="true" className="pointer-events-none absolute right-1 top-1/2 size-5 -translate-y-1/2 text-slate-700" fill="none" viewBox="0 0 24 24">
                    <path d="M3.5 20.5h17M5.5 20V5.5h13V20M9 9h2m2 0h2M9 13h2m2 0h2M9 17h2m2 0h2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
                  </svg>
                </span>
              </label>
            )}
            <label className="block text-sm font-semibold text-slate-800">
              <span>Email</span>
              <span className="relative mt-1.5 block">
                <input
                  autoComplete="email"
                  className="w-full border-b-2 border-slate-700/70 bg-transparent py-2.5 pr-8 text-slate-900 outline-none transition-colors placeholder:text-slate-700 focus:border-slate-900"
                  maxLength={254}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  type="email"
                  value={email}
                />
                <svg aria-hidden="true" className="pointer-events-none absolute right-1 top-1/2 size-5 -translate-y-1/2 text-slate-700" fill="none" viewBox="0 0 24 24">
                  <rect height="14" rx="2" stroke="currentColor" strokeWidth="1.6" width="18" x="3" y="5" />
                  <path d="m4 7 8 6 8-6" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
                </svg>
              </span>
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              <span>Password</span>
              <span className="relative mt-1.5 block">
                <input
                  autoComplete={isRegistering ? 'new-password' : 'current-password'}
                  className="w-full border-b-2 border-slate-700/70 bg-transparent py-2.5 pr-8 text-slate-900 outline-none transition-colors placeholder:text-slate-700 focus:border-slate-900"
                  minLength={isRegistering ? 12 : undefined}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type="password"
                  value={password}
                />
                <svg aria-hidden="true" className="pointer-events-none absolute right-1 top-1/2 size-5 -translate-y-1/2 text-slate-700" fill="none" viewBox="0 0 24 24">
                  <rect height="10" rx="2" stroke="currentColor" strokeWidth="1.6" width="14" x="5" y="10" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
                </svg>
              </span>
            </label>
            {(error || authError) && (
              <p className="rounded-lg border border-rose-200/80 bg-rose-950/85 px-4 py-3 text-sm leading-5 text-white shadow-md" role="alert">
                {error || authError}
              </p>
            )}
            <button
              className="w-full rounded-lg bg-[#1a2b3c] py-3 font-semibold text-white shadow-md transition hover:bg-[#111d29] disabled:cursor-not-allowed disabled:opacity-60"
              disabled={submitting}
              type="submit"
            >
              {submitting
                ? 'Please wait…'
                : isRegistering
                  ? 'Create workspace'
                  : 'Sign in'}
            </button>
          </form>
          <button
            className="mt-5 w-full text-center text-sm font-semibold text-slate-800 transition-colors hover:text-slate-950"
            onClick={() => {
              setError('')
              navigate(isRegistering ? '/login' : '/register')
            }}
            type="button"
          >
            {isRegistering
              ? 'Already have an account? Sign in'
              : 'New here? Create a workspace'}
          </button>
        </section>
      </div>
    </main>
  )
}

export default AuthPage
