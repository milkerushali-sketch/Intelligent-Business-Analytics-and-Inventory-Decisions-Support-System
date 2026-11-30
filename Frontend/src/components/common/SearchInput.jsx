import { Search } from 'lucide-react'

function SearchInput() {
  return (
    <label className="flex h-10 w-full items-center gap-2 rounded-control border border-border bg-slate-50 px-3 text-slate-500 transition-colors focus-within:border-brand-400 focus-within:bg-white">
      <Search aria-hidden="true" size={16} />
      <input
        aria-label="Search (visual only)"
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
        placeholder="Search workspace"
        readOnly
        type="search"
      />
    </label>
  )
}

export default SearchInput
