import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  CircleAlert,
  PackagePlus,
  ShoppingCart,
  TrendingUp,
  Truck,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import Badge from '../components/common/Badge.jsx'
import Card from '../components/common/Card.jsx'
import {
  getAnalyticsOverview,
  getSalesTrends,
  getStockMovementAnalytics,
  getTopProducts,
} from '../services/analyticsApi.js'
import {
  apiBaseUrl,
  apiConfigurationError,
} from '../services/api.js'
import { getApiErrorMessage } from '../services/inventoryApi.js'
import { useAuth } from '../hooks/useAuth.js'

const BUSINESS_ID_PATTERN = /^[1-9]\d{0,18}$/

function localDate(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function initialDateRange() {
  const end = new Date()
  const start = new Date(end)
  start.setDate(start.getDate() - 29)
  return { startDate: localDate(start), endDate: localDate(end) }
}

function formatCurrency(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (!Number.isFinite(Number(value))) return '—'
  const amount = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value))
  return `₹${amount}`
}

function formatUnits(value) {
  if (!Number.isFinite(Number(value))) return '—'
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(Number(value))
}

function formatPeriod(value, granularity) {
  const datePart = String(value).slice(0, 10)
  const date = new Date(`${datePart}T00:00:00`)
  return new Intl.DateTimeFormat(undefined, granularity === 'month'
    ? { month: 'short', year: '2-digit' }
    : { month: 'short', day: 'numeric' }).format(date)
}

function MetricCard({ label, value, icon: Icon, tone, caption }) {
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
        {caption && <p className="mt-1 text-xs text-slate-500">{caption}</p>}
      </div>
      <span className={`inline-flex size-10 shrink-0 items-center justify-center rounded-control ${toneClass}`}>
        <Icon aria-hidden="true" size={19} />
      </span>
    </div>
  )
}

function ChartEmpty({ children }) {
  return (
    <div className="flex h-[280px] items-center justify-center rounded-control border border-dashed border-border px-6 text-center text-sm text-slate-500">
      {children}
    </div>
  )
}

function DashboardPage() {
  const { businessId: BUSINESS_ID } = useAuth()
  const inventoryConfigured = Boolean(
    apiBaseUrl && BUSINESS_ID_PATTERN.test(BUSINESS_ID),
  )
  const [period, setPeriod] = useState(initialDateRange)
  const [granularity, setGranularity] = useState('day')
  const [analytics, setAnalytics] = useState(null)
  const [analyticsError, setAnalyticsError] = useState('')
  const [analyticsLoading, setAnalyticsLoading] = useState(inventoryConfigured)
  const periodError = period.startDate && period.endDate && period.startDate > period.endDate
    ? 'Start date must be on or before end date.'
    : ''
  const { startDate, endDate } = period

  function updatePeriod(field, value) {
    const nextPeriod = { ...period, [field]: value }
    const hasInvalidRange = nextPeriod.startDate
      && nextPeriod.endDate
      && nextPeriod.startDate > nextPeriod.endDate
    setPeriod(nextPeriod)
    setAnalytics(null)
    setAnalyticsError('')
    setAnalyticsLoading(inventoryConfigured && !hasInvalidRange)
  }

  useEffect(() => {
    let active = true
    if (!inventoryConfigured || periodError) return () => { active = false }

    Promise.all([
      getAnalyticsOverview(BUSINESS_ID, { startDate, endDate }),
      getSalesTrends(BUSINESS_ID, { startDate, endDate }, granularity),
      getTopProducts(BUSINESS_ID, { startDate, endDate }),
      getStockMovementAnalytics(BUSINESS_ID, { startDate, endDate }, granularity),
    ])
      .then(([overview, salesTrends, topProducts, stockMovements]) => {
        if (active) {
          setAnalytics({
            overview,
            salesTrends,
            topProducts: topProducts.data,
            stockMovements,
          })
        }
      })
      .catch((error) => {
        if (active) setAnalyticsError(getApiErrorMessage(error))
      })
      .finally(() => {
        if (active) setAnalyticsLoading(false)
      })

    return () => { active = false }
  }, [inventoryConfigured, BUSINESS_ID, startDate, endDate, granularity, periodError])

  const topProducts = useMemo(
    () => (analytics?.topProducts ?? []).filter((product) => Number(product.sales_revenue) > 0),
    [analytics?.topProducts],
  )
  const salesTrends = analytics?.salesTrends.data ?? []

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
              Business intelligence
            </Badge>
            <h2 className="mt-3 text-lg font-semibold text-slate-900">Business overview</h2>
            <p className="mt-1 text-sm text-slate-500">
              Inventory is a current snapshot; sales and stock movements use the selected period.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="text-xs font-medium text-slate-600">
              Start date
              <input
                className="mt-1 block w-full rounded-control border border-border bg-white px-3 py-2 text-sm text-slate-800"
                type="date"
                value={startDate}
                onChange={(event) => updatePeriod('startDate', event.target.value)}
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              End date
              <input
                className="mt-1 block w-full rounded-control border border-border bg-white px-3 py-2 text-sm text-slate-800"
                type="date"
                value={endDate}
                onChange={(event) => updatePeriod('endDate', event.target.value)}
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Trend interval
              <select
                className="mt-1 block w-full rounded-control border border-border bg-white px-3 py-2 text-sm text-slate-800"
                value={granularity}
                onChange={(event) => {
                  setGranularity(event.target.value)
                  setAnalytics(null)
                  setAnalyticsError('')
                  setAnalyticsLoading(inventoryConfigured && !periodError)
                }}
              >
                <option value="day">Daily</option>
                <option value="month">Monthly</option>
              </select>
            </label>
            <Link
              className="self-end pb-2 text-sm font-semibold text-brand-700 hover:text-brand-800"
              to="/inventory"
            >
              Manage inventory →
            </Link>
          </div>
        </div>

        {periodError && (
          <p className="mt-4 rounded-control border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
            {periodError}
          </p>
        )}
        {!inventoryConfigured && (
          <p className="mt-4 rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
            {!BUSINESS_ID
              ? 'Sign in with an authorized business workspace to load business analytics.'
              : !apiBaseUrl
                ? apiConfigurationError.message
                : 'The selected business workspace ID is invalid.'}
          </p>
        )}
        {analyticsError && (
          <p className="mt-4 rounded-control border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
            {analyticsError}
          </p>
        )}

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            caption="Completed transactions in period"
            icon={TrendingUp}
            label="Sales revenue"
            tone="brand"
            value={analyticsLoading ? '…' : formatCurrency(analytics?.overview.completed_sales_revenue)}
          />
          <MetricCard
            caption="Completed only"
            icon={ShoppingCart}
            label="Sales transactions"
            tone="teal"
            value={analyticsLoading ? '…' : (analytics?.overview.completed_sales ?? '—')}
          />
          <MetricCard
            caption="Completed only"
            icon={BarChart3}
            label="Average transaction"
            tone="brand"
            value={analyticsLoading ? '…' : formatCurrency(analytics?.overview.average_transaction_value)}
          />
          <MetricCard
            caption="Current catalogue"
            icon={Boxes}
            label="Total products"
            tone="brand"
            value={analyticsLoading ? '…' : (analytics?.overview.total_products ?? '—')}
          />
          <MetricCard
            caption="Current stock snapshot"
            icon={AlertTriangle}
            label="Low stock"
            tone="amber"
            value={analyticsLoading ? '…' : (analytics?.overview.low_stock_products ?? '—')}
          />
          <MetricCard
            caption="Current stock snapshot"
            icon={CircleAlert}
            label="Out of stock"
            tone="rose"
            value={analyticsLoading ? '…' : (analytics?.overview.out_of_stock_products ?? '—')}
          />
          <MetricCard
            caption="Low stock plus out of stock"
            icon={PackagePlus}
            label="Requiring replenishment"
            tone="amber"
            value={analyticsLoading ? '…' : (analytics?.overview.products_requiring_replenishment ?? '—')}
          />
          <MetricCard
            caption="Current stock × purchase price"
            icon={Boxes}
            label="Inventory purchase-cost value"
            tone="teal"
            value={analyticsLoading ? '…' : formatCurrency(analytics?.overview.inventory_purchase_cost_value)}
          />
          <MetricCard
            caption="Selected period"
            icon={Truck}
            label="Stock received"
            tone="teal"
            value={analyticsLoading ? '…' : formatUnits(analytics?.stockMovements.summary.stock_received_units)}
          />
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-slate-900">Completed sales trend</h2>
            <p className="mt-1 text-sm text-slate-500">Revenue is summed from completed sales only.</p>
          </div>
          {analyticsLoading ? (
            <ChartEmpty>Loading sales trends…</ChartEmpty>
          ) : salesTrends.length === 0 ? (
            <ChartEmpty>No completed sales were recorded in this date range.</ChartEmpty>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={salesTrends} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="period_start"
                  tickFormatter={(value) => formatPeriod(value, granularity)}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tickFormatter={formatCurrency}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  width={78}
                />
                <Tooltip
                  labelFormatter={(value) => formatPeriod(value, granularity)}
                  formatter={(value) => [formatCurrency(value), 'Revenue']}
                  contentStyle={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-ink)',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  name="Revenue"
                  stroke="var(--chart-primary)"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: 'var(--chart-primary)' }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-slate-900">Top products by revenue</h2>
            <p className="mt-1 text-sm text-slate-500">Product revenue is calculated from completed sale items.</p>
          </div>
          {analyticsLoading ? (
            <ChartEmpty>Loading product performance…</ChartEmpty>
          ) : topProducts.length === 0 ? (
            <ChartEmpty>No completed product sales were recorded in this date range.</ChartEmpty>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart
                data={topProducts}
                layout="vertical"
                margin={{ top: 4, right: 16, bottom: 4, left: 8 }}
              >
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  tickFormatter={formatCurrency}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="product_name"
                  width={112}
                  tick={{ fill: 'var(--chart-axis-strong)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  formatter={(value) => [formatCurrency(value), 'Revenue']}
                  contentStyle={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-ink)',
                  }}
                />
                <Bar dataKey="sales_revenue" name="Revenue" fill="var(--chart-secondary)" radius={[0, 5, 5, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">Stock movement summary</h2>
          <p className="mt-1 text-sm text-slate-500">Units from recorded stock-in and stock-out movements in the selected period.</p>
        </div>
        {analyticsLoading ? (
          <p className="text-sm text-slate-500">Loading stock movement metrics…</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <MetricCard
              caption="Stock IN movements"
              icon={PackagePlus}
              label="Units received"
              tone="teal"
              value={formatUnits(analytics?.stockMovements.summary.stock_received_units)}
            />
            <MetricCard
              caption="Stock OUT movements"
              icon={Truck}
              label="Units issued"
              tone="amber"
              value={formatUnits(analytics?.stockMovements.summary.stock_issued_units)}
            />
            <MetricCard
              caption="Current stock snapshot"
              icon={Boxes}
              label="Available stock units"
              tone="brand"
              value={formatUnits(analytics?.overview.total_stock_units)}
            />
          </div>
        )}
      </Card>
    </div>
  )
}

export default DashboardPage
