const styles = {
  planned: 'bg-blue-50 text-blue-700 ring-blue-100',
  neutral: 'bg-slate-100 text-slate-600 ring-slate-200',
  teal: 'bg-teal-50 text-teal-700 ring-teal-100',
}

function Badge({ children, variant = 'neutral', className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${styles[variant]} ${className}`}
    >
      {children}
    </span>
  )
}

export default Badge
