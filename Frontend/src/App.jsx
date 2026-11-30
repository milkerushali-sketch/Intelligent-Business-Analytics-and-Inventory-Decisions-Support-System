import { Route, Routes } from 'react-router-dom'
import { apiBaseUrl } from './services/api.js'

function SetupPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-16 text-slate-900">
      <section className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-12">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-600">
          Business Analytics System
        </p>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">
          Frontend foundation is ready
        </h1>
        <p className="mt-4 leading-7 text-slate-600">
          This is the initial application shell. Product features and backend
          integrations have not been implemented yet.
        </p>
        <div className="mt-8 rounded-xl bg-slate-50 p-5">
          <p className="text-sm font-medium text-slate-700">API base URL</p>
          <code className="mt-2 block break-all text-sm text-slate-600">
            {apiBaseUrl || 'Not configured'}
          </code>
          <p className="mt-3 text-sm text-slate-500">
            No API requests are made by this setup.
          </p>
        </div>
      </section>
    </main>
  )
}

function NotFoundPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 text-slate-900">
      <section className="text-center">
        <h1 className="text-3xl font-semibold">Page not found</h1>
        <p className="mt-3 text-slate-600">
          The requested page does not exist.
        </p>
      </section>
    </main>
  )
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<SetupPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export default App
