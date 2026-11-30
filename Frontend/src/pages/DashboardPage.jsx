import { Boxes } from 'lucide-react'
import Badge from '../components/common/Badge.jsx'
import Card from '../components/common/Card.jsx'

function DashboardPage() {
  return (
    <div>
      <Card className="overflow-hidden">
        <div className="grid items-center gap-8 px-6 py-9 sm:px-10 sm:py-11 lg:min-h-[320px] lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)] lg:gap-10 lg:px-12">
          <div className="max-w-2xl">
            <Badge variant="teal">
              <span className="size-1.5 rounded-full bg-accent-500" />
              Business overview
            </Badge>
            <h1 className="mt-6 text-[28px] font-semibold leading-tight tracking-tight text-ink sm:text-3xl">
              Good morning, Business Owner
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-7 text-slate-500 sm:text-[15px]">
              A unified workspace for understanding inventory, sales, and
              business performance—so you can see the full picture and make
              informed decisions.
            </p>
          </div>

          <div
            aria-hidden="true"
            className="relative hidden h-[220px] items-center justify-center overflow-hidden rounded-card bg-brand-50/70 sm:flex"
          >
            <span className="absolute size-48 rounded-full border border-brand-100" />
            <span className="absolute size-36 rounded-full border border-brand-100" />
            <span className="absolute left-[24%] top-[22%] size-2.5 rounded-full bg-accent-400" />
            <span className="absolute bottom-[22%] right-[22%] size-3 rounded-full bg-brand-400" />
            <span className="relative inline-flex size-24 items-center justify-center rounded-card border border-brand-100 bg-white text-brand-700 shadow-card">
              <Boxes size={42} strokeWidth={1.6} />
            </span>
          </div>
        </div>
      </Card>
    </div>
  )
}

export default DashboardPage
