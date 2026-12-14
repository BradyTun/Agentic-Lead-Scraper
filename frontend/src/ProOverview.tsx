import { useState } from 'react'
import { Activity, ArrowRight, ArrowUpRight, CalendarDays, CircleDollarSign, Layers3, Target } from 'lucide-react'
import { currency, date, MODE_LABEL } from './api'
import type { Campaign } from './api'
import { Empty, Panel, StateBadge } from './ui'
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
  { key: 'recent', label: 'Recent campaigns' },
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

export function ProOverview({ campaigns }: { campaigns: Campaign[] }) {
  const [range, setRange] = useState(7)
  const [scope, setScope] = useState('live')
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [queue, setQueue] = useState<(typeof queues)[number]['key']>('review')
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
  const queued = queue === 'review' ? pending : queue === 'active' ? active : items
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

    <Panel title="Campaign queue" actions={<a href="#campaigns" className="text-link">All campaigns <ArrowRight size={15} /></a>}>
      <div className="pro-queue">
        <div className="overview-switch" role="group" aria-label="Campaign queue filter">
          {queues.map(item => <button key={item.key} type="button" aria-pressed={queue === item.key}
            onClick={() => setQueue(item.key)}>{item.label}</button>)}
        </div>
        {queued.length ? <ul className="pro-queue-list">{queued.slice(0, 5).map(item => <li key={item.id}>
          <a href={`#${item.state === 'Awaiting Review' ? 'results' : item.state === 'Draft' ? 'draft' : 'campaign'}/${item.id}`}>
            <span className="pro-queue-name"><strong>{item.name}</strong>
              <small>{item.location} · {MODE_LABEL[item.mode]} · {date(item.created_at)}</small></span>
            <span className="pro-queue-status"><StateBadge state={item.state} /></span>
            <span className="pro-queue-count">{(item.research_sources || item.sources).length
              ? `${number.format(item.qualified)} qualified` : 'Search preview'}</span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </li>)}</ul> : <Empty title={queue === 'review' ? 'No campaigns awaiting review'
          : queue === 'active' ? 'No active campaigns' : 'No campaigns in this period'}
          description="Choose another date range or campaign type." />}
      </div>
    </Panel>
  </div>
}
