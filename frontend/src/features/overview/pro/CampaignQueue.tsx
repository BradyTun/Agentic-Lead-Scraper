import type { Campaign } from '../../../shared/api/types'
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react'
import { Empty, Panel } from '../../../shared/ui/layout'
import { MODE_LABEL, currency, date } from '../../../shared/format'
import { StateBadge } from '../../../shared/ui/badges'

const number = new Intl.NumberFormat()

const queues = [
  { key: 'review', label: 'Awaiting review' },
  { key: 'active', label: 'In progress' },
  { key: 'failed', label: 'Failed' },
  { key: 'recent', label: 'Recent campaigns' },
] as const

export type QueueFilter = (typeof queues)[number]['key']

export function CampaignQueue({ queued, queue, setQueue, query, setQuery }: {
  queued: Campaign[]
  queue: QueueFilter
  setQueue: (queue: QueueFilter) => void
  query: string
  setQuery: (query: string) => void
}) {
  return <Panel title="Campaign queue" actions={<a href="#campaigns" className="text-link">All campaigns <ArrowRight size={15} /></a>}>
    <div className="pro-queue">
      <div className="pro-toolbar pro-queue-toolbar">
        <div className="overview-switch" role="group" aria-label="Campaign queue filter">
          {queues.map(item => <button key={item.key} type="button" aria-pressed={queue === item.key}
            onClick={() => setQueue(item.key)}>{item.label}</button>)}
        </div>
        <label className="search-box"><Search size={15} /><span className="sr-only">Search campaign queue</span>
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a campaign" />
        </label>
      </div>
      {queued.length ? <>
        <div className="pro-queue-head" aria-hidden="true">
          <span>Campaign</span><span>Status</span><span>Candidates</span><span>Qualified</span><span>Spend</span><span />
        </div>
        <ul className="pro-queue-list">{queued.slice(0, 6).map(item => <li key={item.id}>
          <a href={`#${item.state === 'Awaiting Review' ? 'results' : item.state === 'Draft' ? 'draft' : 'campaign'}/${item.id}`}>
          <span className="pro-queue-name"><strong>{item.name}</strong>
            <small>{item.location} · {MODE_LABEL[item.mode]} · {date(item.created_at)}</small></span>
          <span className="pro-queue-status"><StateBadge state={item.state} /></span>
          {(item.research_sources || item.sources).length ? <>
            <span className="pro-queue-candidates"><span className="sr-only">Candidates </span>{number.format(item.candidates)}</span>
            <span className="pro-queue-count"><span className="sr-only">Qualified </span>{number.format(item.qualified)}
              <span className="pro-queue-mobile-label" aria-hidden="true"> qualified</span></span>
            <span className="pro-queue-spend"><span className="sr-only">Spend </span>{currency(item.usage?.charged_usd || 0, 6)}</span>
          </> : <span className="pro-queue-count pro-queue-preview">Search preview</span>}
          <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </li>)}</ul>
      </> : <Empty title={query.trim() ? 'No matching campaigns' : queue === 'review' ? 'No campaigns awaiting review'
        : queue === 'active' ? 'No active campaigns' : queue === 'failed' ? 'No failed campaigns' : 'No campaigns in this period'}
        description={query.trim() ? 'Try a different campaign name or location.' : 'Choose another date range or campaign type.'} />}
    </div>
  </Panel>
}
