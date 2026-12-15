import type { Campaign } from '../../../shared/api/types'
import { ArrowRight } from 'lucide-react'
import { Panel } from '../../../shared/ui/layout'
import { isRunning, sourcesFor } from './campaignHelpers'

const count = new Intl.NumberFormat()

export function PortfolioHighlights({ items, openCampaigns }: { items: Campaign[]; openCampaigns: (query: string) => void }) {
  const targets = items.filter(item => item.run_id && sourcesFor(item).length)
    .sort((a, b) => Number(isRunning(b)) - Number(isRunning(a)) || (b.queued_at ?? 0) - (a.queued_at ?? 0)).slice(0, 4)
  const locations = new Map<string, { campaigns: number; candidates: number }>()
  for (const item of items) {
    const result = locations.get(item.location) || { campaigns: 0, candidates: 0 }
    locations.set(item.location, { campaigns: result.campaigns + 1, candidates: result.candidates + item.candidates })
  }
  const busiest = [...locations].sort((a, b) => b[1].candidates - a[1].candidates || b[1].campaigns - a[1].campaigns).slice(0, 4)

  return <div className="pro-extra-grid">
    <Panel title="Lead targets" description="Progress across recent ranked runs">
      {targets.length ? <ul className="pro-targets">{targets.map(item => <li key={item.id}>
        <a href={`#results/${item.id}`}>{item.name}</a><span>{item.qualified} / {item.target_count}</span>
        <progress value={Math.min(item.qualified, item.target_count)} max={item.target_count}
          aria-label={`${item.name}, ${item.qualified} of ${item.target_count} qualified`} />
      </li>)}</ul> : <p className="pro-panel-empty">Ranked runs will appear here.</p>}
    </Panel>
    <Panel title="Target markets" description="Candidates grouped by campaign location">
      {busiest.length ? <ul className="pro-market-list">{busiest.map(([location, result]) => <li key={location}>
        <button type="button" onClick={() => openCampaigns(location)}>
          <span><strong>{location}</strong><small>{result.campaigns} {result.campaigns === 1 ? 'campaign' : 'campaigns'}</small></span>
          <span className="pro-market-count">{count.format(result.candidates)} candidates <ArrowRight size={14} /></span>
        </button>
      </li>)}</ul> : <p className="pro-panel-empty">Campaign locations will appear here.</p>}
    </Panel>
  </div>
}
