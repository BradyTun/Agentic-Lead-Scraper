import {
  ArrowLeft, ArrowRight, Building2, Check, Download, FileSearch, GitMerge, Globe2, MapPin, RefreshCw, Search, X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { currency, date, request, sourceLabel } from './api'
import type { Campaign, Disposition, LeadDetail, PlatformView, Preview, Results, Source, Sources } from './api'
import { Badge, Empty, ErrorBanner, ExternalLink, Field, Heading, Loading, ModeBadge, Panel, ProviderMark, SourceBadge, StateBadge, useData } from './ui'

const providerReferences: Record<string, { source: string; label: string }> = {
  maps_listing: { source: 'google_maps', label: 'Google Maps listing' },
  maps_search: { source: 'google_maps', label: 'Search on Google Maps' },
  linkedin_page: { source: 'linkedin', label: 'LinkedIn organization' },
}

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

function LeadSheet({ id, close, refresh }: { id: string; close: () => void; refresh: () => void }) {
  const [revision, setRevision] = useState(0)
  const data = useData<LeadDetail>(`/leads/${id}`, revision)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const lead = data.value
  const weightedCriteria = lead?.result.criteria.filter(criterion => criterion.weight > 0) ?? []
  const assessedCriteria = weightedCriteria.filter(criterion => criterion.score !== null)
  const evidence = lead?.evidence.filter(fact => !providerReferences[fact.field]) ?? []
  const links = lead?.evidence.filter(fact => providerReferences[fact.field]) ?? []
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  useEffect(() => { if (lead?.feedback?.note) setNote(lead.feedback.note) }, [lead?.feedback?.note])
  async function feedback(disposition: Disposition) {
    setBusy(disposition); setError('')
    try {
      await request(`/leads/${id}/feedback`, 'POST', { disposition, note })
      setRevision(value => value + 1); refresh()
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  return <dialog className="sheet" ref={dialog} aria-labelledby="lead-heading"
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => {
        if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) close()
      }}>
      <div className="sheet-head"><div><span className="subtle-label">Lead details</span><h2 id="lead-heading">{lead?.name || 'Lead evidence'}</h2></div>
        <button className="icon-button" aria-label="Close lead details" onClick={close} autoFocus><X size={21} /></button></div>
      <ErrorBanner message={error || data.error} />
      {!lead ? <Loading /> : <div className="sheet-body">
        <div className="campaign-badges"><StateBadge state={lead.status} /><Badge tone="purple">{lead.score}/100 fit</Badge>
          <Badge>{lead.coverage}% coverage</Badge><Badge>{lead.confidence} confidence</Badge></div>
        <p className="lead-explanation">{lead.result.explanation}</p>
        <div className="lead-meta"><span><MapPin size={15} />{lead.loc.join(', ') || 'Location unknown'}</span>
          <span><Building2 size={15} />{lead.branches} {lead.branches === 1 ? 'establishment' : 'establishments'}</span>
          <span><FileSearch size={15} />Research depth {lead.research_depth}</span></div>
        {(links.length > 0 || lead.records.some(record => record.source_url)) && <section className="lead-section">
          <h3>Public references</h3>
          <div className="reference-list">{links.map(fact => <div className="reference-item" key={fact.id}>
            <ExternalLink href={fact.value} source={providerReferences[fact.field].source}>
              {providerReferences[fact.field].label}
            </ExternalLink>
            <small>{(fact.provider !== 'google_maps' || fact.mode !== 'live') && `${fact.attribution} · `}
              <ExternalLink href={fact.source_url}>Source record</ExternalLink></small>
          </div>)}
            {lead.records.filter(record => record.source_url && !links.some(fact => fact.source_url === record.source_url))
              .map(record => <div className="reference-item" key={record.id}>
                {record.provider === 'google_maps' && record.mode === 'live'
                  ? <ExternalLink href={record.source_url}>Map source record</ExternalLink>
                  : <ExternalLink href={record.source_url} source={record.provider}>{lead.source_names?.[record.provider] || record.attribution}</ExternalLink>}
              </div>)}
          </div>
          {!links.some(fact => fact.field === 'maps_listing' || fact.field === 'maps_search') &&
            <ExternalLink source="google_maps" href={`https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: [lead.name, ...lead.loc].join(', ') })}`}>
              Search this business on Google Maps</ExternalLink>}
        </section>}
        <section className="lead-section"><h3>Qualification criteria</h3>
          <p>{assessedCriteria.length} of {weightedCriteria.length} weighted criteria assessed.
            {' '}Evidence coverage is the share of rubric weight that could be assessed.</p>
          <div className="qual-list">{lead.result.criteria.map(criterion => <div key={criterion.key}>
            <span><strong>{criterion.label}</strong><small>{criterion.description}</small>
              {criterion.evidence_ids.length > 0 && <span className="citations">{criterion.evidence_ids.map(ref => {
                const index = evidence.findIndex(item => item.id === ref)
                return index < 0 ? null : <button key={ref} className="citation" type="button"
                  aria-label={`View evidence ${index + 1} for ${criterion.label}`}
                  onClick={() => document.getElementById(`fact-${ref}`)?.focus()}>#{index + 1}</button>
              })}</span>}
            </span><Badge tone={criterion.status === 'supported' ? 'green' : 'neutral'}>
              {criterion.score == null ? criterion.status : `${criterion.score}/100`}</Badge></div>)}</div>
        </section>
        <section className="lead-section"><h3>Observed evidence</h3>
          <div className="fact-list">{evidence.map((fact, index) => <article key={fact.id} id={`fact-${fact.id}`} tabIndex={-1}>
            <div className="fact-top"><span className="subtle-label">#{index + 1} {fact.field.replaceAll('_', ' ')}</span><SourceBadge source={fact.provider} name={lead.source_names?.[fact.provider]} fixture={fact.mode === 'fixture'} /></div>
            <strong>{fact.value}</strong>
            <small>{fact.attribution} · Retrieved {date(fact.retrieved_at)}</small>
            <ExternalLink href={fact.source_url}>Source record</ExternalLink></article>)}</div>
        </section>
        {lead.result.inference && <section className="lead-section"><h3>Inference</h3><p>{lead.result.inference.text}</p></section>}
        {(lead.result.missing.length > 0 || lead.result.contradictions.length > 0) && <section className="lead-section">
          {lead.result.missing.length > 0 && <><h3>Missing information</h3><p>{lead.result.missing.join(', ')}</p></>}
          {lead.result.contradictions.length > 0 && <><h3>Contradictory evidence</h3><p>{lead.result.contradictions.join(', ')}</p></>}
        </section>}
        <section className="lead-section"><h3>Operator feedback</h3>
          {lead.feedback && <div className="feedback-indicator"><StateBadge state={lead.feedback.disposition} /></div>}
          <Field label="Review note"><textarea rows={3} value={note} maxLength={1800} placeholder="What did you verify, and what still needs checking?"
            onChange={event => setNote(event.target.value)} /></Field>
          <div className="form-actions">
            <button className="button secondary compact" disabled={Boolean(busy)} onClick={() => void feedback(lead.feedback?.disposition || 'undecided')}>Save note</button>
            <button className="button danger compact" disabled={Boolean(busy)} onClick={() => void feedback('rejected')}><X size={15} /> Reject lead</button>
            <button className="button primary compact" disabled={Boolean(busy)} onClick={() => void feedback('accepted')}><Check size={15} /> Accept lead</button></div>
        </section>
      </div>}
  </dialog>
}

export function SourcesView({ data, loading, error, refresh }: { data: Sources | null; loading: boolean; error: string; refresh: () => void }) {
  return <>
    <Heading title="Data sources" description="Manage sources for your campaigns.">
      <button className="button secondary" onClick={refresh}><RefreshCw size={16} /> Refresh status</button>
    </Heading>
    <ErrorBanner message={error} />
    <div className="source-options">
      <div className="source-grid">
        {([
          { provider: 'linkedin', coverage: 'Open LinkedIn company searches for your campaign or preview public company pages in the app.' },
          { provider: 'google_maps', coverage: 'Open Google Maps searches for your campaign. In-app previews use the configured place search.' },
        ] as const).map(({ provider, coverage }) => <Panel key={provider} className="source-panel">
          <header className="source-card-head"><ProviderMark source={provider} /><h2>{sourceLabel(provider)}</h2>
            <Badge tone="green" dot>Live data</Badge></header>
          <div className="form-body"><p className="source-detail source-coverage">{coverage}</p>
            <a href="#draft" className="text-link">Use in a campaign <ArrowRight size={15} /></a>
          </div>
        </Panel>)}
        {data?.sources.map(source => <Panel key={source.provider} className="source-panel">
      <header className="source-card-head"><ProviderMark source={source.provider} /><h2>{source.name}</h2>
        <Badge tone={source.mode === 'live' ? 'green' : 'neutral'} dot>{source.mode === 'live' ? 'Live data' : 'Demo'}</Badge></header>
      <div className="form-body"><p className="source-detail source-coverage">{source.coverage}</p>
        <div className="tags">{source.categories.map(category => <Badge key={category}>{category}</Badge>)}</div>
        <p className="source-detail">{source.detail_fields.length ? 'Search, pagination and record details' : 'Search and public links'}</p>
        {source.provider === 'open_directory' && <ExternalLink href="https://www.wikidata.org/wiki/Wikidata:Data_access">Wikidata source documentation</ExternalLink>}
        {source.provider === 'openstreetmap' && <ExternalLink href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors · ODbL</ExternalLink>}
        {source.provider === 'gleif' && <ExternalLink href="https://www.gleif.org/en/lei-data/gleif-api">GLEIF source documentation</ExternalLink>}
      </div>
      </Panel>)}</div>
      {loading && !data && <Loading />}
      <CustomSourceForm refresh={refresh} />
    </div>
  </>
}

function CustomSourceForm({ refresh }: { refresh: () => void }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [listingClass, setListingClass] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const source = await request<Source>('/custom-sources', 'POST', { name, url, listing_class: listingClass.trim() || null })
      setNotice(`${source.name} is ready to select in a campaign.`)
      setName(''); setUrl(''); setListingClass(''); refresh()
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <Panel title="Add a public website">
    <form className="form-body" onSubmit={event => void add(event)}>
      <div className="form-grid">
        <Field label="Source name"><input value={name} onChange={event => setName(event.target.value)} required maxLength={160}
          placeholder="Yangon chamber member directory" /></Field>
        <Field label="Directory page URL" hint="Use the final public URL for a page with business listings.">
          <input type="url" value={url} onChange={event => setUrl(event.target.value)} required maxLength={2000} placeholder="https://example.org/members" />
        </Field>
        <Field label="Listing link class (optional)" hint="The app reads JSON-LD by default. For static HTML, enter the CSS class used on business-name links, without the dot.">
          <input value={listingClass} onChange={event => setListingClass(event.target.value)} maxLength={80} placeholder="member-name" />
        </Field>
      </div>
      <ErrorBanner message={error} />
      {notice && <p className="notice" role="status"><Check size={16} />{notice}</p>}
      <div className="form-actions"><button className="button primary" disabled={busy}><Globe2 size={16} />
        {busy ? 'Checking website…' : 'Add website'}</button></div>
    </form>
  </Panel>
}

export function CampaignPlatformResults({ id, views }: { id: string; views?: PlatformView[] }) {
  if (!views?.length) return null
  return <div className="source-grid source-platforms campaign-platform-results">
    {views.map(view => <CampaignPlatformPanel key={view.provider} id={id} view={view} />)}
  </div>
}

function CampaignPlatformPanel({ id, view }: { id: string; view: PlatformView }) {
  const [selection, setSelection] = useState(0)
  const [results, setResults] = useState<Preview | { companies: { name: string; url: string }[]; nextPageToken: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const source = sourceLabel(view.provider)
  const search = view.searches[selection]
  const maps = view.provider === 'google_maps'

  async function load(cursor?: string | null) {
    setBusy(true); setError('')
    try {
      setResults(await request<NonNullable<typeof results>>(`/campaigns/${id}/platforms/${view.provider}/results`, 'POST',
        { search_index: selection, cursor: cursor || null }))
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }

  return <Panel className="source-panel source-platform">
    <header className="source-card-head"><ProviderMark source={view.provider} /><h2>{source}</h2></header>
    <div className="form-body">
      <Field label={`${source} campaign search`}>
        <select value={selection} onChange={event => {
          setSelection(Number(event.target.value)); setResults(null); setError('')
        }} disabled={busy}>
          {view.searches.map((option, index) => <option key={option.query} value={index}>{option.query}</option>)}
        </select>
      </Field>
      <div className="platform-actions">
        <ExternalLink href={search?.url}>Open {source}</ExternalLink>
        {view.in_app && <button className="button secondary compact" disabled={busy} onClick={() => void load()}>
          <Search size={15} /> {busy ? 'Loading…' : 'Load results'}
        </button>}
      </div>
      {!view.in_app && <p className="source-detail">
        In-app previews require {maps ? 'a Google Places or Geoapify connection' : 'a server search connection'}.
      </p>}
      {view.in_app && maps && <p className="source-detail">When Google Places responds, the estimated charge is {currency(0.032, 3)} per page.</p>}
      <ErrorBanner message={error} />
      {results && <div className="platform-results">
        {'places' in results ? <div className="places-output">
          <div className="places-heading">
            <strong role="status">{results.places.length} {results.places.length === 1 ? 'listing' : 'listings'} on this page</strong>
            {results.estimated_usd !== null && <span>{currency(results.estimated_usd, 3)} estimated</span>}
          </div>
          {results.places.map(place => <div className="place-row" key={place.id}>
            <div><strong>{place.displayName?.text || 'Business'}</strong><small>{place.formattedAddress}</small>
              {place.attributions?.map((item, index) => <ExternalLink key={index} href={item.providerUri}>{item.provider}</ExternalLink>)}</div>
            <ExternalLink href={place.googleMapsUri}>Open listing</ExternalLink>
          </div>)}
          {!results.places.length && <p>No places returned.</p>}
          {results.data_attributions && <div className="platform-actions source-detail">
            {results.data_attributions.map(item => <ExternalLink key={item.providerUri} href={item.providerUri}>{item.provider}</ExternalLink>)}
          </div>}
        </div> : <div className="places-output">
          <div className="places-heading">
            <strong role="status">{results.companies.length} {results.companies.length === 1 ? 'company page' : 'company pages'} on this page</strong>
          </div>
          {results.companies.map(company => <div className="place-row" key={company.url}>
            <ExternalLink href={company.url}>{company.name}</ExternalLink>
          </div>)}
          {!results.companies.length && <p>No LinkedIn company pages on this page.</p>}
        </div>}
        {results.nextPageToken && <button className="button secondary compact" disabled={busy}
          onClick={() => void load(results.nextPageToken)}>Next page <ArrowRight size={15} /></button>}
      </div>}
    </div>
  </Panel>
}
