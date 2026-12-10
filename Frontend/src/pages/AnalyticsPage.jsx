import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Boxes,
  CalendarDays,
  CircleAlert,
  Clock3,
  PackageCheck,
  RefreshCw,
  Search,
  ShoppingCart,
  TrendingUp,
  Truck,
} from 'lucide-react'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import Card from '../components/common/Card.jsx'
import PageHeader from '../components/common/PageHeader.jsx'
import { useAuth } from '../hooks/useAuth.js'
import {
  getCategoryPerformance,
  getAnalyticsOverview,
  getInventoryAnalytics,
  getSalesTrends,
  getStockMovementAnalytics,
  getTopProducts,
} from '../services/analyticsApi.js'
import {
  apiBaseUrl,
  apiConfigurationError,
  getApiErrorMessage,
} from '../services/api.js'

const BUSINESS_ID_PATTERN = /^[1-9]\d{0,18}$/
const EMPTY_PRODUCTS = []
const STOCK_COLORS = {
  'Healthy stock': '#14b8a6',
  'Low stock': '#f59e0b',
  'Out of stock': '#f43f5e',
}
const PERIOD_OPTIONS = [
  { value: '7', label: '7 days', days: 7 },
  { value: '30', label: '30 days', days: 30 },
  { value: '90', label: '90 days', days: 90 },
]

function localDate(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function dateRangeForDays(days) {
  const end = new Date()
  const start = new Date(end)
  start.setDate(start.getDate() - days + 1)
  return { startDate: localDate(start), endDate: localDate(end) }
}

function formatCurrency(value, currencyCode) {
  if (value === null || value === undefined || value === '') return '—'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currencyCode || 'USD',
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(amount)} ${currencyCode ?? ''}`.trim()
  }
}

function formatCompactCurrency(value, currencyCode) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—'
  const amount = Number(value)
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currencyCode || 'USD',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(amount)
  } catch {
    return new Intl.NumberFormat(undefined, {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(amount)
  }
}

function formatCount(value) {
  if (value === null || value === undefined || value === '') return '—'
  const count = Number(value)
  return Number.isFinite(count)
    ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(count)
    : '—'
}

function formatPeriod(value, granularity) {
  const dateText = String(value)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateText)
    ? new Date(`${dateText}T00:00:00`)
    : new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(undefined, granularity === 'month'
    ? { month: 'short', year: '2-digit' }
    : { month: 'short', day: 'numeric' }).format(date)
}

function MetricCard({ label, value, note, icon: Icon, tone = 'brand', trend }) {
  const toneClass = {
    brand: 'bg-brand-50 text-brand-700',
    teal: 'bg-accent-50 text-accent-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
  }[tone]

  return (
    <Card className="flex min-h-[132px] items-start justify-between gap-3 p-4 sm:p-5">
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-2 truncate text-2xl font-semibold tabular-nums text-slate-900">
          {value}
        </p>
        {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
        {trend}
      </div>
      <span className={`inline-flex size-10 shrink-0 items-center justify-center rounded-control ${toneClass}`}>
        <Icon aria-hidden="true" size={19} />
      </span>
    </Card>
  )
}

function ChartState({ loading, hasData, emptyMessage, children }) {
  if (loading) {
    return (
      <div className="flex h-[280px] items-center justify-center gap-2 text-sm text-slate-500" role="status">
        <RefreshCw aria-hidden="true" className="animate-spin" size={16} />
        Loading analytics…
      </div>
    )
  }
  if (!hasData) {
    return (
      <div className="flex h-[280px] items-center justify-center rounded-control border border-dashed border-border px-6 text-center text-sm text-slate-500">
        {emptyMessage}
      </div>
    )
  }
  return children
}

function getRangeError({ startDate, endDate }) {
  if (!startDate || !endDate) return 'Choose both a start date and an end date.'
  if (startDate > endDate) return 'Start date must be on or before end date.'
  return ''
}

function AnalyticsPage({ page }) {
  const { businessId } = useAuth()
  const [range, setRange] = useState(() => dateRangeForDays(30))
  const [preset, setPreset] = useState('30')
  const [granularity, setGranularity] = useState('day')
  const [sortBy, setSortBy] = useState('revenue')
  const [search, setSearch] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [analyticsResult, setAnalyticsResult] = useState({ businessId: null, data: null })
  const [topProductsResult, setTopProductsResult] = useState({ businessId: null, data: [] })
  const [loading, setLoading] = useState(true)
  const [productsLoading, setProductsLoading] = useState(true)
  const [loadedBusinessId, setLoadedBusinessId] = useState(null)
  const [productsLoadedBusinessId, setProductsLoadedBusinessId] = useState(null)
  const [errorResult, setErrorResult] = useState({ businessId: null, message: '' })
  const [productsErrorResult, setProductsErrorResult] = useState({ businessId: null, message: '' })
  const [updatedAtResult, setUpdatedAtResult] = useState({ businessId: null, value: null })
  const rangeError = getRangeError(range)
  const businessConfigured = Boolean(BUSINESS_ID_PATTERN.test(businessId ?? ''))
  const canLoad = Boolean(apiBaseUrl && businessConfigured && !rangeError)
  const [today] = useState(() => localDate(new Date()))
  const analytics = analyticsResult.businessId === businessId ? analyticsResult.data : null
  const topProducts = topProductsResult.businessId === businessId
    ? topProductsResult.data
    : EMPTY_PRODUCTS
  const error = errorResult.businessId === businessId ? errorResult.message : ''
  const productsError = productsErrorResult.businessId === businessId
    ? productsErrorResult.message
    : ''
  const lastUpdated = updatedAtResult.businessId === businessId
    ? updatedAtResult.value
    : null
  const isLoading = canLoad && (loading || loadedBusinessId !== businessId)
  const isProductsLoading = canLoad
    && (productsLoading || productsLoadedBusinessId !== businessId)

  useEffect(() => {
    if (!canLoad) return undefined

    const controller = new AbortController()
    let active = true

    Promise.all([
      getAnalyticsOverview(businessId, range, { signal: controller.signal }),
      getSalesTrends(businessId, range, granularity, { signal: controller.signal }),
      getCategoryPerformance(businessId, range, 20, { signal: controller.signal }),
      getInventoryAnalytics(businessId, {
        status: 'ALL',
        page: 1,
        limit: 100,
        signal: controller.signal,
      }),
      getStockMovementAnalytics(businessId, range, granularity, {
        signal: controller.signal,
      }),
    ])
      .then(([overview, salesTrends, categoryPerformance, inventory, stockMovements]) => {
        if (!active) return
        setAnalyticsResult({
          businessId,
          data: {
            overview,
            salesTrends: salesTrends.data,
            categoryPerformance: categoryPerformance.data,
            inventory,
            stockMovements,
          },
        })
        setUpdatedAtResult({ businessId, value: new Date() })
      })
      .catch((requestError) => {
        if (active && !controller.signal.aborted) {
          setErrorResult({ businessId, message: getApiErrorMessage(requestError) })
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false)
          setLoadedBusinessId(businessId)
        }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [
    businessId,
    canLoad,
    granularity,
    range,
    refreshKey,
  ])

  useEffect(() => {
    if (!canLoad) return undefined

    const controller = new AbortController()
    let active = true
    getTopProducts(businessId, range, 10, {
      sortBy,
      signal: controller.signal,
    })
      .then((response) => {
      if (active) setTopProductsResult({ businessId, data: response.data })
      })
      .catch((requestError) => {
        if (active && !controller.signal.aborted) {
        setProductsErrorResult({
          businessId,
          message: getApiErrorMessage(requestError),
        })
        }
      })
      .finally(() => {
      if (active) {
        setProductsLoading(false)
        setProductsLoadedBusinessId(businessId)
      }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [businessId, canLoad, range, refreshKey, sortBy])

  const currencyCode = analytics?.overview.currency_code
  const revenueTrends = analytics?.salesTrends ?? []
  const categoryPerformance = analytics?.categoryPerformance ?? []
  const movementTrends = analytics?.stockMovements.trends ?? []
  const inventorySummary = analytics?.inventory.summary
  const stockDistribution = useMemo(() => {
    if (!inventorySummary) return []
    const total = Number(inventorySummary.total_products)
    const low = Number(inventorySummary.low_stock_products)
    const out = Number(inventorySummary.out_of_stock_products)
    return [
      { name: 'Healthy stock', value: Math.max(0, total - low - out), color: STOCK_COLORS['Healthy stock'] },
      { name: 'Low stock', value: low, color: STOCK_COLORS['Low stock'] },
      { name: 'Out of stock', value: out, color: STOCK_COLORS['Out of stock'] },
    ].filter((item) => item.value > 0)
  }, [inventorySummary])
  const productRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return topProducts
      .filter((product) => Number(product.quantity_sold) > 0)
      .filter((product) => !query || [
        product.product_name,
        product.sku,
        product.category_name,
      ].some((value) => String(value ?? '').toLocaleLowerCase().includes(query)))
  }, [search, topProducts])
  const lowStockProducts = (analytics?.inventory.data ?? [])
    .filter((product) => product.status === 'LOW_STOCK' || product.status === 'OUT_OF_STOCK')
    .slice(0, 8)
  const overview = analytics?.overview
  const growth = overview?.revenue_growth_percent
  const growthValue = growth === null || growth === undefined
    ? 'Unavailable'
    : `${Number(growth) > 0 ? '+' : ''}${Number(growth).toFixed(1)}%`
  const growthTrend = growth === null || growth === undefined
    ? null
    : (
      <p className={`mt-1 inline-flex items-center gap-1 text-xs font-medium ${Number(growth) >= 0 ? 'text-accent-700' : 'text-rose-700'}`}>
        {Number(growth) >= 0
          ? <ArrowUpRight aria-hidden="true" size={14} />
          : <ArrowDownRight aria-hidden="true" size={14} />}
        Compared with the prior period
      </p>
    )

  function applyPreset(option) {
    setPreset(option.value)
    setRange(dateRangeForDays(option.days))
    setAnalyticsResult({ businessId, data: null })
    setTopProductsResult({ businessId, data: [] })
    setUpdatedAtResult({ businessId, value: null })
    setLoading(true)
    setProductsLoading(true)
    setErrorResult({ businessId, message: '' })
    setProductsErrorResult({ businessId, message: '' })
  }

  function updateDate(field, value) {
    setPreset('custom')
    setAnalyticsResult({ businessId, data: null })
    setTopProductsResult({ businessId, data: [] })
    setUpdatedAtResult({ businessId, value: null })
    setLoading(true)
    setProductsLoading(true)
    setErrorResult({ businessId, message: '' })
    setProductsErrorResult({ businessId, message: '' })
    setRange((current) => ({ ...current, [field]: value }))
  }

  return (
    <div className="space-y-6">
      <PageHeader
        action={(
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <button
              className="inline-flex min-h-10 items-center gap-2 rounded-control border border-border bg-white px-4 text-sm font-semibold text-slate-700 transition hover:border-brand-300 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={!canLoad || isLoading || isProductsLoading}
              onClick={() => {
                setLoading(true)
                setProductsLoading(true)
                setErrorResult({ businessId, message: '' })
                setProductsErrorResult({ businessId, message: '' })
                setRefreshKey((value) => value + 1)
              }}
              type="button"
            >
              <RefreshCw aria-hidden="true" className={isLoading ? 'animate-spin' : ''} size={16} />
              Refresh
            </button>
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-500" aria-live="polite">
              <Clock3 aria-hidden="true" size={13} />
              {lastUpdated
                ? `Last updated ${lastUpdated.toLocaleString()}`
                : isLoading
                  ? 'Loading live business data…'
                  : 'Not yet refreshed'}
            </p>
          </div>
        )}
        description="A decision-ready view of sales performance, product demand, inventory health, and recorded stock movements."
        icon={page?.icon ?? TrendingUp}
        title={page?.title ?? 'Business Analytics'}
      />

      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <CalendarDays aria-hidden="true" className="text-brand-700" size={17} />
              Reporting period
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Sales and movement charts use this period. Inventory is a current snapshot.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex flex-wrap gap-1 rounded-control bg-slate-50 p-1" aria-label="Quick date range">
              {PERIOD_OPTIONS.map((option) => (
                <button
                  aria-pressed={preset === option.value}
                  className={`min-h-9 rounded-md px-3 text-xs font-semibold transition ${preset === option.value ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                  key={option.value}
                  onClick={() => applyPreset(option)}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
              <button
                aria-pressed={preset === 'custom'}
                className={`min-h-9 rounded-md px-3 text-xs font-semibold transition ${preset === 'custom' ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                onClick={() => setPreset('custom')}
                type="button"
              >
                Custom
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-600">
                Start date
                <input
                  className="mt-1 block min-h-10 w-full rounded-control border border-border bg-white px-3 text-sm text-slate-800"
                  max={today}
                  onChange={(event) => updateDate('startDate', event.target.value)}
                  type="date"
                  value={range.startDate}
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                End date
                <input
                  className="mt-1 block min-h-10 w-full rounded-control border border-border bg-white px-3 text-sm text-slate-800"
                  max={today}
                  onChange={(event) => updateDate('endDate', event.target.value)}
                  type="date"
                  value={range.endDate}
                />
              </label>
            </div>
          </div>
        </div>

        {(rangeError || error || productsError || !canLoad) && (
          <div
            className={`mt-4 rounded-control border px-4 py-3 text-sm ${error || productsError || rangeError ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}
            role={error || productsError || rangeError ? 'alert' : 'status'}
          >
            {rangeError
              || error
              || productsError
              || (!businessConfigured
                ? 'Sign in with an authorized business workspace to load analytics.'
                : apiConfigurationError?.message)}
          </div>
        )}
      </Card>

      <section aria-label="Key performance indicators">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Business snapshot</h2>
            <p className="mt-1 text-xs text-slate-500">
              Sales metrics cover the selected dates; catalogue and stock metrics show current values.
            </p>
          </div>
          {isLoading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500" role="status">
              <RefreshCw aria-hidden="true" className="animate-spin" size={13} />
              Updating
            </span>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            icon={TrendingUp}
            label="Total revenue"
            note="Completed sales · selected period"
            tone="brand"
            value={isLoading && !overview ? '…' : formatCurrency(overview?.completed_sales_revenue, currencyCode)}
          />
          <MetricCard
            icon={ShoppingCart}
            label="Sales / orders"
            note="Completed transactions · selected period"
            tone="teal"
            value={isLoading && !overview ? '…' : formatCount(overview?.completed_sales)}
          />
          <MetricCard
            icon={Activity}
            label="Average order value"
            note="Unavailable when there are no completed orders"
            tone="brand"
            value={isLoading && !overview ? '…' : formatCurrency(overview?.average_transaction_value, currencyCode)}
          />
          <MetricCard
            icon={TrendingUp}
            label="Sales growth"
            note={growth === null || growth === undefined
              ? 'Growth unavailable: no prior revenue baseline'
              : `vs ${overview?.previous_period?.start_date} – ${overview?.previous_period?.end_date}`}
            tone={growth !== null && growth !== undefined && Number(growth) < 0 ? 'rose' : 'teal'}
            trend={growthTrend}
            value={isLoading && !overview ? '…' : overview ? growthValue : '—'}
          />
          <MetricCard
            icon={Boxes}
            label="Total products"
            note="Current catalogue"
            tone="brand"
            value={isLoading && !overview ? '…' : formatCount(overview?.total_products)}
          />
          <MetricCard
            icon={PackageCheck}
            label="Inventory quantity"
            note="Current on-hand units"
            tone="teal"
            value={isLoading && !overview ? '…' : formatCount(overview?.total_stock_units)}
          />
          <MetricCard
            icon={AlertTriangle}
            label="Low-stock products"
            note="Above zero and at/below reorder level"
            tone="amber"
            value={isLoading && !overview ? '…' : formatCount(overview?.low_stock_products)}
          />
          <MetricCard
            icon={CircleAlert}
            label="Out-of-stock products"
            note="Current on-hand quantity is zero"
            tone="rose"
            value={isLoading && !overview ? '…' : formatCount(overview?.out_of_stock_products)}
          />
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Revenue and sales trend</h2>
              <p className="mt-1 text-xs text-slate-500">Completed sales grouped by the selected interval.</p>
            </div>
            <label className="text-xs font-medium text-slate-600">
              Interval
              <select
                className="ml-2 min-h-9 rounded-control border border-border bg-white px-2 text-sm text-slate-800"
                onChange={(event) => {
                  setLoading(true)
                  setErrorResult({ businessId, message: '' })
                  setGranularity(event.target.value)
                }}
                value={granularity}
              >
                <option value="day">Daily</option>
                <option value="month">Monthly</option>
              </select>
            </label>
          </div>
          <ChartState
            emptyMessage={error ? 'Revenue trends could not be loaded.' : 'No completed sales were recorded in this date range.'}
            hasData={revenueTrends.length > 0}
            loading={isLoading}
          >
            <ResponsiveContainer height={280} width="100%">
              <ComposedChart data={revenueTrends} margin={{ top: 8, right: 6, bottom: 4, left: 0 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
                <XAxis
                  axisLine={false}
                  dataKey="period_start"
                  minTickGap={24}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  tickFormatter={(value) => formatPeriod(value, granularity)}
                  tickLine={false}
                />
                <YAxis
                  axisLine={false}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  tickFormatter={(value) => formatCompactCurrency(value, currencyCode)}
                  tickLine={false}
                  width={72}
                  yAxisId="revenue"
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  orientation="right"
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  tickLine={false}
                  width={38}
                  yAxisId="sales"
                />
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--color-border)', color: 'var(--color-ink)' }}
                  formatter={(value, name) => (
                    name === 'Revenue'
                      ? [formatCurrency(value, currencyCode), name]
                      : [formatCount(value), name]
                  )}
                  labelFormatter={(value) => formatPeriod(value, granularity)}
                />
                <Legend />
                <Area
                  dataKey="revenue"
                  fill="var(--chart-primary)"
                  fillOpacity={0.12}
                  name="Revenue"
                  stroke="var(--chart-primary)"
                  strokeWidth={2}
                  type="monotone"
                  yAxisId="revenue"
                />
                <Line
                  activeDot={{ r: 4 }}
                  dataKey="completed_sales"
                  dot={false}
                  name="Orders"
                  stroke="var(--chart-secondary)"
                  strokeWidth={2}
                  type="monotone"
                  yAxisId="sales"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </ChartState>
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              {sortBy === 'revenue' ? 'Top products by revenue' : 'Top products by units sold'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">Product performance uses completed sale items.</p>
          </div>
          <ChartState
            emptyMessage={productsError
              ? 'Product performance could not be loaded.'
              : 'No product sales were recorded in this date range.'}
            hasData={topProducts.some((product) => Number(product.quantity_sold) > 0)}
            loading={isProductsLoading && topProducts.length === 0}
          >
            <ResponsiveContainer height={280} width="100%">
              <BarChart
                data={topProducts.filter((product) => Number(product.quantity_sold) > 0)}
                layout="vertical"
                margin={{ top: 4, right: 12, bottom: 4, left: 4 }}
              >
                <CartesianGrid horizontal={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
                <XAxis
                  axisLine={false}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  tickFormatter={sortBy === 'revenue' ? (value) => formatCompactCurrency(value, currencyCode) : formatCount}
                  tickLine={false}
                  type="number"
                />
                <YAxis
                  axisLine={false}
                  dataKey="product_name"
                  tick={{ fill: 'var(--chart-axis-strong)', fontSize: 11 }}
                  tickLine={false}
                  type="category"
                  width={116}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--color-border)', color: 'var(--color-ink)' }}
                  formatter={(value) => (sortBy === 'revenue'
                    ? [formatCurrency(value, currencyCode), 'Revenue']
                    : [formatCount(value), 'Units sold'])}
                />
                <Bar
                  dataKey={sortBy === 'revenue' ? 'sales_revenue' : 'quantity_sold'}
                  fill="var(--chart-secondary)"
                  name={sortBy === 'revenue' ? 'Revenue' : 'Units sold'}
                  radius={[0, 5, 5, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartState>
        </Card>
      </div>

      <Card className="p-4 sm:p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">Revenue by category</h2>
          <p className="mt-1 text-xs text-slate-500">Completed sale-item revenue grouped by each product’s assigned category.</p>
        </div>
        <ChartState
          emptyMessage={error ? 'Category performance could not be loaded.' : 'No category sales were recorded in this date range.'}
          hasData={categoryPerformance.length > 0}
          loading={isLoading}
        >
          <ResponsiveContainer height={280} width="100%">
            <BarChart
              data={categoryPerformance}
              layout="vertical"
              margin={{ top: 4, right: 12, bottom: 4, left: 4 }}
            >
              <CartesianGrid horizontal={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
              <XAxis
                axisLine={false}
                tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                tickFormatter={(value) => formatCompactCurrency(value, currencyCode)}
                tickLine={false}
                type="number"
              />
              <YAxis
                axisLine={false}
                dataKey="category_name"
                tick={{ fill: 'var(--chart-axis-strong)', fontSize: 11 }}
                tickLine={false}
                type="category"
                width={116}
              />
              <Tooltip
                contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--color-border)', color: 'var(--color-ink)' }}
                formatter={(value) => [formatCurrency(value, currencyCode), 'Revenue']}
              />
              <Bar dataKey="sales_revenue" fill="var(--chart-primary)" name="Revenue" radius={[0, 5, 5, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartState>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <Card className="p-4 sm:p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Current stock distribution</h2>
            <p className="mt-1 text-xs text-slate-500">Product counts by current reorder status.</p>
          </div>
          <ChartState
            emptyMessage={error ? 'Inventory distribution could not be loaded.' : 'No products are in this business catalogue yet.'}
            hasData={stockDistribution.length > 0}
            loading={isLoading}
          >
            <ResponsiveContainer height={280} width="100%">
              <PieChart>
                <Pie
                  data={stockDistribution}
                  dataKey="value"
                  cx="50%"
                  cy="46%"
                  innerRadius={62}
                  outerRadius={96}
                  paddingAngle={3}
                >
                  {stockDistribution.map((entry) => (
                    <Cell fill={entry.color} key={entry.name} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--color-border)', color: 'var(--color-ink)' }}
                  formatter={(value) => [formatCount(value), 'Products']}
                />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </ChartState>
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Inventory movement trend</h2>
            <p className="mt-1 text-xs text-slate-500">Recorded stock-in and stock-out quantities for this period.</p>
          </div>
          <ChartState
            emptyMessage={error ? 'Inventory movement trends could not be loaded.' : 'No stock movements were recorded in this date range.'}
            hasData={movementTrends.length > 0}
            loading={isLoading}
          >
            <ResponsiveContainer height={280} width="100%">
              <BarChart data={movementTrends} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
                <XAxis
                  axisLine={false}
                  dataKey="period_start"
                  minTickGap={24}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  tickFormatter={(value) => formatPeriod(value, granularity)}
                  tickLine={false}
                />
                <YAxis
                  axisLine={false}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  tickFormatter={formatCount}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--color-border)', color: 'var(--color-ink)' }}
                  formatter={(value, name) => [formatCount(value), name]}
                  labelFormatter={(value) => formatPeriod(value, granularity)}
                />
                <Legend />
                <Bar dataKey="stock_received_units" fill="var(--chart-secondary)" name="Units received" radius={[4, 4, 0, 0]} />
                <Bar dataKey="stock_issued_units" fill="var(--chart-primary)" name="Units issued" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartState>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Product sales performance</h2>
              <p className="mt-1 text-xs text-slate-500">Top 10 products from the selected period.</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="sr-only" htmlFor="analytics-product-search">Search top products</label>
              <span className="relative">
                <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                <input
                  className="min-h-9 w-full rounded-control border border-border bg-white py-1.5 pl-9 pr-3 text-sm text-slate-800 sm:w-44"
                  id="analytics-product-search"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search products"
                  type="search"
                  value={search}
                />
              </span>
              <label className="sr-only" htmlFor="analytics-product-sort">Rank products by</label>
              <select
                className="min-h-9 rounded-control border border-border bg-white px-2 text-sm text-slate-800"
                id="analytics-product-sort"
                onChange={(event) => {
                  setProductsLoading(true)
                  setProductsErrorResult({ businessId, message: '' })
                  setTopProductsResult({ businessId, data: [] })
                  setSortBy(event.target.value)
                }}
                value={sortBy}
              >
                <option value="revenue">Revenue</option>
                <option value="quantity">Units sold</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold sm:px-5">Product</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 text-right font-semibold">Units</th>
                  <th className="px-4 py-3 text-right font-semibold">Revenue</th>
                  <th className="px-4 py-3 text-right font-semibold sm:px-5">Line revenue share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isProductsLoading && topProducts.length === 0 ? (
                  <tr><td className="px-5 py-8 text-center text-slate-500" colSpan="5">Loading product performance…</td></tr>
                ) : productRows.length === 0 ? (
                  <tr><td className="px-5 py-8 text-center text-slate-500" colSpan="5">{search ? 'No top products match your search.' : 'No completed product sales in this period.'}</td></tr>
                ) : productRows.map((product) => (
                  <tr className="text-slate-700" key={product.product_id}>
                    <td className="px-4 py-3 sm:px-5">
                      <p className="font-medium text-slate-900">{product.product_name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{product.sku}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{product.category_name || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCount(product.quantity_sold)}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                      {formatCurrency(product.sales_revenue, currencyCode)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums sm:px-5">
                      {product.revenue_contribution_percent === null
                        ? '—'
                        : `${formatCount(product.revenue_contribution_percent)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-border p-4 sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">Products needing attention</h2>
            <p className="mt-1 text-xs text-slate-500">Current stock at or below reorder level; independent of the sales date range.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[500px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold sm:px-5">Product</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">On hand</th>
                  <th className="px-4 py-3 text-right font-semibold sm:px-5">Reorder at</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr><td className="px-5 py-8 text-center text-slate-500" colSpan="4">Loading current inventory…</td></tr>
                ) : lowStockProducts.length === 0 ? (
                  <tr><td className="px-5 py-8 text-center text-slate-500" colSpan="4">{error ? 'Current inventory could not be loaded.' : 'No products currently need replenishment.'}</td></tr>
                ) : lowStockProducts.map((product) => (
                  <tr className="text-slate-700" key={product.product_id}>
                    <td className="px-4 py-3 sm:px-5">
                      <p className="font-medium text-slate-900">{product.product_name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{product.sku}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${product.status === 'OUT_OF_STOCK' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>
                        {product.status === 'OUT_OF_STOCK' ? 'Out of stock' : 'Low stock'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCount(product.stock_quantity)}</td>
                    <td className="px-4 py-3 text-right tabular-nums sm:px-5">{formatCount(product.reorder_level)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {analytics?.stockMovements.summary && (
        <div className="grid gap-3 sm:grid-cols-3">
          <MetricCard
            icon={PackageCheck}
            label="Units received"
            note="Stock-in movements · selected period"
            tone="teal"
            value={formatCount(analytics.stockMovements.summary.stock_received_units)}
          />
          <MetricCard
            icon={Truck}
            label="Units issued"
            note="Stock-out movements · includes completed sales"
            tone="amber"
            value={formatCount(analytics.stockMovements.summary.stock_issued_units)}
          />
          <MetricCard
            icon={Boxes}
            label="Products moved"
            note="Distinct products · selected period"
            tone="brand"
            value={formatCount(analytics.stockMovements.summary.products_moved)}
          />
        </div>
      )}
    </div>
  )
}

export default AnalyticsPage
