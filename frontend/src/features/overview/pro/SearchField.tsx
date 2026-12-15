import { Search } from 'lucide-react'

export function SearchField({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <label className="search-box pro-workspace-search"><Search size={15} /><span className="sr-only">{label}</span>
    <input placeholder={label} value={value} onChange={event => change(event.target.value)} /></label>
}
