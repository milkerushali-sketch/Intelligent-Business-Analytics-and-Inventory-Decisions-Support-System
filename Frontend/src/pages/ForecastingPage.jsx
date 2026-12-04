import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bot,
  Boxes,
  ChartNoAxesCombined,
  CircleAlert,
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
  getForecastRecommendations,
  getProductForecast,
} from '../services/forecastApi.js'
import { getApiErrorMessage } from '../services/inventoryApi.js'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim() ?? ''
const BUSINESS_ID = import.meta.env.VITE_BUSINESS_ID?.trim() ?? ''
const BUSINESS_ID_PATTERN = /^[1-9]\d{0,18}$/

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

function ChartEmpty({ children }) {
  return (
    <div className="flex h-[280px] items-center justify-center rounded-control border border-dashed border-border px-6 text-center text-sm text-slate-500">
      {children}
    </div>
  )
}

function ForecastingPage({ page }) {
  const configured = Boolean(API_BASE_URL && BUSINESS_ID_PATTERN.test(BUSINESS_ID))
  const [overview, setOverview] = useState(null)
  const [performance, setPerformance] = useState(null)
  const [recommendations, setRecommendations] = useState(null)
  const [forecast, setForecast] = useState(null)
  const [horizon, setHorizon] = useState(7)
  const [productId, setProductId] = useState('')
  const [loading, setLoading] = useState(configured)
  const [recommendationsLoading, setRecommendationsLoading] = useState(configured)
  const [forecastLoading, setForecastLoading] = useState(false)
  const [error, setError] = useState('')
  const [recommendationsError, setRecommendationsError] = useState('')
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
  }, [configured])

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
  }, [configured, horizon])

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
  }, [configured, productId, horizon])

  const products = overview?.products ?? []
  const chartData = useMemo(() => {
    if (forecast?.status !== 'ready') return []
    return [
      ...forecast.historical.map((point) => ({
        date: point.date,
        actual_demand: point.actual_demand,
        predicted_demand: null,
      })),
      ...forecast.forecast.map((point) => ({
        date: point.date,
        actual_demand: null,
        predicted_demand: point.predicted_demand,
      })),
    ]
  }, [forecast])

  return (
    <div className="space-y-6">
      <PageHeader
        description="Product-level demand forecasts and replenishment guidance calculated from completed sales and current inventory."
        icon={page.icon}
        title={page.title}
      />

      {!configured && (
        <p className="rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
          Configure VITE_API_BASE_URL and a valid VITE_BUSINESS_ID in Frontend/.env to load forecasting data.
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
              {' '}{overview?.minimum_history.calendar_days ?? 56} calendar days and
              {' '}{overview?.minimum_history.positive_demand_days ?? 8} positive-demand days per product.
            </p>
          </div>
          <label className="text-xs font-medium text-slate-600">
            Forecast horizon
            <select
              className="mt-1 block w-full min-w-36 rounded-control border border-border bg-white px-3 py-2 text-sm text-slate-800"
              value={horizon}
              onChange={(event) => {
                setRecommendationsLoading(true)
                setRecommendationsError('')
                setForecastLoading(Boolean(productId))
                setForecast(null)
                setForecastError('')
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
            label="Sufficient history"
            tone="teal"
            value={loading ? '…' : (overview?.summary.products_with_sufficient_history ?? '—')}
          />
          <Metric
            icon={PackageCheck}
            label="Trained models"
            tone="brand"
            value={loading ? '…' : (overview?.summary.products_with_trained_models ?? '—')}
          />
          <Metric
            icon={AlertTriangle}
            label="Requiring attention"
            tone="amber"
            value={recommendationsLoading
              ? '…'
              : (recommendations?.summary.products_requiring_attention ?? '—')}
          />
        </div>

        {overview?.status === 'no_products' && (
          <p className="mt-4 rounded-control border border-dashed border-border bg-slate-50 px-4 py-3 text-sm text-slate-600" role="status">
            No products exist for this business. Forecasting is waiting for real product and completed sales records; no sample data or predictions have been created.
          </p>
        )}
        {overview?.status === 'insufficient_history' && products.length > 0 && (
          <p className="mt-4 rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
            No products currently meet the documented history threshold. The system will not display forecast values until actual sales history is sufficient.
          </p>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Historical and predicted demand</h2>
              <p className="mt-1 text-sm text-slate-500">
                Historical values are completed sales; predictions begin after the database date. Days without recorded completed sales are treated as zero demand.
              </p>
              <p className="mt-1 text-xs leading-5 text-amber-700">
                The schema has no daily coverage marker, so incomplete sales ingestion cannot be distinguished from a true zero-sales day.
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
          ) : forecast?.status === 'ready' && chartData.length > 0 ? (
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
                  connectNulls
                  dataKey="actual_demand"
                  name="Actual demand"
                  stroke="var(--chart-primary)"
                  strokeWidth={2.5}
                  dot={false}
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
          ) : forecast?.status === 'insufficient_history' ? (
            <ChartEmpty>
              Insufficient completed sales history for this product. No forecast values are shown.
            </ChartEmpty>
          ) : forecast?.status === 'model_not_trained' ? (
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

          {forecast?.status === 'ready' && (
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
                <p className="text-xs text-slate-500">Test MAE / RMSE</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {formatUnits(forecast.model_performance?.mae)} / {formatUnits(forecast.model_performance?.rmse)}
                </p>
              </div>
            </div>
          )}
          {forecast?.stale_model && (
            <p className="mt-3 text-sm text-amber-700" role="status">
              New completed sales exist after this model’s training date. Retrain before relying on the forecast.
            </p>
          )}
          {forecast?.explanation && (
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
              Chronological holdout results are reported only after real model training.
            </p>
          </div>
          {loading ? (
            <p className="text-sm text-slate-500">Loading evaluation results…</p>
          ) : performance?.models.length ? (
            <div className="space-y-3">
              {performance.models.map((model) => (
                <div
                  key={model.product_id}
                  className="rounded-control border border-border p-3"
                >
                  <p className="font-medium text-slate-900">{model.product_name}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {model.algorithm.replaceAll('_', ' ')} · test MAE{' '}
                    {formatUnits(model.selected_test_metrics?.mae)} · RMSE{' '}
                    {formatUnits(model.selected_test_metrics?.rmse)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Training data through {model.training_data_through}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <ChartEmpty>
              No evaluation metrics are available. They will appear after a protected training run with sufficient real sales history.
            </ChartEmpty>
          )}
          {performance?.models.some(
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
            Attention is rule-based: current or projected stock at/below the existing reorder level.
          </p>
        </div>
        {recommendationsError && (
          <p className="mb-4 rounded-control border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
            {recommendationsError}
          </p>
        )}
        {recommendationsLoading ? (
          <p className="text-sm text-slate-500">Loading inventory recommendations…</p>
        ) : recommendations?.products.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-3 font-medium">Product</th>
                  <th className="px-3 py-3 font-medium">Current stock</th>
                  <th className="px-3 py-3 font-medium">Reorder level</th>
                  <th className="px-3 py-3 font-medium">Forecast demand</th>
                  <th className="px-3 py-3 font-medium">Projected stock</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recommendations.products.map((item) => (
                  <tr key={item.product_id}>
                    <td className="px-3 py-3">
                      <p className="font-medium text-slate-900">{item.product_name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{item.sku}</p>
                    </td>
                    <td className="px-3 py-3 tabular-nums">{formatUnits(item.current_stock)}</td>
                    <td className="px-3 py-3 tabular-nums">{formatUnits(item.reorder_level)}</td>
                    <td className="px-3 py-3 tabular-nums">{formatUnits(item.predicted_demand)}</td>
                    <td className="px-3 py-3 tabular-nums">{formatUnits(item.projected_stock_after_horizon)}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                        item.status === 'ATTENTION'
                          ? 'bg-amber-50 text-amber-800'
                          : item.status === 'MONITOR'
                            ? 'bg-accent-50 text-accent-700'
                            : 'bg-slate-100 text-slate-600'
                      }`}>
                        {item.status.replaceAll('_', ' ')}
                      </span>
                      {item.reasons?.length > 0 && (
                        <p className="mt-1 max-w-xs text-xs text-slate-500">
                          {item.reasons.join(' ')}
                        </p>
                      )}
                      {item.warnings?.map((warning) => (
                        <p key={warning} className="mt-1 max-w-xs text-xs text-amber-700">
                          {warning}
                        </p>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex min-h-36 items-center justify-center gap-3 rounded-control border border-dashed border-border px-6 text-center text-sm text-slate-500">
            <CircleAlert aria-hidden="true" size={18} />
            No product recommendation records are available.
          </div>
        )}
        {recommendations?.limitations?.map((limitation) => (
          <p key={limitation} className="mt-3 text-xs leading-5 text-slate-500">
            {limitation}
          </p>
        ))}
      </Card>
    </div>
  )
}

export default ForecastingPage
