import type { Campaign, Results } from '../../shared/api/types'
import { ArrowLeft, ArrowRight, Building2, Check, Download, GitMerge, Search } from 'lucide-react'
import { CampaignPlatformResults } from '../sources/CampaignPlatformResults'
import { Empty, ErrorBanner, Heading, Loading, Panel } from '../../shared/ui/layout'
import { LeadSheet } from './LeadSheet'
import { ModeBadge, SourceBadge, StateBadge } from '../../shared/ui/badges'
import { request } from '../../shared/api/request'
import { useData } from '../../shared/hooks/useData'
import { useEffect, useState } from 'react'

export function ReviewView({ id }: { id: string }) {
  const [revision, setRevision] = useState(0)
  const campaign = useData<Campaign>(`/campaigns/${id}`, revision)
  const data = useData<Results>(`/campaigns/${id}/leads`, revision)
  const [selection, setSelection] = useState('')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [showDuplicates, setShowDuplicates] = useState(false)
  const leads = data.value?.leads || []
  const matches = data.value?.duplicates || []
  const visible = leads.filter(lead => (filter === 'all' || lead.status === filter)
    && (!query || [lead.name, ...lead.categories, ...lead.loc].join(' ').toLowerCase().includes(query.toLowerCase())))
  const isRunning = campaign.value?.state === 'Running' || campaign.value?.state === 'Planning'
  const platformOnly = Boolean(campaign.value?.run_id && !(campaign.value.research_sources || campaign.value.sources).length)
  const leadLevels = ['Qualified', 'Potentially Qualified', 'Early Match'].map(level =>
    `${leads.filter(lead => lead.status === level).length} ${level.toLowerCase()}`)
  useEffect(() => {
    if (!isRunning) return
    const timer = setInterval(() => setRevision(value => value + 1), 2500)
    return () => clearInterval(timer)
  }, [isRunning])
  async function resolve(duplicateId: string, decision: 'merge' | 'dismiss') {
    setBusy(duplicateId); setError('')
    try {
      await request(`/duplicates/${duplicateId}`, 'POST', { decision })
      setSelection(''); setRevision(value => value + 1)
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  async function complete() {
    setBusy('complete'); setError('')
    try {
      campaign.setValue(await request<Campaign>(`/campaigns/${id}/control`, 'POST', { action: 'complete' }))
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  return <>
    <a className="back-link" href={`#campaign/${id}`}><ArrowLeft size={15} /> Campaign run</a>
    <Heading title={platformOnly ? 'Campaign results' : 'Ranked results'} description={campaign.value?.name || 'Review lead fit, supporting evidence, and research gaps.'}>
      {visible.some(lead => lead.exportable !== false) && <a className="button secondary"
        href={`/api/campaigns/${id}/leads.xlsx?${new URLSearchParams({ status: filter === 'all' ? '' : filter, query })}`}>
        <Download size={16} /> Export to Excel</a>}
      {campaign.value?.state === 'Awaiting Review' && <button className="button primary" disabled={Boolean(busy)}
        onClick={() => void complete()}><Check size={16} /> Complete review</button>}
    </Heading>
    <ErrorBanner message={error || data.error || campaign.error} />
    {visible.some(lead => lead.exportable === false) && <p className="muted">Excel export omits leads with OpenStreetMap evidence.</p>}
    {campaign.value && <div className="campaign-badges"><StateBadge state={campaign.value.state} /><ModeBadge mode={campaign.value.mode} /></div>}
    {(campaign.value?.mode !== 'live' || platformOnly) &&
      <CampaignPlatformResults id={id} views={campaign.value?.platform_views} />}
    {!platformOnly && <Panel title="Lead rankings" description={[`${leads.length} companies`, ...leadLevels].join(' · ')}
      actions={matches.length > 0 && <button className="button secondary compact" onClick={() => setShowDuplicates(value => !value)}>
        <GitMerge size={16} /> {matches.length} duplicate {matches.length === 1 ? 'match' : 'matches'}</button>}>
      {showDuplicates && <div className="duplicates"><strong>Possible duplicate companies</strong>
        {matches.length ? matches.map(item => <div key={item.id} className="duplicate-row">
          <div><strong>{leads.find(lead => lead.id === item.left_id)?.name} · {leads.find(lead => lead.id === item.right_id)?.name}</strong><p>{item.reason}</p></div>
          <div className="heading-actions">
            <button className="button secondary compact" disabled={Boolean(busy || isRunning)} onClick={() => void resolve(item.id, 'dismiss')}>Keep separate</button>
            <button className="button primary compact" disabled={Boolean(busy || isRunning)} onClick={() => void resolve(item.id, 'merge')}>Merge companies</button>
          </div></div>) : <p>No pending matches.</p>}
      </div>}
      {!!leads.length && <div className="table-filters"><label className="search-box"><Search size={17} /><span className="sr-only">Search ranked leads</span>
        <input value={query} maxLength={160} placeholder="Search leads…" onChange={event => setQuery(event.target.value)} /></label>
        <label className="inline-filter"><span className="sr-only">Qualification status</span><select value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="all">All qualifications</option>{[...new Set(leads.map(lead => lead.status))].map(value => <option key={value}>{value}</option>)}
        </select></label></div>}
      {data.loading && !data.value ? <Loading /> : !visible.length ?
        <Empty title={leads.length ? 'No matching leads' : 'No leads to review'} description={leads.length ? 'Adjust your search or filter.' : 'Results appear as the agent discovers and assesses businesses.'} /> :
        <div className="table-wrap"><table className="lead-table"><thead><tr><th>Company</th><th>Qualification</th><th>Fit</th><th>Evidence coverage</th><th>Sources</th><th><span className="sr-only">View lead</span></th></tr></thead>
          <tbody>{visible.map(lead => <tr key={lead.id}>
            <td><button className="table-name" onClick={() => setSelection(lead.id)}><span className="table-icon"><Building2 size={17} /></span>
              <span><strong>{lead.name}</strong><small>{[lead.loc[0], lead.categories[0]].filter(Boolean).join(' · ')}</small></span></button></td>
            <td><StateBadge state={lead.status} />{lead.feedback?.disposition && lead.feedback.disposition !== 'undecided' &&
              <span className="table-feedback">Operator {lead.feedback.disposition}</span>}</td>
            <td><span className="score">{lead.score}</span></td><td>{lead.coverage}%</td>
            <td><div className="source-badges">{lead.sources.map(source => <SourceBadge key={source} source={source}
              name={lead.source_names?.[source]} fixture={Boolean(campaign.value && campaign.value.mode !== 'live')} />)}</div></td>
            <td><button className="icon-button" aria-label={`View ${lead.name}`} onClick={() => setSelection(lead.id)}><ArrowRight size={17} /></button></td>
          </tr>)}</tbody></table></div>}
    </Panel>}
    {selection && <LeadSheet key={selection} id={selection} close={() => setSelection('')} refresh={() => setRevision(value => value + 1)} />}
  </>
}
