import Badge from './Badge.jsx'
import Card from './Card.jsx'

function EmptyState({ icon: Icon, title, description }) {
  return (
    <Card className="flex min-h-[280px] flex-col items-center justify-center px-6 py-10 text-center sm:min-h-[320px]">
      <span className="inline-flex size-14 items-center justify-center rounded-card border border-brand-100 bg-brand-50 text-brand-700">
        <Icon aria-hidden="true" size={25} strokeWidth={1.7} />
      </span>
      <Badge className="mt-5" variant="planned">
        Coming in a later stage
      </Badge>
      <h2 className="mt-4 text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">
        {description}
      </p>
    </Card>
  )
}

export default EmptyState
