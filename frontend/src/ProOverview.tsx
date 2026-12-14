import { useState } from 'react'
import { Activity, ArrowRight, ArrowUpRight, CalendarDays, CircleDollarSign, Layers3, LayoutDashboard, Search, Target } from 'lucide-react'
import { currency, date, MODE_LABEL, sourceLabel } from './api'
import type { Campaign } from './api'
import { Empty, Panel, StateBadge } from './ui'
import { CampaignWorkspace, LeadWorkspace, PortfolioHighlights, UsageWorkspace } from './ProWorkspace'
import './overview-pro.css'

const number = new Intl.NumberFormat()
const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
const dayNumber = new Intl.DateTimeFormat(undefined, { day: 'numeric' })
const outcomes = [
  { status: 'Qualified', label: 'Qualified', tone: 'qualified' },
  { status: 'Potentially Qualified', label: 'Potentially qualified', tone: 'potential' },
  { status: 'Early Match', label: 'Early match', tone: 'early' },
  { status: 'Needs Review', label: 'Needs review', tone: 'review' },
  { status: 'Insufficient Information', label: 'Insufficient evidence', tone: 'insufficient' },
  { status: 'Rejected', label: 'Rejected', tone: 'rejected' },
] as const

const queues = [
  { key: 'review', label: 'Awaiting review' },
  { key: 'active', label: 'In progress' },
  { key: 'failed', label: 'Failed' },
  { key: 'recent', label: 'Recent campaigns' },
] as const

const sections = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'campaigns', label: 'Campaigns', icon: Activity },
  { key: 'leads', label: 'Leads', icon: Layers3 },
  { key: 'usage', label: 'Usage', icon: CircleDollarSign },
] as const

function activeRun(campaign: Campaign) {
  return campaign.state === 'Planning' || campaign.state === 'Running' || campaign.state === 'Paused'
}

function dateBuckets(length: number) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Array.from({ length }, (_, index) => {
    const start = new Date(today)
    start.setDate(today.getDate() - length + index + 1)
    const end = new Date(start)
    end.setDate(start.getDate() + 1)
    return { start: start.getTime() / 1000, end: end.getTime() / 1000, label: dayName.format(start) }
  })
}

function formatElapsed(seconds: number) {
  if (seconds < 1) return '<1s'
  const whole = Math.floor(seconds)
  return whole < 60 ? `${whole}s` : `${Math.floor(whole / 60)}m ${whole % 60}s`
}

function ResearchBreakdown({ items }: { items: Campaign[] }) {
  const runs = items.filter(item => item.run_id && (item.research_sources || item.sources).length)
  const sourceCounts = new Map<string, number>()
  const models = new Map<string, { runs: number; calls: number; spend: number }>()

  for (const run of runs) {
    for (const source of new Set(run.research_sources || run.sources)) {
      const label = sourceLabel(source, run.source_names)
      sourceCounts.set(label, (sourceCounts.get(label) || 0) + 1)
    }
    const calls = run.usage?.model_calls || 0
    if (run.run_model && calls) {
      const model = models.get(run.run_model) || { runs: 0, calls: 0, spend: 0 }
      models.set(run.run_model, {
        runs: model.runs + 1, calls: model.calls + calls, spend: model.spend + (run.usage?.charged_usd || 0),
      })
    }
  }

  const sources = [...sourceCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const activity = [...models].sort((a, b) => b[1].calls - a[1].calls || a[0].localeCompare(b[0]))
  const durations = runs.flatMap(run => run.finished_at !== undefined && run.queued_at !== undefined
    ? [Math.max(0, run.finished_at - run.queued_at)] : []).sort((a, b) => a - b)
  const middle = Math.floor(durations.length / 2)
  const median = durations.length % 2 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2
  const health = [
    { label: 'Reached lead target', value: number.format(runs.filter(run => run.stop_reason === 'target_met').length) },
    { label: 'Failed runs', value: number.format(runs.filter(run => run.state === 'Failed').length) },
    { label: 'Stopped at a limit', value: number.format(runs.filter(run =>
      ['time_limit', 'budget_limit', 'iteration_limit'].includes(run.stop_reason || '')).length) },
    { label: 'Median elapsed time', value: durations.length ? formatElapsed(median) : '—' },
  ]

  return <div className="pro-breakdown">
    <Panel title="Source usage" description="Ranked runs using each source">
      <div className="pro-insights-body">
        {sources.length ? <ul className="pro-source-usage">{sources.map(([label, count]) => <li key={label}>
          <div><span>{label}</span><strong>{number.format(count)}</strong></div>
          <progress value={count} max={runs.length} aria-label={`${label}, ${count} of ${runs.length} ranked runs`} />
        </li>)}</ul> : <p className="pro-data-empty">No ranked runs in this selection.</p>}
        <div className="pro-insights-footer"><span>Source API requests</span>
          <strong>{number.format(runs.reduce((sum, run) => sum + (run.usage?.source_api_calls || 0), 0))}</strong></div>
      </div>
    </Panel>
    <Panel title="Model activity" description="Calls recorded by research model">
      <div className="pro-insights-body">
        {activity.length ? <div className="table-wrap"><table className="pro-model-table">
          <thead><tr><th>Model</th><th>Runs</th><th>Calls</th><th>Spend</th></tr></thead>
          <tbody>{activity.map(([model, usage]) => <tr key={model}>
            <th scope="row">{model}</th><td>{number.format(usage.runs)}</td><td>{number.format(usage.calls)}</td>
            <td>{currency(usage.spend, 6)}</td>
          </tr>)}</tbody>
        </table></div> : <p className="pro-data-empty">No model calls in this selection.</p>}
        <div className="pro-insights-footer"><a href="#models" className="text-link">AI Models <ArrowRight size={14} /></a></div>
      </div>
    </Panel>
    <Panel title="Run health" description="Ranked campaign outcomes">
      <div className="pro-insights-body"><dl className="pro-health-list">{health.map(item => <div key={item.label}>
        <dt>{item.label}</dt><dd>{item.value}</dd>
      </div>)}</dl></div>
    </Panel>
  </div>
}

export function ProOverview({ campaigns }: { campaigns: Campaign[] }) {
  const [section, setSection] = useState<(typeof sections)[number]['key']>('dashboard')
  const [campaignQuery, setCampaignQuery] = useState('')
  const [range, setRange] = useState(7)
  const [scope, setScope] = useState('live')
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [queue, setQueue] = useState<(typeof queues)[number]['key']>('review')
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
  const breakdown = outcomes.map(item => ({
    ...item, count: items.reduce((sum, run) => sum + (run.status_counts?.[item.status] ?? 0), 0),
  }))
  const graded = breakdown.reduce((sum, item) => sum + item.count, 0)
  const queued = (queue === 'review' ? pending : queue === 'active' ? active : queue === 'failed'
    ? items.filter(item => item.state === 'Failed') : items).filter(item =>
    `${item.name} ${item.location}`.toLowerCase().includes(query.trim().toLowerCase()))
  const days = buckets.map(day => ({
    ...day,
    count: items.filter(item => item.queued_at !== undefined && item.queued_at >= day.start && item.queued_at < day.end).length,
  }))
  const maxDay = Math.max(1, ...days.map(day => day.count))
  const selected = days.find(day => day.start === selectedDay) || days.filter(day => day.count).at(-1) || days[days.length - 1]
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
      <Panel title="Campaign activity" description="Runs started each day">
        <div className="pro-activity">
          <div className="pro-activity-total" aria-live="polite">
            <strong>{number.format(selected.count)}</strong><span>{selected.label}</span>
          </div>
          <div className="pro-activity-chart" aria-label="Daily campaign starts"
            style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
            {days.map((day, index) => <button key={day.start} type="button" className="pro-day"
              aria-label={`${day.label}, ${day.count} ${day.count === 1 ? 'run' : 'runs'} started`}
              aria-pressed={day.start === selected.start} onClick={() => setSelectedDay(day.start)}>
              <span className="pro-day-track"><span className="pro-day-bar" style={{ height: `${100 * day.count / maxDay}%` }} /></span>
              <span className="pro-day-label">{days.length <= 7 || index === 0 || index === days.length - 1 || (index + 1) % Math.ceil(days.length / 6) === 0
                ? dayNumber.format(day.start * 1000) : ''}</span>
            </button>)}
          </div>
        </div>
      </Panel>

      <Panel title="Lead outcomes" description="Latest qualification across selected campaigns">
        <div className="pro-outcomes">
          <div className="pro-outcome-track" aria-hidden="true">
            {breakdown.filter(item => item.count).map(item => <span key={item.status}
              className={`pro-outcome-${item.tone}`} style={{ flexGrow: item.count / graded }} />)}
          </div>
          <dl className="pro-outcome-list">{breakdown.map(item => <div key={item.status}>
            <dt><span className={`pro-outcome-dot pro-outcome-${item.tone}`} />{item.label}</dt>
            <dd>{number.format(item.count)}</dd>
          </div>)}</dl>
        </div>
      </Panel>
    </div>

    <ResearchBreakdown items={items} />
    <PortfolioHighlights items={items} openCampaigns={location => { setCampaignQuery(location); setSection('campaigns') }} />

    <Panel title="Campaign queue" actions={<a href="#campaigns" className="text-link">All campaigns <ArrowRight size={15} /></a>}>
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
    </>}
  </div>
}
