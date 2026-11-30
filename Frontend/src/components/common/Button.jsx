import { Link } from 'react-router-dom'

const variants = {
  primary:
    'border border-brand-700 bg-brand-700 text-white hover:border-brand-800 hover:bg-brand-800',
  secondary:
    'border border-border bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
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
  const classes = `inline-flex min-h-10 items-center justify-center gap-2 rounded-control px-4 py-2 text-sm font-semibold transition-[background-color,border-color,color,transform] duration-150 ease-out active:translate-y-px disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`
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
