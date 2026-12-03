import { useEffect, useState } from 'react'
import { AlertTriangle, Boxes, CircleAlert, PackagePlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import Badge from '../components/common/Badge.jsx'
import Card from '../components/common/Card.jsx'
import { getAlertSummary, getApiErrorMessage } from '../services/inventoryApi.js'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim() ?? ''
const BUSINESS_ID = import.meta.env.VITE_BUSINESS_ID?.trim() ?? ''
const BUSINESS_ID_PATTERN = /^[1-9]\d{0,18}$/

function InventoryStat({ label, value, icon: Icon, tone }) {
  const toneClass = {
    brand: 'bg-brand-50 text-brand-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
    teal: 'bg-accent-50 text-accent-700',
  }[tone]
  return (
    <div className="flex items-center justify-between gap-3 rounded-control border border-border bg-white p-4">
      <div>
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      </div>
      <span className={`inline-flex size-10 shrink-0 items-center justify-center rounded-control ${toneClass}`}>
        <Icon aria-hidden="true" size={19} />
      </span>
    </div>
  )
}

function DashboardPage() {
  const inventoryConfigured = Boolean(API_BASE_URL && BUSINESS_ID_PATTERN.test(BUSINESS_ID))
  const [inventory, setInventory] = useState(null)
  const [inventoryError, setInventoryError] = useState('')
  const [inventoryLoading, setInventoryLoading] = useState(inventoryConfigured)

  useEffect(() => {
    let active = true
    if (!inventoryConfigured) return undefined

    getAlertSummary(BUSINESS_ID)
      .then((summary) => {
        if (active) setInventory(summary)
      })
      .catch((error) => {
        if (active) setInventoryError(getApiErrorMessage(error))
      })
      .finally(() => {
        if (active) setInventoryLoading(false)
      })

    return () => { active = false }
  }, [inventoryConfigured])

  return (
    <div className="space-y-6">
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

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge variant="teal">
              <span className="size-1.5 rounded-full bg-accent-500" />
              Live inventory
            </Badge>
            <h2 className="mt-3 text-lg font-semibold text-slate-900">Inventory overview</h2>
            <p className="mt-1 text-sm text-slate-500">Current stock and replenishment figures from your inventory API.</p>
          </div>
          <Link className="text-sm font-semibold text-brand-700 hover:text-brand-800" to="/inventory">
            Open inventory →
          </Link>
        </div>

        {inventoryError && (
          <p className="mt-4 rounded-control border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
            {inventoryError}
          </p>
        )}
        {!inventoryConfigured && (
          <p className="mt-4 rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
            Configure VITE_API_BASE_URL and VITE_BUSINESS_ID in Frontend/.env to load inventory statistics.
          </p>
        )}

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <InventoryStat icon={Boxes} label="Total products" tone="brand" value={inventoryLoading ? '…' : (inventory?.total_active_products ?? '—')} />
          <InventoryStat icon={AlertTriangle} label="Low stock" tone="amber" value={inventoryLoading ? '…' : (inventory?.total_low_stock_products ?? '—')} />
          <InventoryStat icon={CircleAlert} label="Out of stock" tone="rose" value={inventoryLoading ? '…' : (inventory?.total_out_of_stock_products ?? '—')} />
          <InventoryStat icon={PackagePlus} label="Requiring replenishment" tone="teal" value={inventoryLoading ? '…' : (inventory?.total_requiring_replenishment ?? '—')} />
        </div>
      </Card>
    </div>
  )
}

export default DashboardPage
