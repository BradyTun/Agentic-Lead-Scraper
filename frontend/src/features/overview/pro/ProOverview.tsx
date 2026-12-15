import type { Campaign } from '../../../shared/api/types'
import type { QueueFilter } from './CampaignQueue'
import { Activity, CalendarDays, CircleDollarSign, Layers3, LayoutDashboard, Target } from 'lucide-react'
import { CampaignActivity, dateBuckets } from './CampaignActivity'
import { CampaignQueue } from './CampaignQueue'
import { CampaignWorkspace } from './CampaignWorkspace'
import { LeadOutcomes } from './LeadOutcomes'
import { LeadWorkspace } from './LeadWorkspace'
import { PortfolioHighlights } from './PortfolioHighlights'
import { ResearchBreakdown, activeRun } from './ResearchBreakdown'
import { UsageWorkspace } from './UsageWorkspace'
import { currency } from '../../../shared/format'
import { useState } from 'react'
import './overview-pro.css'

const number = new Intl.NumberFormat()

const sections = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'campaigns', label: 'Campaigns', icon: Activity },
  { key: 'leads', label: 'Leads', icon: Layers3 },
  { key: 'usage', label: 'Usage', icon: CircleDollarSign },
] as const

export function ProOverview({ campaigns }: { campaigns: Campaign[] }) {
  const [section, setSection] = useState<(typeof sections)[number]['key']>('dashboard')
  const [campaignQuery, setCampaignQuery] = useState('')
  const [range, setRange] = useState(7)
  const [scope, setScope] = useState('live')
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [queue, setQueue] = useState<QueueFilter>('review')
  const [query, setQuery] = useState('')
  const buckets = dateBuckets(range)
  const matching = campaigns.filter(item => scope === 'all' || (scope === 'live' ? item.mode === 'live' : item.mode !== 'live'))
  const items = matching.filter(item => item.created_at >= buckets[0].start || (item.queued_at ?? 0) >= buckets[0].start)
  const active = items.filter(activeRun)
  const pending = items.filter(item => item.state === 'Awaiting Review')
  const totals = items.reduce((sum, item) => ({
    candidates: sum.candidates + item.candidates,
    qualified: sum.qualified + item.qualified,
    spend: sum.spend + (item.usage?.charged_usd || 0),
    scoredRuns: sum.scoredRuns + Number(Boolean(item.run_id && (item.research_sources || item.sources).length)),
  }), { candidates: 0, qualified: 0, spend: 0, scoredRuns: 0 })
  const share = totals.candidates ? Math.round(totals.qualified / totals.candidates * 100) : null
  const queued = (queue === 'review' ? pending : queue === 'active' ? active : queue === 'failed'
    ? items.filter(item => item.state === 'Failed') : items).filter(item =>
    `${item.name} ${item.location}`.toLowerCase().includes(query.trim().toLowerCase()))
  const metrics = [
    { label: 'Campaigns', value: number.format(items.length), detail: `${active.length} in progress · ${pending.length} awaiting review`, icon: Activity, tone: 'campaigns' },
    { label: 'Candidates', value: number.format(totals.candidates), detail: `Across ${number.format(totals.scoredRuns)} ranked runs`, icon: Layers3, tone: 'candidates' },
    { label: 'Qualified leads', value: number.format(totals.qualified), detail: share === null ? 'No candidates scored yet' : `${share}% of candidates qualified`, icon: Target, tone: 'qualified' },
    { label: 'Research spend', value: currency(totals.spend, 6), detail: 'Reported model charges', icon: CircleDollarSign, tone: 'spend' },
  ]

  return <div className="pro-overview">
    <nav className="pro-view-nav" aria-label="Pro workspace">
      {sections.map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-pressed={section === key}
        onClick={() => { if (key !== section) { setCampaignQuery(''); setSection(key) } }}>
        <Icon size={16} aria-hidden="true" />{label}
      </button>)}
    </nav>
    <div className="pro-toolbar">
      <div className="pro-filters">
        <label className="inline-filter"><CalendarDays size={15} /><span className="sr-only">Overview date range</span>
          <select value={range} onChange={event => { setRange(Number(event.target.value)); setSelectedDay(null) }}>
            <option value={7}>Last 7 days</option><option value={14}>Last 14 days</option><option value={30}>Last 30 days</option>
          </select>
        </label>
        <label className="inline-filter"><span className="sr-only">Overview campaign type</span>
          <select value={scope} onChange={event => { setScope(event.target.value); setSelectedDay(null) }}>
            <option value="live">Live campaigns</option><option value="demo">Demo campaigns</option><option value="all">All campaigns</option>
          </select>
        </label>
      </div>
      <span className="pro-refresh"><span className="tiny-dot green-dot" />Updates automatically</span>
    </div>

    {section === 'campaigns' && <CampaignWorkspace items={items} initialQuery={campaignQuery} />}
    {section === 'leads' && <LeadWorkspace items={items} />}
    {section === 'usage' && <UsageWorkspace items={items} summary={<ResearchBreakdown items={items} />} />}

    {section === 'dashboard' && <>
      <section className="pro-metrics" aria-label="Overview metrics">
        {metrics.map(({ label, value, detail, icon: Icon, tone }) => <article className={`pro-metric pro-metric-${tone}`} key={label}>
          <div className="pro-metric-top"><span>{label}</span><Icon size={18} /></div>
          <strong>{value}</strong><small>{detail}</small>
        </article>)}
      </section>
      <div className="pro-charts">
        <CampaignActivity items={items} buckets={buckets} selectedDay={selectedDay} setSelectedDay={setSelectedDay} />
        <LeadOutcomes items={items} />
      </div>
      <ResearchBreakdown items={items} />
      <PortfolioHighlights items={items} openCampaigns={location => { setCampaignQuery(location); setSection('campaigns') }} />
      <CampaignQueue queued={queued} queue={queue} setQueue={setQueue} query={query} setQuery={setQuery} />
    </>}
  </div>
}
