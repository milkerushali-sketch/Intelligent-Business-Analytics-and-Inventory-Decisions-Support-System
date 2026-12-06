import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Eye,
  LoaderCircle,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import Badge from '../components/common/Badge.jsx'
import Button from '../components/common/Button.jsx'
import Card from '../components/common/Card.jsx'
import EmptyState from '../components/common/EmptyState.jsx'
import PageHeader from '../components/common/PageHeader.jsx'
import {
  createProduct,
  createStockMovement,
  deleteProduct,
  getAlertSummary,
  getApiErrorMessage,
  getProduct,
  listCategories,
  listAlerts,
  listAllProducts,
  listStockMovements,
  listSuppliers,
  updateProduct,
} from '../services/inventoryApi.js'

const BUSINESS_ID = import.meta.env.VITE_BUSINESS_ID?.trim() ?? ''
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim() ?? ''
const PAGE_SIZE = 10
const MAX_DATABASE_ID = 9223372036854775807n

function isValidBusinessId(value) {
  if (!/^[1-9]\d{0,18}$/.test(value)) return false
  return BigInt(value) <= MAX_DATABASE_ID
}

function getStockStatus(product) {
  const stock = Number(product.stock_quantity)
  const reorder = Number(product.reorder_level)
  if (stock === 0) return 'OUT_OF_STOCK'
  if (stock <= reorder) return 'LOW_STOCK'
  return 'NORMAL'
}

function formatQuantity(value) {
  return Number(value ?? 0).toLocaleString(undefined, {
    maximumFractionDigits: 3,
  })
}

function formatMoney(value) {
  return Number(value ?? 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

function StatusBadge({ status }) {
  const display = {
    NORMAL: ['Normal', 'border-accent-100 bg-accent-50 text-accent-700'],
    LOW_STOCK: ['Low stock', 'border-amber-200 bg-amber-50 text-amber-800'],
    OUT_OF_STOCK: ['Out of stock', 'border-rose-200 bg-rose-50 text-rose-700'],
  }
  const [label, styles] = display[status] ?? display.NORMAL
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-control border px-2.5 py-1 text-xs font-semibold ${styles}`}>
      {label}
    </span>
  )
}

function Notice({ children, variant = 'error' }) {
  const styles = variant === 'success'
    ? 'border-accent-100 bg-accent-50 text-accent-700'
    : 'border-rose-200 bg-rose-50 text-rose-700'
  return (
    <div
      className={`flex items-start gap-2 rounded-control border px-4 py-3 text-sm ${styles}`}
      role={variant === 'success' ? 'status' : 'alert'}
    >
      {variant === 'success'
        ? <CircleAlert aria-hidden="true" className="mt-0.5 shrink-0" size={16} />
        : <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={16} />}
      <span>{children}</span>
    </div>
  )
}

function MetricCard({ label, value, detail, icon: Icon, tone = 'brand' }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-700',
    teal: 'bg-accent-50 text-accent-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
  }
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
            {value}
          </p>
          <p className="mt-1 text-xs text-slate-500">{detail}</p>
        </div>
        <span className={`inline-flex size-10 items-center justify-center rounded-control ${tones[tone]}`}>
          <Icon aria-hidden="true" size={19} />
        </span>
      </div>
    </Card>
  )
}

function Pagination({ page, totalPages, onChange }) {
  if (totalPages <= 1) return null
  return (
    <div className="flex items-center justify-between border-t border-border px-4 py-3">
      <p className="text-xs text-slate-500">
        Page {page} of {totalPages}
      </p>
      <div className="flex gap-2">
        <Button
          aria-label="Previous page"
          className="min-h-9 px-3"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          variant="secondary"
        >
          <ChevronLeft aria-hidden="true" size={16} />
          Previous
        </Button>
        <Button
          aria-label="Next page"
          className="min-h-9 px-3"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
          variant="secondary"
        >
          Next
          <ChevronRight aria-hidden="true" size={16} />
        </Button>
      </div>
    </div>
  )
}

function Modal({ title, children, onClose, wide = false }) {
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
        aria-labelledby="inventory-modal-title"
        aria-modal="true"
        className={`my-auto w-full rounded-card border border-border bg-white p-5 shadow-popover sm:p-6 ${wide ? 'max-w-2xl' : 'max-w-lg'}`}
        role="dialog"
      >
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900" id="inventory-modal-title">
            {title}
          </h2>
          <button
            aria-label="Close dialog"
            className="rounded-control p-2 text-slate-500 hover:bg-slate-100"
            onClick={onClose}
            type="button"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

const EMPTY_PRODUCT = {
  name: '',
  sku: '',
  category_id: '',
  supplier_id: '',
  purchase_price: '',
  selling_price: '',
  stock_quantity: '0',
  reorder_level: '0',
  unit_of_measure: 'each',
}

function ProductForm({ product, businessId, onClose, onSave }) {
  const [form, setForm] = useState(() => product
    ? {
        ...EMPTY_PRODUCT,
        ...product,
        category_id: String(product.category_id ?? ''),
        supplier_id: product.supplier_id == null ? '' : String(product.supplier_id),
      }
    : EMPTY_PRODUCT)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [categories, setCategories] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [lookupsLoading, setLookupsLoading] = useState(true)
  const [lookupError, setLookupError] = useState('')
  const editing = Boolean(product)

  useEffect(() => {
    let active = true

    async function loadLookups() {
      setLookupsLoading(true)
      setLookupError('')
      try {
        const [nextCategories, nextSuppliers] = await Promise.all([
          listCategories(businessId),
          listSuppliers(businessId),
        ])
        if (active) {
          setCategories(nextCategories)
          setSuppliers(nextSuppliers)
        }
      } catch (loadError) {
        if (active) setLookupError(getApiErrorMessage(loadError))
      } finally {
        if (active) setLookupsLoading(false)
      }
    }

    loadLookups()
    return () => { active = false }
  }, [businessId])

  function setField(event) {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!form.name.trim() || !form.sku.trim() || !form.category_id) {
      setError('Name, SKU, and category ID are required.')
      return
    }
    const decimalFields = [
      ['purchase_price', 2],
      ['selling_price', 2],
      ['reorder_level', 3],
      ...(!editing ? [['stock_quantity', 3]] : []),
    ]
    for (const [field, scale] of decimalFields) {
      const value = String(form[field]).trim()
      if (!new RegExp(`^(?:0|[1-9]\\d{0,${field.includes('price') ? 11 : 10}})(?:\\.\\d{1,${scale}})?$`).test(value)) {
        setError(`${field.replaceAll('_', ' ')} must be a non-negative number with at most ${scale} decimal places.`)
        return
      }
    }
    for (const field of ['category_id', ...(form.supplier_id ? ['supplier_id'] : [])]) {
      if (!/^[1-9]\d{0,18}$/.test(String(form[field]))) {
        setError(`${field.replace('_', ' ')} must be a positive ID.`)
        return
      }
    }
    if (form.name.trim().length > 200 || form.sku.trim().length > 100) {
      setError('Name must be at most 200 characters and SKU at most 100 characters.')
      return
    }

    const payload = {
      name: form.name.trim(),
      sku: form.sku.trim(),
      category_id: form.category_id,
      supplier_id: form.supplier_id ? form.supplier_id : null,
      purchase_price: form.purchase_price,
      selling_price: form.selling_price,
      reorder_level: form.reorder_level,
      unit_of_measure: form.unit_of_measure.trim() || 'each',
    }
    if (!editing) {
      payload.business_id = BUSINESS_ID
      payload.stock_quantity = form.stock_quantity
    }

    setSubmitting(true)
    try {
      await onSave(payload)
    } catch (saveError) {
      setError(getApiErrorMessage(saveError))
    } finally {
      setSubmitting(false)
    }
  }

  const inputClass = 'mt-1.5 min-h-10 w-full rounded-control border border-border bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-brand-400'
  const field = (label, name, { type = 'text', step, required = false, min } = {}) => (
    <label className="block text-sm font-medium text-slate-700" htmlFor={`product-${name}`}>
      {label}{required && <span className="text-rose-600"> *</span>}
      <input
        className={inputClass}
        id={`product-${name}`}
        min={min}
        name={name}
        onChange={setField}
        required={required}
        step={step}
        type={type}
        value={form[name] ?? ''}
      />
    </label>
  )

  return (
    <Modal onClose={onClose} title={editing ? 'Edit product' : 'Add product'} wide>
      <form className="space-y-4" onSubmit={submit}>
        {error && <Notice>{error}</Notice>}
        {lookupError && <Notice>Could not load categories and suppliers: {lookupError}</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          {field('Product name', 'name', { required: true })}
          {field('SKU', 'sku', { required: true })}
          <label className="block text-sm font-medium text-slate-700" htmlFor="product-category_id">
            Category<span className="text-rose-600"> *</span>
            <select
              className={inputClass}
              disabled={lookupsLoading || categories.length === 0}
              id="product-category_id"
              name="category_id"
              onChange={setField}
              required
              value={form.category_id}
            >
              <option value="">
                {lookupsLoading ? 'Loading categories…' : categories.length ? 'Select a category' : 'No categories available'}
              </option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700" htmlFor="product-supplier_id">
            Supplier (optional)
            <select
              className={inputClass}
              disabled={lookupsLoading}
              id="product-supplier_id"
              name="supplier_id"
              onChange={setField}
              value={form.supplier_id}
            >
              <option value="">No supplier</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
              ))}
            </select>
          </label>
          {field('Purchase price', 'purchase_price', { type: 'number', min: '0', step: '0.01', required: true })}
          {field('Selling price', 'selling_price', { type: 'number', min: '0', step: '0.01', required: true })}
          {field('Reorder level', 'reorder_level', { type: 'number', min: '0', step: '0.001', required: true })}
          {field('Unit of measure', 'unit_of_measure')}
          {!editing && field('Initial stock', 'stock_quantity', { type: 'number', min: '0', step: '0.001', required: true })}
        </div>
        <p className="rounded-control bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500">
          Select categories and suppliers from this business.
          {editing && ' Stock levels can only be changed through Stock In / Stock Out.'}
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={onClose} variant="secondary">Cancel</Button>
          <Button disabled={submitting || lookupsLoading || Boolean(lookupError) || categories.length === 0} type="submit">
            {submitting && <LoaderCircle aria-hidden="true" className="animate-spin" size={16} />}
            {editing ? 'Save changes' : 'Create product'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function ProductDetails({ product, onClose }) {
  const fields = [
    ['SKU', product.sku],
    ['Category ID', product.category_id],
    ['Supplier ID', product.supplier_id ?? 'Not assigned'],
    ['Purchase price', formatMoney(product.purchase_price)],
    ['Selling price', formatMoney(product.selling_price)],
    ['Current stock', `${formatQuantity(product.stock_quantity)} ${product.unit_of_measure ?? ''}`],
    ['Reorder level', formatQuantity(product.reorder_level)],
    ['Created', formatDate(product.created_at)],
    ['Last updated', formatDate(product.updated_at)],
  ]
  return (
    <Modal onClose={onClose} title={product.name}>
      <div className="mb-4"><StatusBadge status={getStockStatus(product)} /></div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-1 break-words text-sm font-medium text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 flex justify-end">
        <Button onClick={onClose} variant="secondary">Close</Button>
      </div>
    </Modal>
  )
}

function ProductTable({ products, loading, onDetails, onEdit, onDelete }) {
  if (loading) {
    return <div className="flex min-h-52 items-center justify-center gap-2 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} />Loading products…</div>
  }
  if (products.length === 0) {
    return (
      <EmptyState
        description="Try a different search or add your first product to this business."
        icon={Boxes}
        title="No products found"
      />
    )
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] text-left text-sm">
        <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Product</th>
            <th className="px-4 py-3">Category / supplier</th>
            <th className="px-4 py-3 text-right">Purchase</th>
            <th className="px-4 py-3 text-right">Selling</th>
            <th className="px-4 py-3 text-right">Current stock</th>
            <th className="px-4 py-3 text-right">Reorder level</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {products.map((product) => (
            <tr className="hover:bg-slate-50/70" key={product.id}>
              <td className="px-4 py-3.5">
                <p className="font-semibold text-slate-800">{product.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">{product.sku}</p>
              </td>
              <td className="px-4 py-3.5 text-xs text-slate-600">
                <p>Category #{product.category_id}</p>
                <p className="mt-1">{product.supplier_id ? `Supplier #${product.supplier_id}` : 'No supplier'}</p>
              </td>
              <td className="px-4 py-3.5 text-right tabular-nums">{formatMoney(product.purchase_price)}</td>
              <td className="px-4 py-3.5 text-right tabular-nums">{formatMoney(product.selling_price)}</td>
              <td className="px-4 py-3.5 text-right font-semibold tabular-nums">{formatQuantity(product.stock_quantity)} {product.unit_of_measure}</td>
              <td className="px-4 py-3.5 text-right tabular-nums">{formatQuantity(product.reorder_level)}</td>
              <td className="px-4 py-3.5"><StatusBadge status={getStockStatus(product)} /></td>
              <td className="px-4 py-3.5">
                <div className="flex justify-end gap-1">
                  <button aria-label={`View ${product.name}`} className="rounded-control p-2 text-slate-500 hover:bg-brand-50 hover:text-brand-700" onClick={() => onDetails(product.id)} type="button"><Eye size={16} /></button>
                  <button aria-label={`Edit ${product.name}`} className="rounded-control p-2 text-slate-500 hover:bg-brand-50 hover:text-brand-700" onClick={() => onEdit(product)} type="button"><Pencil size={16} /></button>
                  <button aria-label={`Delete ${product.name}`} className="rounded-control p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700" onClick={() => onDelete(product)} type="button"><Trash2 size={16} /></button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function AlertTable({ title, products, pagination, page, loading, onPageChange, emptyMessage }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {pagination && <span className="text-xs text-slate-500">{pagination.total} products</span>}
      </div>
      {loading ? (
        <div className="flex min-h-36 items-center justify-center gap-2 text-sm text-slate-500">
          <LoaderCircle className="animate-spin" size={17} />Loading alerts…
        </div>
      ) : products.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">{emptyMessage}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Product</th>
                <th className="px-5 py-3">Category / supplier</th>
                <th className="px-5 py-3 text-right">Current stock</th>
                <th className="px-5 py-3 text-right">Reorder level</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {products.map((product) => (
                <tr key={product.id}>
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-slate-800">{product.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{product.sku}</p>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600">
                    <p>{product.category_name ?? '—'}</p>
                    <p className="mt-1">{product.supplier_name ?? 'No supplier'}</p>
                  </td>
                  <td className="px-5 py-3.5 text-right font-semibold tabular-nums">{formatQuantity(product.stock_quantity)}</td>
                  <td className="px-5 py-3.5 text-right tabular-nums">{formatQuantity(product.reorder_level)}</td>
                  <td className="px-5 py-3.5"><StatusBadge status={product.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && pagination && (
        <Pagination page={page} totalPages={pagination.totalPages} onChange={onPageChange} />
      )}
    </Card>
  )
}

function MovementHistory({
  products,
  movements,
  pagination,
  page,
  loading,
  onPageChange,
  onApplyFilters,
}) {
  const [filters, setFilters] = useState({
    productId: '',
    movementType: '',
    startDate: '',
    endDate: '',
  })
  const setFilter = (event) => {
    const { name, value } = event.target
    setFilters((current) => ({ ...current, [name]: value }))
  }
  const inputClass = 'min-h-10 rounded-control border border-border bg-white px-3 text-sm text-slate-700'

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border px-5 py-4">
        <h2 className="font-semibold text-slate-900">Stock movement history</h2>
        <p className="mt-1 text-xs text-slate-500">Newest movements first. Historical stock snapshots are not provided by the movement API.</p>
      </div>
      <form
        className="grid gap-3 border-b border-border bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault()
          onApplyFilters(filters)
        }}
      >
        <label className="sr-only" htmlFor="movement-product-filter">Filter by product</label>
        <select className={inputClass} id="movement-product-filter" name="productId" onChange={setFilter} value={filters.productId}>
          <option value="">All products</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
        </select>
        <label className="sr-only" htmlFor="movement-type-filter">Filter by movement type</label>
        <select className={inputClass} id="movement-type-filter" name="movementType" onChange={setFilter} value={filters.movementType}>
          <option value="">All movement types</option>
          <option value="IN">Stock in</option>
          <option value="OUT">Stock out</option>
        </select>
        <label className="sr-only" htmlFor="movement-start-date">Start date</label>
        <input aria-label="Start date" className={inputClass} id="movement-start-date" name="startDate" onChange={setFilter} type="date" value={filters.startDate} />
        <label className="sr-only" htmlFor="movement-end-date">End date</label>
        <input aria-label="End date" className={inputClass} id="movement-end-date" name="endDate" onChange={setFilter} type="date" value={filters.endDate} />
        <Button className="min-h-10" type="submit" variant="secondary">Apply</Button>
      </form>
      {loading ? (
        <div className="flex min-h-44 items-center justify-center gap-2 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={17} />Loading movements…</div>
      ) : movements.length === 0 ? (
        <p className="px-5 py-12 text-center text-sm text-slate-500">No stock movements match these filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Product</th>
                <th className="px-5 py-3">Type</th>
                <th className="px-5 py-3 text-right">Quantity</th>
                <th className="px-5 py-3">Reason</th>
                <th className="px-5 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {movements.map((movement) => (
                <tr key={movement.id}>
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-slate-800">{movement.product_name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{movement.product_sku}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <Badge variant={movement.movement_type === 'IN' ? 'teal' : 'neutral'}>
                      {movement.movement_type === 'IN' ? 'Stock in' : 'Stock out'}
                    </Badge>
                  </td>
                  <td className="px-5 py-3.5 text-right font-semibold tabular-nums">{formatQuantity(movement.quantity)} {movement.unit_of_measure}</td>
                  <td className="max-w-64 truncate px-5 py-3.5 text-slate-600" title={movement.reason ?? movement.reference ?? '—'}>
                    {movement.reason ?? movement.reference ?? '—'}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3.5 text-xs text-slate-500">{formatDate(movement.movement_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && pagination && <Pagination page={page} totalPages={pagination.totalPages} onChange={onPageChange} />}
    </Card>
  )
}

function InventoryPage({ page: pageInfo }) {
  const [products, setProducts] = useState([])
  const [summary, setSummary] = useState(null)
  const [movements, setMovements] = useState([])
  const [movementPagination, setMovementPagination] = useState(null)
  const [movementPage, setMovementPage] = useState(1)
  const [movementFilters, setMovementFilters] = useState({})
  const [lowStock, setLowStock] = useState([])
  const [outOfStock, setOutOfStock] = useState([])
  const [lowPagination, setLowPagination] = useState(null)
  const [outPagination, setOutPagination] = useState(null)
  const [lowPage, setLowPage] = useState(1)
  const [outPage, setOutPage] = useState(1)
  const [activeTab, setActiveTab] = useState('products')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [productPage, setProductPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [movementLoading, setMovementLoading] = useState(false)
  const [alertsLoading, setAlertsLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [productModal, setProductModal] = useState(null)
  const [viewingProduct, setViewingProduct] = useState(null)
  const [movementType, setMovementType] = useState('IN')
  const [movementForm, setMovementForm] = useState({ productId: '', quantity: '', reason: '' })
  const [movementSubmitting, setMovementSubmitting] = useState(false)

  const configured = Boolean(API_BASE_URL && isValidBusinessId(BUSINESS_ID))

  async function refreshProducts() {
    const nextProducts = await listAllProducts(BUSINESS_ID)
    setProducts(nextProducts)
    return nextProducts
  }

  async function refreshSummary() {
    const nextSummary = await getAlertSummary(BUSINESS_ID)
    setSummary(nextSummary)
    return nextSummary
  }

  async function refreshMovements(pageNumber = movementPage, filters = movementFilters) {
    setMovementLoading(true)
    try {
      const result = await listStockMovements(BUSINESS_ID, pageNumber, filters)
      setMovements(result.data)
      setMovementPagination(result.pagination)
      setMovementPage(pageNumber)
    } finally {
      setMovementLoading(false)
    }
  }

  async function refreshAlerts(nextLowPage = lowPage, nextOutPage = outPage) {
    setAlertsLoading(true)
    try {
      const [lowResult, outResult] = await Promise.all([
        listAlerts('low-stock', BUSINESS_ID, nextLowPage),
        listAlerts('out-of-stock', BUSINESS_ID, nextOutPage),
      ])
      setLowStock(lowResult.data)
      setLowPagination(lowResult.pagination)
      setOutOfStock(outResult.data)
      setOutPagination(outResult.pagination)
      setLowPage(nextLowPage)
      setOutPage(nextOutPage)
    } finally {
      setAlertsLoading(false)
    }
  }

  async function refreshAll() {
    await Promise.all([
      refreshProducts(),
      refreshSummary(),
      refreshMovements(),
      refreshAlerts(),
    ])
  }

  useEffect(() => {
    if (!configured) return undefined
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const [productResult, summaryResult, movementResult, lowResult, outResult] = await Promise.all([
          listAllProducts(BUSINESS_ID),
          getAlertSummary(BUSINESS_ID),
          listStockMovements(BUSINESS_ID, 1),
          listAlerts('low-stock', BUSINESS_ID, 1),
          listAlerts('out-of-stock', BUSINESS_ID, 1),
        ])
        if (!active) return
        setProducts(productResult)
        setSummary(summaryResult)
        setMovements(movementResult.data)
        setMovementPagination(movementResult.pagination)
        setMovementPage(1)
        setLowStock(lowResult.data)
        setLowPagination(lowResult.pagination)
        setLowPage(1)
        setOutOfStock(outResult.data)
        setOutPagination(outResult.pagination)
        setOutPage(1)
      } catch (loadError) {
        if (active) setError(getApiErrorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [configured])

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase()
    return products.filter((product) => {
      const matchesSearch = !query
        || product.name.toLowerCase().includes(query)
        || product.sku.toLowerCase().includes(query)
      const matchesStatus = !statusFilter || getStockStatus(product) === statusFilter
      return matchesSearch && matchesStatus
    })
  }, [products, search, statusFilter])
  const totalProductPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE))
  const visibleProducts = filteredProducts.slice(
    (productPage - 1) * PAGE_SIZE,
    productPage * PAGE_SIZE,
  )

  function updateSearch(value) {
    setSearch(value)
    setProductPage(1)
  }

  function updateStatusFilter(event) {
    setStatusFilter(event.target.value)
    setProductPage(1)
  }

  async function saveProduct(payload) {
    setError('')
    try {
      if (productModal.mode === 'edit') {
        await updateProduct(BUSINESS_ID, productModal.product.id, payload)
      } else {
        await createProduct(payload)
      }
    } catch (saveError) {
      setError(`Product save failed: ${getApiErrorMessage(saveError)}`)
      throw saveError
    }
    const message = productModal.mode === 'edit' ? 'Product details updated.' : 'Product created.'
    setProductModal(null)
    setSuccess(message)
    try {
      await refreshAll()
    } catch (refreshError) {
      setError(`${message} Inventory data could not be refreshed: ${getApiErrorMessage(refreshError)}`)
    }
  }

  async function removeProduct(product) {
    const confirmed = window.confirm(
      `Delete ${product.name}? This cannot be undone. Products with stock or movement history may be rejected by the backend.`,
    )
    if (!confirmed) return
    setError('')
    setSuccess('')
    try {
      await deleteProduct(BUSINESS_ID, product.id)
    } catch (deleteError) {
      setError(`Could not delete ${product.name}: ${getApiErrorMessage(deleteError)}`)
      return
    }
    setSuccess(`${product.name} was deleted.`)
    try {
      await refreshAll()
    } catch (refreshError) {
      setError(`${product.name} was deleted, but inventory data could not be refreshed: ${getApiErrorMessage(refreshError)}`)
    }
  }

  async function showProduct(productId) {
    setError('')
    try {
      setViewingProduct(await getProduct(BUSINESS_ID, productId))
    } catch (detailError) {
      setError(`Product details could not be loaded: ${getApiErrorMessage(detailError)}`)
    }
  }

  async function submitMovement(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    const product = products.find((item) => String(item.id) === movementForm.productId)
    const quantity = Number(movementForm.quantity)
    if (!product) {
      setError('Select a product before submitting the movement.')
      return
    }
    if (!/^(?:0|[1-9]\d{0,10})(?:\.\d{1,3})?$/.test(movementForm.quantity) || quantity <= 0) {
      setError('Quantity must be greater than zero with at most three decimal places.')
      return
    }
    if (movementType === 'OUT' && quantity > Number(product.stock_quantity)) {
      setError(`Requested quantity exceeds available stock (${formatQuantity(product.stock_quantity)}).`)
      return
    }
    if (!movementForm.reason.trim()) {
      setError('A reason or note is required.')
      return
    }

    setMovementSubmitting(true)
    let result
    try {
      result = await createStockMovement({
        business_id: BUSINESS_ID,
        product_id: product.id,
        movement_type: movementType,
        quantity: movementForm.quantity,
        reason: movementForm.reason.trim(),
      })
    } catch (movementError) {
      setError(`Stock movement failed: ${getApiErrorMessage(movementError)}`)
      setMovementSubmitting(false)
      return
    }
    const successMessage =
      `Stock ${movementType === 'IN' ? 'in' : 'out'} recorded. Available stock changed from ${formatQuantity(result.stock.previous_quantity)} to ${formatQuantity(result.stock.updated_quantity)}.`
    setSuccess(successMessage)
    setMovementForm((current) => ({ ...current, quantity: '', reason: '' }))
    try {
      await refreshAll()
    } catch (refreshError) {
      setError(`${successMessage} Inventory data could not be refreshed: ${getApiErrorMessage(refreshError)}`)
    } finally {
      setMovementSubmitting(false)
    }
  }

  async function applyMovementFilters(filters) {
    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
      setError('Start date must be on or before end date.')
      return
    }
    setError('')
    setMovementFilters(filters)
    try {
      await refreshMovements(1, filters)
    } catch (filterError) {
      setError(getApiErrorMessage(filterError))
    }
  }

  async function changeMovementPage(nextPage) {
    try {
      await refreshMovements(nextPage)
    } catch (pageError) {
      setError(getApiErrorMessage(pageError))
    }
  }

  async function changeAlertPage(type, nextPage) {
    setError('')
    try {
      await refreshAlerts(type === 'low-stock' ? nextPage : lowPage, type === 'out-of-stock' ? nextPage : outPage)
    } catch (pageError) {
      setError(getApiErrorMessage(pageError))
    }
  }

  const tabs = [
    ['products', 'Products'],
    ['movements', 'Stock movements'],
    ['alerts', 'Alerts'],
  ]
  const selectedProduct = products.find((product) => String(product.id) === movementForm.productId)

  if (!configured) {
    return (
      <div className="space-y-6">
        <PageHeader description={pageInfo.description} icon={pageInfo.icon} title={pageInfo.title} />
        <Card className="p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-amber-50 text-amber-700">
              <AlertTriangle aria-hidden="true" size={21} />
            </span>
            <div>
              <h2 className="font-semibold text-slate-900">Inventory API configuration required</h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                Set <code>VITE_API_BASE_URL</code> and <code>VITE_BUSINESS_ID</code> in
                {' '}<code>Frontend/.env</code>, then restart the Vite server. The backend
                requires a business ID for inventory operations.
              </p>
              {!API_BASE_URL && <p className="mt-2 text-sm text-rose-700">VITE_API_BASE_URL is not set.</p>}
              {API_BASE_URL && !isValidBusinessId(BUSINESS_ID) && <p className="mt-2 text-sm text-rose-700">VITE_BUSINESS_ID must be a valid positive database ID.</p>}
            </div>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        action={
          <Button
            disabled={loading}
            icon={RefreshCw}
            onClick={async () => {
              setError('')
              setSuccess('')
              try {
                await refreshAll()
              } catch (refreshError) {
                setError(getApiErrorMessage(refreshError))
              }
            }}
            variant="secondary"
          >
            Refresh
          </Button>
        }
        description={pageInfo.description}
        icon={pageInfo.icon}
        title={pageInfo.title}
      />

      {error && <Notice>{error}</Notice>}
      {success && <Notice variant="success">{success}</Notice>}

      <section aria-label="Inventory summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard detail="In this business" icon={Boxes} label="Total products" tone="brand" value={loading ? '—' : (summary?.total_active_products ?? 0)} />
        <MetricCard detail="Above zero, at or below reorder level" icon={AlertTriangle} label="Low stock" tone="amber" value={loading ? '—' : (summary?.total_low_stock_products ?? 0)} />
        <MetricCard detail="No available units" icon={CircleAlert} label="Out of stock" tone="rose" value={loading ? '—' : (summary?.total_out_of_stock_products ?? 0)} />
        <MetricCard detail="Low stock plus out of stock" icon={PackagePlus} label="Requiring replenishment" tone="teal" value={loading ? '—' : (summary?.total_requiring_replenishment ?? 0)} />
      </section>

      <Card className="overflow-hidden">
        <div aria-label="Inventory sections" className="flex gap-1 overflow-x-auto border-b border-border px-4 pt-3" role="tablist">
          {tabs.map(([id, label]) => (
            <button
              aria-selected={activeTab === id}
              className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${activeTab === id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
              id={`inventory-tab-${id}`}
              key={id}
              onClick={() => setActiveTab(id)}
              role="tab"
              type="button"
            >
              {label}
            </button>
          ))}
        </div>

        {activeTab === 'products' && (
          <div aria-labelledby="inventory-tab-products" className="space-y-4 p-4 sm:p-5" role="tabpanel">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">Product catalogue</h2>
                <p className="mt-1 text-xs text-slate-500">{filteredProducts.length} matching products</p>
              </div>
              <Button icon={Plus} onClick={() => setProductModal({ mode: 'create' })}>Add product</Button>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="flex min-h-10 flex-1 items-center gap-2 rounded-control border border-border bg-white px-3 text-slate-500 focus-within:border-brand-400">
                <Search aria-hidden="true" size={16} />
                <span className="sr-only">Search products by name or SKU</span>
                <input
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
                  onChange={(event) => updateSearch(event.target.value)}
                  placeholder="Search name or SKU"
                  type="search"
                  value={search}
                />
              </label>
              <label className="sr-only" htmlFor="product-status-filter">Filter by stock status</label>
              <select className="min-h-10 rounded-control border border-border bg-white px-3 text-sm text-slate-700" id="product-status-filter" onChange={updateStatusFilter} value={statusFilter}>
                <option value="">All stock statuses</option>
                <option value="NORMAL">Normal</option>
                <option value="LOW_STOCK">Low stock</option>
                <option value="OUT_OF_STOCK">Out of stock</option>
              </select>
            </div>
            <div className="overflow-hidden rounded-control border border-border">
              <ProductTable
                loading={loading}
                onDelete={removeProduct}
                onDetails={showProduct}
                onEdit={(product) => setProductModal({ mode: 'edit', product })}
                products={visibleProducts}
              />
              {!loading && totalProductPages > 1 && (
                <Pagination page={productPage} totalPages={totalProductPages} onChange={setProductPage} />
              )}
            </div>
          </div>
        )}

        {activeTab === 'movements' && (
          <div className="space-y-5 p-4 sm:p-5" role="tabpanel">
            <Card className="p-5">
              <div className="mb-4">
                <h2 className="font-semibold text-slate-900">Record a stock movement</h2>
                <p className="mt-1 text-xs text-slate-500">Stock is updated only after the backend accepts this operation.</p>
              </div>
              <form className="grid gap-4 lg:grid-cols-2" onSubmit={submitMovement}>
                <label className="block text-sm font-medium text-slate-700" htmlFor="movement-operation">
                  Operation
                  <select className="mt-1.5 min-h-10 w-full rounded-control border border-border bg-white px-3 text-sm" id="movement-operation" onChange={(event) => setMovementType(event.target.value)} value={movementType}>
                    <option value="IN">Stock in</option>
                    <option value="OUT">Stock out</option>
                  </select>
                </label>
                <label className="block text-sm font-medium text-slate-700" htmlFor="movement-product">
                  Product
                  <select className="mt-1.5 min-h-10 w-full rounded-control border border-border bg-white px-3 text-sm" id="movement-product" onChange={(event) => setMovementForm((current) => ({ ...current, productId: event.target.value }))} required value={movementForm.productId}>
                    <option value="">Select a product</option>
                    {products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
                  </select>
                  {selectedProduct && <span className="mt-1 block text-xs text-slate-500">Available: {formatQuantity(selectedProduct.stock_quantity)} {selectedProduct.unit_of_measure}</span>}
                </label>
                <label className="block text-sm font-medium text-slate-700" htmlFor="movement-quantity">
                  Quantity
                  <input
                    className="mt-1.5 min-h-10 w-full rounded-control border border-border bg-white px-3 text-sm"
                    id="movement-quantity"
                    max={movementType === 'OUT' && selectedProduct ? selectedProduct.stock_quantity : undefined}
                    min="0.001"
                    onChange={(event) => setMovementForm((current) => ({ ...current, quantity: event.target.value }))}
                    required
                    step="0.001"
                    type="number"
                    value={movementForm.quantity}
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700" htmlFor="movement-reason">
                  Reason / notes
                  <input
                    className="mt-1.5 min-h-10 w-full rounded-control border border-border bg-white px-3 text-sm"
                    id="movement-reason"
                    maxLength={500}
                    onChange={(event) => setMovementForm((current) => ({ ...current, reason: event.target.value }))}
                    placeholder="e.g. Received supplier shipment"
                    required
                    value={movementForm.reason}
                  />
                </label>
                <div className="lg:col-span-2">
                  <Button disabled={movementSubmitting || loading || products.length === 0} icon={movementType === 'IN' ? ArrowDownToLine : ArrowUpFromLine} type="submit">
                    {movementSubmitting ? 'Submitting…' : `Submit stock ${movementType === 'IN' ? 'in' : 'out'}`}
                  </Button>
                </div>
              </form>
            </Card>
            <MovementHistory
              loading={movementLoading || loading}
              movements={movements}
              onApplyFilters={applyMovementFilters}
              onPageChange={changeMovementPage}
              page={movementPage}
              pagination={movementPagination}
              products={products}
            />
          </div>
        )}

        {activeTab === 'alerts' && (
          <div className="grid gap-5 p-4 sm:p-5 xl:grid-cols-2" role="tabpanel">
            <AlertTable
              emptyMessage="No products currently meet the low-stock alert rule."
              loading={alertsLoading || loading}
              onPageChange={(nextPage) => changeAlertPage('low-stock', nextPage)}
              page={lowPage}
              pagination={lowPagination}
              products={lowStock}
              title="Low-stock products"
            />
            <AlertTable
              emptyMessage="There are no out-of-stock products."
              loading={alertsLoading || loading}
              onPageChange={(nextPage) => changeAlertPage('out-of-stock', nextPage)}
              page={outPage}
              pagination={outPagination}
              products={outOfStock}
              title="Out of stock"
            />
          </div>
        )}
      </Card>

      {productModal && (
        <ProductForm
          businessId={BUSINESS_ID}
          onClose={() => setProductModal(null)}
          onSave={saveProduct}
          product={productModal.mode === 'edit' ? productModal.product : null}
        />
      )}
      {viewingProduct && <ProductDetails onClose={() => setViewingProduct(null)} product={viewingProduct} />}
    </div>
  )
}

export default InventoryPage
