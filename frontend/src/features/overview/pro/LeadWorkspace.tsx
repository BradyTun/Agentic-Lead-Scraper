import type { Campaign, LeadDetail, Results } from '../../../shared/api/types'
import { ArrowRight, Building2 } from 'lucide-react'
import { Badge, StateBadge } from '../../../shared/ui/badges'
import { Empty, ErrorBanner, Loading, Panel } from '../../../shared/ui/layout'
import { ExternalLink } from '../../../shared/ui/ExternalLink'
import { SearchField } from './SearchField'
import { isRunning, matches, sourcesFor } from './campaignHelpers'
import { useRunData } from './useRunData'
import { useState } from 'react'

const count = new Intl.NumberFormat()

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
