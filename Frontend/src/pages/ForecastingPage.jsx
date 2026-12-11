import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bot,
  Boxes,
  ChartNoAxesCombined,
  PackageCheck,
} from 'lucide-react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import Card from '../components/common/Card.jsx'
import PageHeader from '../components/common/PageHeader.jsx'
import {
  getForecastModelPerformance,
  getForecastOverview,
  getProductForecast,
  getForecastRecommendations,
} from '../services/forecastApi.js'
import {
  apiBaseUrl,
  apiConfigurationError,
} from '../services/api.js'
import { getApiErrorMessage } from '../services/inventoryApi.js'
import { useAuth } from '../hooks/useAuth.js'

const BUSINESS_ID_PATTERN = /^[1-9]\d{0,18}$/
const COVERAGE_WARNING = 'Daily sales coverage is not currently tracked. A date without a sales record may indicate missing data rather than zero demand. Forecasting requires verified data completeness.'
const RECOMMENDATION_STYLES = {
  'Incomplete Data Coverage': 'bg-amber-50 text-amber-800',
  'Insufficient Historical Data': 'bg-amber-50 text-amber-800',
  'Reorder Stock': 'bg-rose-50 text-rose-700',
  'Monitor Stock': 'bg-brand-50 text-brand-700',
  'Stock Sufficient': 'bg-accent-50 text-accent-700',
}

function Metric({ label, value, icon: Icon, tone }) {
  const colors = {
    brand: 'bg-brand-50 text-brand-700',
    teal: 'bg-accent-50 text-accent-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
  }
  return (
    <div className="flex items-center justify-between gap-3 rounded-control border border-border bg-white p-4">
      <div>
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
          {value}
        </p>
      </div>
      <span className={`inline-flex size-10 shrink-0 items-center justify-center rounded-control ${colors[tone]}`}>
        <Icon aria-hidden="true" size={19} />
      </span>
    </div>
  )
}

function formatUnits(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (!Number.isFinite(Number(value))) return '—'
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(Number(value))
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${value}T00:00:00`))
}

function formatPercent(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return 'Unavailable'
  }
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(Number(value))}%`
}

function createChartData(forecast, coverageVerified) {
  if (!forecast) return []

  const observed = (forecast.historical ?? []).filter(
    (point) => Number(point.actual_demand) > 0,
  )
  const predictions = coverageVerified
    && forecast.coverage_status === 'verified'
    && forecast.status === 'ready'
    ? forecast.forecast ?? []
    : []
  if (observed.length === 0) {
    return predictions.map((point) => ({
      date: point.date,
      actual_demand: null,
      predicted_demand: point.predicted_demand,
    }))
  }

  const observedByDate = new Map(
    observed.map((point) => [point.date, point.actual_demand]),
  )
  const predictionByDate = new Map(
    predictions.map((point) => [point.date, point.predicted_demand]),
  )
  const first = new Date(`${observed[0].date}T00:00:00Z`)
  const lastDate = predictions.at(-1)?.date ?? observed.at(-1).date
  const last = new Date(`${lastDate}T00:00:00Z`)
  const points = []
  for (const cursor = new Date(first); cursor <= last; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const date = cursor.toISOString().slice(0, 10)
    points.push({
      date,
      actual_demand: observedByDate.get(date) ?? null,
      predicted_demand: predictionByDate.get(date) ?? null,
    })
  }
  return points
}

function ChartEmpty({ children }) {
  return (
    <div className="flex h-[280px] items-center justify-center rounded-control border border-dashed border-border px-6 text-center text-sm text-slate-500">
      {children}
    </div>
  )
}

function ForecastingPage({ page }) {
  const { businessId: BUSINESS_ID } = useAuth()
  const configured = Boolean(
    apiBaseUrl && BUSINESS_ID_PATTERN.test(BUSINESS_ID),
  )
  const [overview, setOverview] = useState(null)
  const [performance, setPerformance] = useState(null)
  const [forecast, setForecast] = useState(null)
  const [recommendations, setRecommendations] = useState(null)
  const [recommendationsLoading, setRecommendationsLoading] = useState(configured)
  const [recommendationsError, setRecommendationsError] = useState('')
  const [horizon, setHorizon] = useState(7)
  const [productId, setProductId] = useState('')
  const [loading, setLoading] = useState(configured)
  const [forecastLoading, setForecastLoading] = useState(false)
  const [error, setError] = useState('')
  const [forecastError, setForecastError] = useState('')

  useEffect(() => {
    let active = true
    if (!configured) return () => { active = false }

    Promise.all([
      getForecastOverview(BUSINESS_ID),
      getForecastModelPerformance(BUSINESS_ID),
    ])
      .then(([nextOverview, nextPerformance]) => {
        if (!active) return
        setOverview(nextOverview)
        setPerformance(nextPerformance)
        const firstProduct = nextOverview.products[0]?.product_id ?? ''
        setProductId((current) => current || firstProduct)
        if (firstProduct) setForecastLoading(true)
      })
      .catch((requestError) => {
        if (active) setError(getApiErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [configured, BUSINESS_ID])

  useEffect(() => {
    let active = true
    if (!configured || !productId) return () => { active = false }

    getProductForecast(BUSINESS_ID, productId, horizon)
      .then((data) => {
        if (active) setForecast(data)
      })
      .catch((requestError) => {
        if (active) setForecastError(getApiErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setForecastLoading(false)
      })

    return () => { active = false }
  }, [configured, BUSINESS_ID, productId, horizon])

  useEffect(() => {
    let active = true
    if (!configured) return () => { active = false }
    getForecastRecommendations(BUSINESS_ID, horizon)
      .then((data) => {
        if (active) setRecommendations(data)
      })
      .catch((requestError) => {
        if (active) setRecommendationsError(getApiErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setRecommendationsLoading(false)
      })
    return () => { active = false }
  }, [configured, BUSINESS_ID, horizon])

  const products = overview?.products ?? []
  const coverageVerified = overview?.coverage?.status === 'verified'
  const forecastCoverageVerified = coverageVerified
    && forecast?.coverage_status === 'verified'
  const validatedModels = coverageVerified
    && performance?.coverage?.status === 'verified'
    ? (performance.models ?? []).filter(
      (model) => model.coverage_status === 'verified'
        && model.training_run_id
        && model.training_data_through < model.evaluation_test_from
        && model.evaluation_test_from <= model.evaluation_test_through
        && model.evaluation_test_from
        && model.evaluation_test_through,
    )
    : []
  const recommendationProducts = (recommendations?.products ?? []).map((item) => {
    if (coverageVerified && recommendations?.coverage?.status === 'verified') {
      return item
    }

    const currentStock = item.current_stock === null
      || item.current_stock === undefined
      || item.current_stock === ''
      ? Number.NaN
      : Number(item.current_stock)
    const reorderLevel = item.reorder_level === null
      || item.reorder_level === undefined
      || item.reorder_level === ''
      ? Number.NaN
      : Number(item.reorder_level)
    const atReorderLevel = Number.isFinite(currentStock)
      && Number.isFinite(reorderLevel)
      && currentStock <= reorderLevel
    return {
      ...item,
      recommendation_category: atReorderLevel
        ? 'Reorder Stock'
        : 'Incomplete Data Coverage',
      predicted_demand: null,
      projected_stock_after_horizon: null,
      reason: atReorderLevel
        ? `Current on-hand stock is at or below the configured reorder level. ${COVERAGE_WARNING}`
        : COVERAGE_WARNING,
    }
  })
  const chartData = useMemo(() => {
    return createChartData(forecast, forecastCoverageVerified)
  }, [forecast, forecastCoverageVerified])
  const forecastStatus = forecastCoverageVerified
    ? forecast?.status
    : forecast
      ? 'incomplete_data_coverage'
      : null

  return (
    <div className="space-y-6">
      <PageHeader
        description="Product-level demand forecasts and replenishment guidance calculated from completed sales and current inventory."
        icon={page.icon}
        title={page.title}
      />

      {!configured && (
        <p className="rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
          {!BUSINESS_ID
            ? 'Sign in with an authorized business workspace to load forecasting data.'
            : !apiBaseUrl
              ? apiConfigurationError.message
              : 'The selected business workspace ID is invalid.'}
        </p>
      )}
      {error && (
        <p className="rounded-control border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Forecast readiness</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
              Only completed sale-item quantities are used. Training requires at least
              {' '}{overview?.minimum_history.calendar_days ?? 56} verified calendar days and
              {' '}{overview?.minimum_history.positive_demand_days ?? 8} verified positive-demand days per product.
            </p>
          </div>
          <label className="text-xs font-medium text-slate-600">
            Forecast horizon
            <select
              className="mt-1 block w-full min-w-36 rounded-control border border-border bg-white px-3 py-2 text-sm text-slate-800"
              value={horizon}
              onChange={(event) => {
                setForecastLoading(Boolean(productId))
                setForecast(null)
                setForecastError('')
                setRecommendationsLoading(true)
                setRecommendationsError('')
                setHorizon(Number(event.target.value))
              }}
            >
              <option value={7}>Next 7 days</option>
              <option value={14}>Next 14 days</option>
              <option value={30}>Next 30 days</option>
            </select>
          </label>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric
            icon={Boxes}
            label="Products"
            tone="brand"
            value={loading ? '…' : (overview?.summary.total_products ?? '—')}
          />
          <Metric
            icon={ChartNoAxesCombined}
            label="Eligible for training"
            tone="teal"
            value={loading
              ? '…'
              : coverageVerified
                ? (overview?.summary.products_with_sufficient_history ?? '—')
                : 0}
          />
          <Metric
            icon={PackageCheck}
            label="Trained models"
            tone="brand"
            value={loading
              ? '…'
              : coverageVerified
                ? (overview?.summary.products_with_trained_models ?? '—')
                : 0}
          />
          <Metric
            icon={AlertTriangle}
            label="Requiring attention"
            tone="amber"
            value={loading
              ? '…'
              : coverageVerified
                ? (overview?.summary.products_requiring_attention ?? '0')
                : (overview?.summary.total_products ?? products.length)}
          />
        </div>

        {overview?.status === 'no_products' && (
          <p className="mt-4 rounded-control border border-dashed border-border bg-slate-50 px-4 py-3 text-sm text-slate-600" role="status">
            No products exist for this business. Forecasting is waiting for real product and completed sales records; no sample data or predictions have been created.
          </p>
        )}
        {coverageVerified
          && overview?.status === 'insufficient_history'
          && products.length > 0 && (
          <p className="mt-4 rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
            No products currently meet the documented history threshold. The system will not display forecast values until actual sales history is sufficient.
          </p>
        )}
        {overview && !coverageVerified && products.length > 0 && (
          <p className="mt-4 rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
            Training eligibility cannot be established because daily sales coverage is not tracked. Products remain ineligible even when their recorded sales span 56 calendar days.
          </p>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Historical and predicted demand</h2>
              <p className="mt-1 text-sm text-slate-500">
                Historical demand is calculated from completed sales records. Dates without recorded sales are treated as missing unless data completeness has been verified. Forecasts begin after the latest date with verified sales coverage.
              </p>
              <p className="mt-2 rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-5 text-amber-800" role="status">
                Daily sales coverage is not currently tracked. A date without a sales record may indicate missing data rather than zero demand. Forecasting requires verified data completeness.
              </p>
            </div>
            <label className="text-xs font-medium text-slate-600">
              Product
              <select
                className="mt-1 block w-full min-w-48 rounded-control border border-border bg-white px-3 py-2 text-sm text-slate-800"
                disabled={products.length === 0}
                value={productId}
                onChange={(event) => {
                  setForecastLoading(Boolean(event.target.value))
                  setForecast(null)
                  setForecastError('')
                  setProductId(event.target.value)
                }}
              >
                {products.length === 0 && <option value="">No products available</option>}
                {products.map((product) => (
                  <option key={product.product_id} value={product.product_id}>
                    {product.product_name} ({product.sku})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {forecastLoading ? (
            <ChartEmpty>Loading product history and forecast…</ChartEmpty>
          ) : forecastError ? (
            <p className="rounded-control border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
              {forecastError}
            </p>
          ) : chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatDate}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tickFormatter={formatUnits}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  width={58}
                />
                <Tooltip
                  labelFormatter={formatDate}
                  formatter={(value, name) => [
                    formatUnits(value),
                    name === 'actual_demand' ? 'Actual demand' : 'Predicted demand',
                  ]}
                  contentStyle={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-ink)',
                  }}
                />
                <Legend wrapperStyle={{ color: 'var(--color-ink)' }} />
                <Line
                  dataKey="actual_demand"
                  name="Actual demand"
                  stroke="var(--chart-primary)"
                  strokeWidth={2.5}
                  dot={{ r: 2 }}
                />
                <Line
                  connectNulls
                  dataKey="predicted_demand"
                  name="Predicted demand"
                  stroke="var(--chart-secondary)"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : forecastStatus === 'insufficient_history' ? (
            <ChartEmpty>
              Insufficient completed sales history for this product. No forecast values are shown.
            </ChartEmpty>
          ) : forecastStatus === 'incomplete_data_coverage' ? (
            <ChartEmpty>
              No recorded completed-sales observations are available for this product. Missing dates are not interpreted as zero demand.
            </ChartEmpty>
          ) : forecastStatus === 'model_not_trained' ? (
            <ChartEmpty>
              The product has sufficient history but no model has been trained. Training is a protected administrative operation.
            </ChartEmpty>
          ) : (
            <ChartEmpty>
              {products.length
                ? 'Select a product to inspect its actual history and forecast readiness.'
                : 'No product history is available yet.'}
            </ChartEmpty>
          )}

          {forecastStatus === 'ready' && (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-control bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Predicted demand</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {formatUnits(forecast.forecast_total)} units / {horizon} days
                </p>
              </div>
              <div className="rounded-control bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Selected model</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {forecast.model?.algorithm?.replaceAll('_', ' ') ?? '—'}
                </p>
              </div>
              <div className="rounded-control bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Test MAE / RMSE / MAPE</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {formatUnits(forecast.model_performance?.mae)} / {formatUnits(forecast.model_performance?.rmse)} / {formatPercent(forecast.model_performance?.mape)}
                </p>
              </div>
            </div>
          )}
          {forecastCoverageVerified && forecast?.stale_model && (
            <p className="mt-3 text-sm text-amber-700" role="status">
              New completed sales exist after this model’s training date. Retrain before relying on the forecast.
            </p>
          )}
          {forecastCoverageVerified && forecast?.explanation && (
            <div className="mt-4 rounded-control border border-brand-100 bg-brand-50/60 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-brand-800">
                <Bot aria-hidden="true" size={17} />
                AI explanation · {forecast.explanation.source}
              </div>
              <p className="mt-2 text-sm leading-6 text-slate-700">
                {forecast.explanation.text}
              </p>
            </div>
          )}
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-slate-900">Model performance</h2>
            <p className="mt-1 text-sm text-slate-500">
              {validatedModels.length
                ? 'Metrics are from each model’s chronological holdout test period.'
                : 'Model evaluation metrics will be displayed after a model has been successfully trained and evaluated using a chronological holdout dataset. No validated evaluation results are currently available.'}
            </p>
          </div>
          {loading ? (
            <p className="text-sm text-slate-500">Loading evaluation results…</p>
          ) : validatedModels.length ? (
            <div className="space-y-3">
              {validatedModels.map((model) => (
                <div
                  key={model.product_id}
                  className="rounded-control border border-border p-3"
                >
                  <p className="font-medium text-slate-900">{model.product_name}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {model.algorithm.replaceAll('_', ' ')} · test MAE{' '}
                    {formatUnits(model.selected_test_metrics?.mae)} · RMSE{' '}
                    {formatUnits(model.selected_test_metrics?.rmse)} · MAPE{' '}
                    {formatPercent(model.selected_test_metrics?.mape)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Test {model.evaluation_test_from}–{model.evaluation_test_through} · run {model.training_run_id}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <ChartEmpty>
              Model evaluation metrics will be displayed after a model has been successfully trained and evaluated using a chronological holdout dataset. No validated evaluation results are currently available.
            </ChartEmpty>
          )}
          {validatedModels.some(
            (model) => !model.selected_beats_baseline_on_validation,
          ) && (
            <p className="mt-3 text-xs leading-5 text-slate-500">
              The selected moving-average baseline did not lose to a candidate on validation; a more complex model is not used without improvement.
            </p>
          )}
        </Card>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">Inventory recommendations</h2>
          <p className="mt-1 text-sm text-slate-500">
            Configured reorder-level alerts use current authorized stock; demand projections require validated forecasts.
          </p>
        </div>
        {recommendationsLoading ? (
          <p className="text-sm text-slate-500">Loading inventory recommendations…</p>
        ) : recommendationsError ? (
          <p className="rounded-control border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
            {recommendationsError}
          </p>
        ) : recommendationProducts.length ? (
          <div className="grid gap-3 md:grid-cols-2">
            {recommendationProducts.map((item) => (
              <div
                key={item.product_id}
                className="rounded-control border border-border p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">{item.product_name}</p>
                    <p className="mt-1 text-xs text-slate-500">{item.sku}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${RECOMMENDATION_STYLES[item.recommendation_category] ?? 'bg-slate-100 text-slate-700'}`}>
                    {item.recommendation_category}
                  </span>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-slate-500">On-hand stock</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {formatUnits(item.current_stock)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Predicted demand</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {item.predicted_demand === null
                        ? 'Unavailable'
                        : `${formatUnits(item.predicted_demand)} units`}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-sm leading-5 text-slate-600">{item.reason}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-control border border-dashed border-border bg-slate-50 px-4 py-3 text-sm text-slate-600" role="status">
            No inventory recommendations are available until the business has real products and verified forecast results.
          </p>
        )}
      </Card>
    </div>
  )
}

export default ForecastingPage
