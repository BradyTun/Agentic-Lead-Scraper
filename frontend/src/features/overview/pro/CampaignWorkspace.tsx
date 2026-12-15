import type { Campaign } from '../../../shared/api/types'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { Empty, ErrorBanner, Loading, Panel } from '../../../shared/ui/layout'
import { STOP_LABEL, currency, date } from '../../../shared/format'
import { SearchField } from './SearchField'
import { SourceBadge, StateBadge } from '../../../shared/ui/badges'
import { campaignUrl, isRunning, matches, sourcesFor, time } from './campaignHelpers'
import { renderEvent } from '../../campaigns/run/renderEvent'
import { useRunData } from './useRunData'
import { useState } from 'react'

const count = new Intl.NumberFormat()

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
