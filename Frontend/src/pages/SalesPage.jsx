import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Eye,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react'
import Button from '../components/common/Button.jsx'
import Card from '../components/common/Card.jsx'
import PageHeader from '../components/common/PageHeader.jsx'
import { listAllProducts } from '../services/inventoryApi.js'
import {
  createSale,
  getSale,
  getSalesApiErrorMessage,
  listSales,
} from '../services/salesApi.js'
import {
  apiBaseUrl,
  apiConfigurationError,
} from '../services/api.js'
import { useAuth } from '../hooks/useAuth.js'

const BUSINESS_ID_PATTERN = /^[1-9]\d{0,18}$/
const PAGE_SIZE = 10
const EMPTY_FILTERS = { startDate: '', endDate: '' }
const QUANTITY_PATTERN = /^(?:0|[1-9]\d{0,10})(?:\.\d{1,3})?$/
let nextLineKey = 0

function isValidBusinessId(value) {
  if (!BUSINESS_ID_PATTERN.test(value)) return false
  return BigInt(value) <= 9223372036854775807n
}

function createSaleLine() {
  nextLineKey += 1
  return { key: nextLineKey, productId: '', quantity: '1' }
}

function formatCurrency(value) {
  return `₹${Number(value ?? 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function formatQuantity(value) {
  return Number(value ?? 0).toLocaleString(undefined, {
    maximumFractionDigits: 3,
  })
}

function toMilliUnits(value) {
  const [whole, fraction = ''] = String(value).split('.')
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'))
}

function fromMilliUnits(value) {
  return `${value / 1000n}.${String(value % 1000n).padStart(3, '0')}`
}

function estimateLineTotal(price, quantity) {
  return Math.round((Number(price) * Number(quantity) + Number.EPSILON) * 100) / 100
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

async function fetchSalesPage(businessId, page, filters) {
  const result = await listSales(businessId, {
    page,
    limit: PAGE_SIZE,
    ...filters,
  })
  const salesWithDetails = await Promise.all(
    result.data.map((sale) => getSale(businessId, sale.id)),
  )
  return { ...result, data: salesWithDetails }
}

function Notice({ children, variant = 'error' }) {
  const success = variant === 'success'
  return (
    <div
      className={`flex items-start gap-2 rounded-control border px-4 py-3 text-sm ${
        success
          ? 'border-accent-100 bg-accent-50 text-accent-700'
          : 'border-rose-200 bg-rose-50 text-rose-700'
      }`}
      role={success ? 'status' : 'alert'}
    >
      {success
        ? <CircleAlert aria-hidden="true" className="mt-0.5 shrink-0" size={16} />
        : <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={16} />}
      <span>{children}</span>
    </div>
  )
}

function SaleDetails({ sale, onClose }) {
  useEffect(() => {
    function handleEscape(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/45 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        aria-labelledby="sale-details-title"
        aria-modal="true"
        className="my-auto max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-card border border-border bg-white p-5 shadow-popover sm:p-6"
        role="dialog"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900" id="sale-details-title">
              Transaction #{sale.id}
            </h2>
            <p className="mt-1 text-sm text-slate-500">{sale.sale_reference}</p>
          </div>
          <button
            aria-label="Close sale details"
            className="rounded-control p-2 text-slate-500 hover:bg-slate-100"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>
        <dl className="mb-5 grid gap-4 rounded-control bg-slate-50 p-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">Date</dt>
            <dd className="mt-1 text-sm font-medium text-slate-800">{formatDate(sale.sale_date)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Status</dt>
            <dd className="mt-1 text-sm font-medium capitalize text-slate-800">{sale.status}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Total</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-900">{formatCurrency(sale.total_amount)}</dd>
          </div>
        </dl>
        {sale.notes && (
          <p className="mb-5 text-sm text-slate-600">
            <span className="font-medium text-slate-800">Note:</span> {sale.notes}
          </p>
        )}
        <div className="overflow-x-auto rounded-control border border-border">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3 text-right">Quantity</th>
                <th className="px-4 py-3 text-right">Unit price</th>
                <th className="px-4 py-3 text-right">Line total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sale.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-800">{item.product_name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{item.product_sku}</p>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatQuantity(item.quantity)} {item.unit_of_measure}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(item.unit_selling_price)}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatCurrency(item.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 flex justify-end">
          <Button onClick={onClose} variant="secondary">Close</Button>
        </div>
      </section>
    </div>
  )
}

function SalesPage({ page }) {
  const { businessId: BUSINESS_ID } = useAuth()
  const [sales, setSales] = useState([])
  const [products, setProducts] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 })
  const [currentPage, setCurrentPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [productsLoading, setProductsLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [lines, setLines] = useState([createSaleLine()])
  const [notes, setNotes] = useState('')
  const [formError, setFormError] = useState('')
  const [detailSale, setDetailSale] = useState(null)
  const [dateInputs, setDateInputs] = useState(EMPTY_FILTERS)
  const [activeFilters, setActiveFilters] = useState(EMPTY_FILTERS)

  const configured = Boolean(apiBaseUrl && isValidBusinessId(BUSINESS_ID))

  const loadPage = useCallback(async (targetPage, filters, includeProducts = false) => {
    setLoading(true)
    setError('')
    if (includeProducts) setProductsLoading(true)
    try {
      const [result, nextProducts] = await Promise.all([
        fetchSalesPage(BUSINESS_ID, targetPage, filters),
        includeProducts ? listAllProducts(BUSINESS_ID) : Promise.resolve(null),
      ])
      setSales(result.data)
      setPagination(result.pagination)
      setCurrentPage(targetPage)
      if (nextProducts) setProducts(nextProducts)
      return true
    } catch (loadError) {
      setError(getSalesApiErrorMessage(loadError))
      return false
    } finally {
      setLoading(false)
      if (includeProducts) setProductsLoading(false)
    }
  }, [BUSINESS_ID])

  useEffect(() => {
    if (!configured) return undefined
    let active = true

    async function loadInitialData() {
      try {
        const [result, nextProducts] = await Promise.all([
          fetchSalesPage(BUSINESS_ID, 1, EMPTY_FILTERS),
          listAllProducts(BUSINESS_ID),
        ])
        if (!active) return
        setSales(result.data)
        setPagination(result.pagination)
        setCurrentPage(1)
        setProducts(nextProducts)
        setError('')
      } catch (loadError) {
        if (active) setError(getSalesApiErrorMessage(loadError))
      } finally {
        if (active) {
          setLoading(false)
          setProductsLoading(false)
        }
      }
    }

    loadInitialData()
    return () => { active = false }
  }, [configured, BUSINESS_ID])

  const isLoading = configured && loading
  const isProductsLoading = configured && productsLoading

  const productById = new Map(products.map((product) => [String(product.id), product]))
  const estimatedTotal = lines.reduce((total, line) => {
    const product = productById.get(line.productId)
    const quantity = Number(line.quantity)
    if (!product || !Number.isFinite(quantity) || quantity <= 0) return total
    return total + estimateLineTotal(product.selling_price, quantity)
  }, 0)
  const inputClass =
    'mt-1.5 min-h-10 w-full rounded-control border border-border bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-brand-400 disabled:cursor-not-allowed disabled:bg-slate-50'

  function updateLine(key, field, value) {
    setLines((current) => current.map((line) => (
      line.key === key ? { ...line, [field]: value } : line
    )))
    setFormError('')
  }

  function addLine() {
    setLines((current) => [...current, createSaleLine()])
  }

  function removeLine(key) {
    setLines((current) => current.length > 1
      ? current.filter((line) => line.key !== key)
      : current)
    setFormError('')
  }

  async function submitSale(event) {
    event.preventDefault()
    setFormError('')
    setError('')
    setSuccess('')

    const quantitiesByProduct = new Map()
    const items = []
    for (const [index, line] of lines.entries()) {
      const product = productById.get(line.productId)
      if (!product) {
        setFormError(`Select a product for item ${index + 1}.`)
        return
      }
      if (!QUANTITY_PATTERN.test(line.quantity) || Number(line.quantity) <= 0) {
        setFormError(`Item ${index + 1} quantity must be greater than zero with at most three decimal places.`)
        return
      }
      const totalForProduct = (quantitiesByProduct.get(line.productId) ?? 0n) + toMilliUnits(line.quantity)
      quantitiesByProduct.set(line.productId, totalForProduct)
      items.push({ product_id: product.id, quantity: line.quantity })
    }

    for (const [productId, requested] of quantitiesByProduct) {
      const product = productById.get(productId)
      if (requested > toMilliUnits(product.stock_quantity)) {
        setFormError(
          `${product.name} has ${formatQuantity(product.stock_quantity)} available, but ${formatQuantity(fromMilliUnits(requested))} requested.`,
        )
        return
      }
    }

    setSubmitting(true)
    try {
      const sale = await createSale({
        business_id: BUSINESS_ID,
        items,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      })
      setSuccess(`Transaction #${sale.id} was recorded. Sales and inventory are being refreshed.`)
      setNotes('')
      setLines([createSaleLine()])
      setDateInputs(EMPTY_FILTERS)
      setActiveFilters(EMPTY_FILTERS)
      const refreshed = await loadPage(1, EMPTY_FILTERS, true)
      if (!refreshed) {
        setError('The sale was recorded, but the latest sales or inventory data could not be refreshed. Use Refresh to try again.')
      }
    } catch (submitError) {
      setFormError(getSalesApiErrorMessage(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  async function applyDateFilters(event) {
    event.preventDefault()
    if (dateInputs.startDate && dateInputs.endDate && dateInputs.startDate > dateInputs.endDate) {
      setError('Start date must be on or before end date.')
      return
    }
    const filters = { ...dateInputs }
    setActiveFilters(filters)
    await loadPage(1, filters)
  }

  async function clearDateFilters() {
    setDateInputs(EMPTY_FILTERS)
    setActiveFilters(EMPTY_FILTERS)
    await loadPage(1, EMPTY_FILTERS)
  }

  async function changePage(nextPage) {
    await loadPage(nextPage, activeFilters)
  }

  async function refresh() {
    await loadPage(currentPage, activeFilters, true)
  }

  const action = (
    <div className="flex flex-wrap gap-2">
      <Button
        className="w-full sm:w-auto"
        disabled={!configured}
        icon={RefreshCw}
        onClick={refresh}
        variant="secondary"
      >
        Refresh
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={!configured}
        icon={Plus}
        onClick={() => {
          setShowForm((visible) => !visible)
          setFormError('')
        }}
      >
        {showForm ? 'Close form' : 'New sale'}
      </Button>
    </div>
  )

  return (
    <div className="space-y-6">
      <PageHeader
        action={action}
        description="Record customer transactions, review sales history, and keep product availability up to date."
        icon={page?.icon ?? ShoppingCart}
        title={page?.title ?? 'Sales'}
      />

      {!configured && (
        <Notice>
          {!BUSINESS_ID
            ? 'Sign in with an authorized business workspace to load sales and products.'
            : !apiBaseUrl
              ? apiConfigurationError.message
              : 'The selected business workspace ID is invalid.'}
        </Notice>
      )}
      {success && <Notice variant="success">{success}</Notice>}
      {error && (
        <Notice>
          <span>{error}</span>
          <button className="ml-1 font-semibold underline" onClick={refresh} type="button">Retry</button>
        </Notice>
      )}

      {showForm && (
        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Create a sale</h2>
              <p className="mt-1 text-sm text-slate-500">
                Prices use the current product selling price; the backend calculates and saves the final total.
              </p>
            </div>
            {products.length > 0 && (
              <span className="rounded-control bg-slate-50 px-3 py-2 text-xs text-slate-500">
                {products.length} products loaded
              </span>
            )}
          </div>
          {formError && <div className="mb-4"><Notice>{formError}</Notice></div>}
          {isProductsLoading ? (
            <div className="flex min-h-24 items-center justify-center gap-2 text-sm text-slate-500">
              <LoaderCircle aria-hidden="true" className="animate-spin" size={18} />
              Loading products…
            </div>
          ) : products.length === 0 ? (
            <Notice>No products are available for this business. Add products with available stock before recording a sale.</Notice>
          ) : (
            <form className="space-y-5" onSubmit={submitSale}>
              <div className="space-y-3">
                {lines.map((line, index) => {
                  const selectedProduct = productById.get(line.productId)
                  const lineTotal = selectedProduct && Number(line.quantity) > 0
                    ? estimateLineTotal(selectedProduct.selling_price, line.quantity)
                    : 0
                  return (
                    <div className="grid gap-3 rounded-control border border-border p-3 sm:grid-cols-[minmax(0,2fr)_minmax(110px,1fr)_minmax(120px,1fr)_auto] sm:items-end" key={line.key}>
                      <label className="block text-sm font-medium text-slate-700">
                        Product
                        <select
                          className={inputClass}
                          onChange={(event) => updateLine(line.key, 'productId', event.target.value)}
                          required
                          value={line.productId}
                        >
                          <option value="">Select a product</option>
                          {products.map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.name} · {product.sku} · {formatQuantity(product.stock_quantity)} available
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-sm font-medium text-slate-700">
                        Quantity
                        <input
                          className={inputClass}
                          inputMode="decimal"
                          max={selectedProduct?.stock_quantity}
                          min="0.001"
                          onChange={(event) => updateLine(line.key, 'quantity', event.target.value)}
                          required
                          step="0.001"
                          type="number"
                          value={line.quantity}
                        />
                      </label>
                      <div className="text-sm">
                        <p className="text-slate-500">Line total</p>
                        <p className="mt-2 font-semibold tabular-nums text-slate-900">{formatCurrency(lineTotal)}</p>
                        {selectedProduct && (
                          <p className="mt-1 text-xs text-slate-500">
                            {formatCurrency(selectedProduct.selling_price)} / {selectedProduct.unit_of_measure}
                          </p>
                        )}
                      </div>
                      <button
                        aria-label={`Remove item ${index + 1}`}
                        className="inline-flex min-h-10 items-center justify-center rounded-control p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
                        disabled={lines.length === 1}
                        onClick={() => removeLine(line.key)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" size={17} />
                      </button>
                    </div>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <Button onClick={addLine} variant="secondary">Add another product</Button>
                <p className="text-right text-sm text-slate-500">
                  Estimated total
                  <span className="ml-3 text-xl font-semibold tabular-nums text-slate-900">
                    {formatCurrency(estimatedTotal)}
                  </span>
                </p>
              </div>
              <label className="block text-sm font-medium text-slate-700">
                Note (optional)
                <textarea
                  className={`${inputClass} min-h-20 py-2`}
                  maxLength={2000}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Add a note for this transaction"
                  value={notes}
                />
              </label>
              <div className="flex justify-end">
                <Button disabled={submitting || isProductsLoading} type="submit">
                  {submitting && <LoaderCircle aria-hidden="true" className="animate-spin" size={16} />}
                  {submitting ? 'Recording sale…' : 'Complete sale'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      <Card className="p-4 sm:p-5">
        <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end" onSubmit={applyDateFilters}>
          <label className="block text-sm font-medium text-slate-700">
            From
            <span className="relative mt-1.5 block">
              <CalendarDays aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                className={`${inputClass} mt-0 pl-9`}
                onChange={(event) => setDateInputs((current) => ({ ...current, startDate: event.target.value }))}
                type="date"
                value={dateInputs.startDate}
              />
            </span>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            To
            <span className="relative mt-1.5 block">
              <CalendarDays aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                className={`${inputClass} mt-0 pl-9`}
                onChange={(event) => setDateInputs((current) => ({ ...current, endDate: event.target.value }))}
                type="date"
                value={dateInputs.endDate}
              />
            </span>
          </label>
          <Button disabled={!configured || isLoading} type="submit">Apply dates</Button>
          <Button disabled={!configured || isLoading} onClick={clearDateFilters} variant="secondary">Clear</Button>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h2 className="font-semibold text-slate-900">Transactions</h2>
            <p className="mt-1 text-sm text-slate-500">
              {pagination.total} {pagination.total === 1 ? 'transaction' : 'transactions'}
              {(activeFilters.startDate || activeFilters.endDate) && ' in the selected date range'}
            </p>
          </div>
          <span className="rounded-control bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
            Page {currentPage} of {Math.max(pagination.totalPages, 1)}
          </span>
        </div>
        {isLoading ? (
          <div className="flex min-h-56 items-center justify-center gap-2 text-sm text-slate-500" role="status">
            <LoaderCircle aria-hidden="true" className="animate-spin" size={19} />
            Loading sales…
          </div>
        ) : sales.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center px-6 text-center">
            <span className="inline-flex size-12 items-center justify-center rounded-card bg-brand-50 text-brand-700">
              <ShoppingCart aria-hidden="true" size={22} />
            </span>
            <h3 className="mt-4 font-semibold text-slate-900">No sales found</h3>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              {activeFilters.startDate || activeFilters.endDate
                ? 'Try another date range or clear the filters.'
                : 'Completed transactions for this business will appear here.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Transaction</th>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-5 py-3">Products and quantities</th>
                    <th className="px-5 py-3 text-right">Total</th>
                    <th className="px-5 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sales.map((sale) => (
                    <tr className="align-top hover:bg-slate-50/70" key={sale.id}>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-800">#{sale.id}</p>
                        <p className="mt-1 text-xs text-slate-500">{sale.sale_reference}</p>
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-slate-600">{formatDate(sale.sale_date)}</td>
                      <td className="max-w-[360px] px-5 py-4">
                        <ul className="space-y-1.5">
                          {sale.items.map((item) => (
                            <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1" key={item.id}>
                              <span className="font-medium text-slate-800">{item.product_name}</span>
                              <span className="text-xs tabular-nums text-slate-500">
                                {formatQuantity(item.quantity)} {item.unit_of_measure}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-right font-semibold tabular-nums text-slate-900">
                        {formatCurrency(sale.total_amount)}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          aria-label={`View transaction ${sale.id}`}
                          className="inline-flex min-h-9 items-center gap-2 rounded-control px-3 text-sm font-medium text-brand-700 hover:bg-brand-50"
                          onClick={() => setDetailSale(sale)}
                          type="button"
                        >
                          <Eye aria-hidden="true" size={16} />
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3">
                <p className="text-xs text-slate-500">Page {currentPage} of {pagination.totalPages}</p>
                <div className="flex gap-2">
                  <Button
                    aria-label="Previous sales page"
                    className="min-h-9 px-3"
                    disabled={currentPage <= 1 || loading}
                    onClick={() => changePage(currentPage - 1)}
                    variant="secondary"
                  >
                    <ChevronLeft aria-hidden="true" size={16} />
                    Previous
                  </Button>
                  <Button
                    aria-label="Next sales page"
                    className="min-h-9 px-3"
                    disabled={currentPage >= pagination.totalPages || loading}
                    onClick={() => changePage(currentPage + 1)}
                    variant="secondary"
                  >
                    Next
                    <ChevronRight aria-hidden="true" size={16} />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
      {detailSale && <SaleDetails onClose={() => setDetailSale(null)} sale={detailSale} />}
    </div>
  )
}

export default SalesPage
