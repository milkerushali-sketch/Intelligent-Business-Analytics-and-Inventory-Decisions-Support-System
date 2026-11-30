import { Search } from 'lucide-react'

function SearchInput() {
  return (
    <label className="flex h-10 w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-slate-500 transition-colors focus-within:border-blue-300 focus-within:bg-white">
      <Search aria-hidden="true" size={16} />
      <input
        aria-label="Search, coming soon"
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
        placeholder="Search"
        readOnly
        type="search"
      />
      <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400 lg:inline">
        /
      </kbd>
    </label>
  )
}

export default SearchInput
