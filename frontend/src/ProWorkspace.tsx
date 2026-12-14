import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, Building2, Search } from 'lucide-react'
import { currency, date, STOP_LABEL } from './api'
import type { Campaign, LeadDetail, Results } from './api'
import { renderEvent } from './CampaignViews'
import { Badge, Empty, ErrorBanner, ExternalLink, Loading, Panel, SourceBadge, StateBadge, useData } from './ui'

const count = new Intl.NumberFormat()
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const matches = (value: string, query: string) => value.toLowerCase().includes(query.trim().toLowerCase())
const sourcesFor = (campaign: Campaign) => campaign.research_sources || campaign.sources
const campaignUrl = (campaign: Campaign) => `#${campaign.state === 'Draft' ? 'draft' : 'campaign'}/${campaign.id}`
const isRunning = (campaign: Campaign) => campaign.state === 'Running' || campaign.state === 'Planning'

function useRunData<T>(path: string, active: boolean) {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => { if (!document.hidden) setRevision(value => value + 1) }, 4000)
    return () => window.clearInterval(id)
  }, [active])
  return useData<T>(path, revision * 2 + Number(active))
}

function SearchField({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <label className="search-box pro-workspace-search"><Search size={15} /><span className="sr-only">{label}</span>
    <input placeholder={label} value={value} onChange={event => change(event.target.value)} /></label>
}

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

export function CampaignWorkspace({ items, initialQuery }: { items: Campaign[]; initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery)
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('recent')
  const [selection, setSelection] = useState('')
  const statuses = [...new Set(items.map(item => item.state))]
  const rows = items.filter(item => (!status || item.state === status) && matches(`${item.name} ${item.location} ${item.profile_name}`, query))
    .sort((a, b) => sort === 'qualified' ? b.qualified - a.qualified
      : sort === 'spend' ? (b.usage?.charged_usd || 0) - (a.usage?.charged_usd || 0) : b.created_at - a.created_at)
  const selected = rows.find(item => item.id === selection) || rows[0]

  return <div className="pro-detail-grid">
    <Panel title="Campaign performance" description={`${count.format(rows.length)} ${rows.length === 1 ? 'campaign' : 'campaigns'} in this view`}>
      <div className="pro-workspace-filters">
        <SearchField label="Find campaigns" value={query} change={setQuery} />
        <label className="inline-filter"><span className="sr-only">Campaign status</span>
          <select aria-label="Campaign status" value={status} onChange={event => setStatus(event.target.value)}>
            <option value="">Any status</option>{status && !statuses.some(item => item === status) && <option>{status}</option>}
            {statuses.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="inline-filter"><span className="sr-only">Sort campaign performance</span>
          <select aria-label="Sort campaign performance" value={sort} onChange={event => setSort(event.target.value)}>
            <option value="recent">Most recent</option><option value="qualified">Most qualified</option><option value="spend">Highest spend</option>
          </select>
        </label>
      </div>
      {rows.length ? <div className="table-wrap pro-scroll-table"><table className="pro-workspace-table">
        <thead><tr><th>Campaign</th><th>Status</th><th className="number-cell">Candidates</th><th className="number-cell">Qualified</th></tr></thead>
        <tbody>{rows.map(item => <tr key={item.id} className={selected?.id === item.id ? 'pro-row-selected' : undefined}>
          <th scope="row"><button className="pro-row-button" type="button" aria-pressed={selected?.id === item.id}
            onClick={() => setSelection(item.id)}>{item.name}<small>{item.location} · {date(item.created_at)}</small></button></th>
          <td><StateBadge state={item.state} /></td><td className="number-cell">{sourcesFor(item).length ? count.format(item.candidates) : '—'}</td>
          <td className="number-cell">{sourcesFor(item).length ? `${item.qualified} / ${item.target_count}` : '—'}</td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No matching campaigns" description="Try another status or search term." />}
    </Panel>
    {selected && <CampaignInspector key={selected.id} campaign={selected} />}
  </div>
}

function CampaignInspector({ campaign }: { campaign: Campaign }) {
  const data = useRunData<Campaign>(`/campaigns/${campaign.id}`, isRunning(campaign))
  const latest = data.value || campaign
  const sources = sourcesFor(latest)
  const events = (data.value?.events || []).filter(item => item.kind !== 'usage' && item.kind !== 'qualification').slice(-6).reverse()

  return <Panel title="Campaign details" actions={<a className="text-link" href={campaignUrl(latest)}>
    Open campaign <ArrowUpRight size={14} /></a>}>
    <div className="pro-inspector">
      <ErrorBanner message={data.error} />
      <div className="pro-inspector-title"><h3>{latest.name}</h3><StateBadge state={latest.state} /></div>
      <div className="source-badges">{sources.map(source => <SourceBadge key={source} source={source}
        name={latest.source_names?.[source]} fixture={latest.mode !== 'live'} />)}</div>
      {sources.length > 0 && <div className="pro-inspector-target">
        <div><span>Lead target</span><strong>{latest.qualified} / {latest.target_count}</strong></div>
        <progress max={latest.target_count} value={Math.min(latest.qualified, latest.target_count)} aria-label="Campaign lead target" />
      </div>}
      <dl className="pro-health-list">
        <div><dt>Research model</dt><dd>{latest.run_model || (latest.run_id && sources.length ? 'Local rules' : '—')}</dd></div>
        <div><dt>Source API requests</dt><dd>{count.format(latest.usage?.source_api_calls || 0)}</dd></div>
        <div><dt>Reported spend</dt><dd>{currency(latest.usage?.charged_usd || 0, 6)}</dd></div>
        {latest.stop_reason && <div><dt>Stop reason</dt><dd>{STOP_LABEL[latest.stop_reason] || latest.stop_reason}</dd></div>}
      </dl>
      {data.loading && !data.value ? <Loading label="Loading campaign activity…" /> : events.length > 0 && <>
        <h4>Recent run activity</h4>
        <ol className="pro-inspector-events">{events.map(event => {
          const rendered = renderEvent(event)
          return <li key={event.id}><time>{time.format(event.at * 1000)}</time>
            <div><strong>{rendered.title}</strong>{rendered.text && <small>{rendered.text}</small>}</div></li>
        })}</ol>
      </>}
      {latest.run_id && sources.length > 0 && <a className="text-link" href={`#results/${latest.id}`}>Review ranked leads <ArrowRight size={14} /></a>}
    </div>
  </Panel>
}

export function LeadWorkspace({ items }: { items: Campaign[] }) {
  const [selection, setSelection] = useState('')
  const eligible = items.filter(item => item.run_id && sourcesFor(item).length)
  const selected = eligible.find(item => item.id === selection) || eligible.find(item => item.candidates > 0) || eligible[0]

  if (!selected) return <Panel><Empty title="No ranked campaigns in this selection" description="Choose another date range or campaign type." /></Panel>
  return <>
    <div className="pro-toolbar pro-lead-toolbar">
      <label className="inline-filter"><span className="sr-only">Lead campaign</span>
        <select aria-label="Lead campaign" value={selected.id} onChange={event => setSelection(event.target.value)}>
          {eligible.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <a href={`#results/${selected.id}`} className="button secondary compact">Open lead review <ArrowRight size={14} /></a>
    </div>
    <CampaignLeads key={selected.id} campaign={selected} />
  </>
}

function CampaignLeads({ campaign }: { campaign: Campaign }) {
  const data = useRunData<Results>(`/campaigns/${campaign.id}/leads`, isRunning(campaign))
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState('')
  const [sort, setSort] = useState('rank')
  const [selection, setSelection] = useState('')
  const leads = data.value?.leads || []
  const levels = [...new Set(leads.map(item => item.status))]
  const rows = leads.filter(item => (!level || item.status === level)
    && matches([item.name, ...item.loc, ...item.categories].join(' '), query))
    .sort((a, b) => sort === 'fit' ? b.score - a.score : sort === 'coverage' ? b.coverage - a.coverage : 0)
  const selected = rows.find(item => item.id === selection) || rows[0]

  return <div className="pro-detail-grid">
    <Panel title="Lead explorer" description={`${count.format(rows.length)} of ${count.format(leads.length)} candidates`}>
      <div className="pro-workspace-filters">
        <SearchField label="Find leads" value={query} change={setQuery} />
        <label className="inline-filter"><span className="sr-only">Qualification status</span>
          <select aria-label="Qualification status" value={level} onChange={event => setLevel(event.target.value)}>
            <option value="">Any qualification</option>{level && !levels.includes(level) && <option>{level}</option>}
            {levels.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="inline-filter"><span className="sr-only">Sort leads</span>
          <select aria-label="Sort leads" value={sort} onChange={event => setSort(event.target.value)}>
            <option value="rank">Campaign rank</option><option value="fit">Highest fit</option><option value="coverage">Most coverage</option>
          </select>
        </label>
      </div>
      <ErrorBanner message={data.error} />
      {data.loading && !data.value ? <Loading /> : rows.length ? <div className="table-wrap pro-scroll-table">
        <table className="pro-workspace-table"><thead><tr>
          <th>Business</th><th>Qualification</th><th className="number-cell">Fit</th><th className="number-cell">Coverage</th>
        </tr></thead><tbody>{rows.map(item => <tr key={item.id} className={selected?.id === item.id ? 'pro-row-selected' : undefined}>
          <th scope="row"><button className="pro-row-button" type="button" aria-pressed={selected?.id === item.id} onClick={() => setSelection(item.id)}>
            {item.name}<small>{[...item.loc, ...item.categories].join(' · ') || 'No location or category evidence'}</small></button></th>
          <td><StateBadge state={item.status} /></td><td className="number-cell">{item.score}</td>
          <td className="number-cell">{item.coverage}%</td>
        </tr>)}</tbody></table>
      </div> : <Empty title={leads.length ? 'No matching leads' : 'No candidates yet'} description={leads.length
        ? 'Adjust the search or qualification filter.' : 'Choose a campaign that has collected candidates.'} />}
    </Panel>
    {selected && <LeadInspector key={selected.id} id={selected.id} active={isRunning(campaign)} />}
  </div>
}

function LeadInspector({ id, active }: { id: string; active: boolean }) {
  const data = useRunData<LeadDetail>(`/leads/${id}`, active)
  const lead = data.value
  const checks = lead?.result.criteria.filter(item => item.weight > 0) || []
  const facts = lead?.evidence.slice(0, 5) || []
  const attributions = [...new Set(facts.map(fact => fact.attribution).filter(Boolean))]
  return <Panel title="Lead evidence">
    <div className="pro-inspector">
      <ErrorBanner message={data.error} />
      {data.loading && !lead && <Loading />}
      {lead && <>
        <div className="pro-inspector-title"><h3><Building2 size={16} />{lead.name}</h3><StateBadge state={lead.status} /></div>
        <div className="source-badges"><Badge>{lead.score}/100 fit</Badge><Badge>{lead.coverage}% coverage</Badge></div>
        <p className="pro-inspector-copy">{lead.result.explanation}</p>
        <h4>Qualification checks</h4>
        <p className="pro-inspector-copy">
          {checks.filter(item => item.score !== null).length} of {checks.length} weighted criteria assessed.
        </p>
        <dl className="pro-health-list">{checks.map(item => <div key={item.key}>
          <dt>{item.label}</dt><dd className={`pro-criterion-${item.status}`}>{item.status}</dd>
        </div>)}</dl>
        {facts.length > 0 && <><h4>Observed facts</h4>
          <ul className="pro-lead-facts">{facts.map(fact => <li key={fact.id}><div>
            <span>{fact.field.replaceAll('_', ' ')}</span><strong>{fact.value}</strong></div>
            <ExternalLink href={fact.source_url}>Source</ExternalLink></li>)}</ul>
          {!!attributions.length && <small className="pro-inspector-copy">{attributions.join(' · ')}</small>}</>}
      </>}
    </div>
  </Panel>
}

export function UsageWorkspace({ items, summary }: { items: Campaign[]; summary: ReactNode }) {
  const ranked = items.filter(item => item.run_id && sourcesFor(item).length)
  const charges = ranked.reduce((value, item) => value + (item.usage?.charged_usd || 0), 0)
  const qualified = ranked.reduce((value, item) => value + item.qualified, 0)
  const budget = ranked.reduce((value, item) => value + item.budget_usd, 0)
  const reserved = ranked.reduce((value, item) => value + (item.usage?.reserved_usd || 0), 0)
  const input = ranked.reduce((value, item) => value + (item.usage?.input_tokens || 0), 0)
  const output = ranked.reduce((value, item) => value + (item.usage?.output_tokens || 0), 0)
  const tokens = input + output

  return <>
    <div className="pro-extra-grid">
      <Panel title="Budget and spend" description="Combined limits for the ranked campaigns in this view">
        <div className="pro-insights-body"><dl className="pro-health-list">
          <div><dt>Campaign budgets</dt><dd>{currency(budget)}</dd></div>
          <div><dt>Reported charges</dt><dd>{currency(charges, 6)}</dd></div>
          <div><dt>Reserved or uncertain</dt><dd>{currency(reserved, 6)}</dd></div>
          <div><dt>Spend per qualified lead</dt><dd>{qualified ? currency(charges / qualified, 6) : '—'}</dd></div>
        </dl></div>
      </Panel>
      <Panel title="Token usage" description="Input and output recorded by model calls">
        <div className="pro-insights-body">
          <div className="pro-outcome-track" aria-hidden="true">
            {tokens > 0 && <><span className="pro-outcome-potential" style={{ flexGrow: input / tokens }} />
              <span className="pro-outcome-early" style={{ flexGrow: output / tokens }} /></>}
          </div>
          <dl className="pro-outcome-list">
            <div><dt><span className="pro-outcome-dot pro-outcome-potential" />Input tokens</dt><dd>{count.format(input)}</dd></div>
            <div><dt><span className="pro-outcome-dot pro-outcome-early" />Output tokens</dt><dd>{count.format(output)}</dd></div>
            <div><dt>Total tokens</dt><dd>{count.format(tokens)}</dd></div>
          </dl>
        </div>
      </Panel>
    </div>
    {summary}
    <Panel title="Campaign usage ledger">
      {ranked.length ? <div className="table-wrap pro-scroll-table"><table className="pro-workspace-table">
        <thead><tr><th>Campaign</th><th className="number-cell">Model calls</th><th className="number-cell">Source requests</th>
          <th className="number-cell">Budget</th><th className="number-cell">Charges</th></tr></thead>
        <tbody>{ranked.map(item => <tr key={item.id}><th scope="row"><a className="pro-row-button" href={campaignUrl(item)}>
          {item.name}<small>{item.run_model || 'Local rules'}</small></a></th>
          <td className="number-cell">{count.format(item.usage?.model_calls || 0)}</td>
          <td className="number-cell">{count.format(item.usage?.source_api_calls || 0)}</td>
          <td className="number-cell">{currency(item.budget_usd)}</td>
          <td className="number-cell">{currency(item.usage?.charged_usd || 0, 6)}</td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No usage to show" description="Choose a range with ranked campaigns." />}
    </Panel>
  </>
}
