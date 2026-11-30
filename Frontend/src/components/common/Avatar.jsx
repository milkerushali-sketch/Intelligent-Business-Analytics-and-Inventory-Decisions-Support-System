function Avatar({ initials = 'BO', className = '' }) {
  return (
    <span
      aria-label="Business Owner"
      className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800 ring-1 ring-inset ring-blue-200 ${className}`}
    >
      {initials}
    </span>
  )
}

export default Avatar
