const styles = {
  planned: 'bg-brand-50 text-brand-700 ring-brand-100',
  neutral: 'bg-slate-100 text-slate-600 ring-slate-200',
  teal: 'bg-accent-50 text-accent-700 ring-accent-100',
}

function Badge({ children, variant = 'neutral', className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-control px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${styles[variant]} ${className}`}
    >
      {children}
    </span>
  )
}

export default Badge
