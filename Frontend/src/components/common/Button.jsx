import { Link } from 'react-router-dom'

const variants = {
  primary:
    'border border-blue-700 bg-blue-700 text-white hover:border-blue-800 hover:bg-blue-800',
  secondary:
    'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
  ghost: 'border border-transparent text-slate-600 hover:bg-slate-100',
}

function Button({
  children,
  className = '',
  icon: Icon,
  to,
  variant = 'primary',
  ...props
}) {
  const classes = `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${variants[variant]} ${className}`
  const content = (
    <>
      {children}
      {Icon && <Icon aria-hidden="true" size={16} strokeWidth={2} />}
    </>
  )

  if (to) {
    return (
      <Link className={classes} to={to} {...props}>
        {content}
      </Link>
    )
  }

  return (
    <button className={classes} type="button" {...props}>
      {content}
    </button>
  )
}

export default Button
