function PageHeader({ title, description, icon: Icon, action }) {
  return (
    <header className="flex flex-col gap-5 border-b border-slate-200 pb-6 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 items-start gap-4">
        {Icon && (
          <span className="mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-brand-100 bg-brand-50 text-brand-700">
            <Icon aria-hidden="true" size={21} strokeWidth={1.8} />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">
            {title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500 sm:text-[15px]">
            {description}
          </p>
        </div>
      </div>
      {action}
    </header>
  )
}

export default PageHeader
