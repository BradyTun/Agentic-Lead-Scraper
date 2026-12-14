import { useEffect, useState } from 'react'
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Building2, Check, Cpu, Database, Globe, LayoutDashboard, ListFilter,
  Plus, Radar, Search, Target, Users, Utensils, Waypoints,
} from 'lucide-react'
import { currency, date, MODE_LABEL, request } from './api'
import type { Campaign, ICP, ModelCatalog, Profile, Sources } from './api'
import { Badge, Brand, Empty, ErrorBanner, Heading, Loading, Panel, StateBadge, useData } from './ui'
import { ProfileView } from './ProfileViews'
import { CampaignForm, RunView } from './CampaignViews'
import { ReviewView, SourcesView } from './ReviewViews'
import { ProOverview } from './ProOverview'

type OverviewMode = 'simple' | 'pro'

function readRoute() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?')
  const [view, id] = path.split('/')
  const params = new URLSearchParams(query)
  const mode = params.get('mode')
  const overviewMode: OverviewMode | null = mode === 'simple' || mode === 'pro' ? mode : null
  return { view: view || 'overview', id: id || '', audienceId: params.get('audience') || '', overviewMode }
}

const navigation = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'campaigns', label: 'Campaigns', icon: Radar },
  { id: 'profiles', label: 'Business profiles', icon: Building2 },
  { id: 'models', label: 'AI Models', icon: Cpu },
  { id: 'sources', label: 'Data sources', icon: Database },
]
const viewLabels: Record<string, string> = { overview: 'Overview', campaigns: 'Campaigns', profiles: 'Business profiles',
  profile: 'Business profiles', sources: 'Data sources', models: 'AI Models', campaign: 'Campaign run', results: 'Ranked results', draft: 'New campaign' }

export function App() {
  const [route, setRoute] = useState(readRoute)
  const [revision, setRevision] = useState(0)
  const sources = useData<Sources>('/sources', revision)
  const refresh = () => setRevision(value => value + 1)
  useEffect(() => {
    const listener = () => { setRoute(readRoute()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', listener)
    return () => window.removeEventListener('hashchange', listener)
  }, [])
  const active = ['campaign', 'results', 'draft'].includes(route.view) ? 'campaigns' : route.view === 'profile' ? 'profiles' : route.view
  return <div className="shell">
    <a className="skip" href="#view-root" onClick={event => { event.preventDefault(); document.getElementById('view-root')?.focus() }}>Skip to content</a>
    <aside className="sidebar">
      <Brand />
      <a className="workspace-name" href="#sources"><span className="workspace-icon"><Database size={16} /></span>
        <div><strong>Source coverage</strong><small>{sources.value ? `${sources.value.sources.length} configured sources` :
          sources.error ? 'Status unavailable' : 'Checking status…'}</small></div><ArrowUpRight className="workspace-arrow" size={14} />
      </a>
      <nav aria-label="Workspace navigation"><span className="nav-label">Workspace</span>
        {navigation.map(({ id, label, icon: Icon }) => <a key={id} href={`#${id}`} className={active === id ? 'nav-active' : ''} aria-label={label}
          aria-current={active === id ? 'page' : undefined}><Icon size={18} /><span>{label}</span></a>)}
      </nav>
      <div className="sidebar-bottom">
        <a href="#sources" className="agent-status"><span className="agent-symbol"><Waypoints size={17} /></span>
          <div><strong>Research engine</strong><small><span className={sources.value?.openrouter_available ? 'tiny-dot green-dot' : 'tiny-dot'} />
            {sources.loading ? 'Checking integrations…' : sources.error ? 'Integration status unavailable' :
              sources.value?.openrouter_available ? 'OpenRouter configured' : 'Public directory available'}</small></div></a>
      </div>
    </aside>
    <div className="workspace">
      <div className="topbar"><div className="crumb"><span>Workspace</span><span className="crumb-divider">/</span><strong>{viewLabels[route.view] || 'Overview'}</strong></div>
        <span className="local-status"><span className="tiny-dot green-dot" />Local workspace</span>
      </div>
      <main id="view-root" className="content" tabIndex={-1}>
        {route.view === 'overview' && <Overview key={route.overviewMode || 'overview'} requestedMode={route.overviewMode} />}
        {route.view === 'campaigns' && <CampaignList />}
        {(route.view === 'profiles' || route.view === 'profile') && <ProfileView key={route.id || 'profiles'} profileId={route.view === 'profile' ? route.id : ''}
          modelAvailable={Boolean(sources.value?.openrouter_available)} />}
        {route.view === 'draft' && <CampaignForm key={route.id || route.audienceId} id={route.id} audienceId={route.audienceId} sources={sources.value} />}
        {route.view === 'campaign' && <RunView key={route.id} id={route.id} />}
        {route.view === 'results' && <ReviewView key={route.id} id={route.id} />}
        {route.view === 'models' && <ModelsView onSaved={refresh} />}
        {route.view === 'sources' && <SourcesView data={sources.value} loading={sources.loading} error={sources.error} refresh={refresh} />}
        {!viewLabels[route.view] && <Overview requestedMode={null} />}
      </main>
    </div>
  </div>
}

function ModelsView({ onSaved }: { onSaved: () => void }) {
  const data = useData<ModelCatalog>('/models')
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const catalog = data.value
  const current = catalog?.default_model
  const models = catalog?.models.filter(item => item.model.toLowerCase().includes(query.trim().toLowerCase())) || []

  async function setDefault(model: string) {
    if (!catalog) return
    setSaving(model); setError(''); setNotice('')
    try {
      const result = await request<{ default_model: string }>('/models/default', 'PUT', { model })
      data.setValue({ ...catalog, default_model: result.default_model })
      setNotice(`${result.default_model} is now the workspace default.`)
      onSaved()
    } catch (problem) { setError((problem as Error).message) }
    finally { setSaving('') }
  }

  return <>
    <Heading title="AI Models" description="Compare model prices and choose the workspace default for campaigns and AI-generated profiles." />
    <Panel title="Model catalog" description={current ? `Workspace default · ${current}` : undefined}
      actions={<label className="search-box"><Search size={17} /><span className="sr-only">Search AI models</span>
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search models" /></label>}>
      <ErrorBanner message={error || data.error} />
      {notice && <p className="notice" role="status"><Check size={16} />{notice}</p>}
      {data.loading && !catalog ? <Loading /> : !models.length
        ? <Empty title="No models found" description={query ? 'Try a different model name.' : 'The model catalog is unavailable.'} />
        : <div className="table-wrap"><table className="lead-table">
          <thead><tr><th>Model</th><th className="number-cell">Input / 1M tokens</th>
            <th className="number-cell">Output / 1M tokens</th><th><span className="sr-only">Default choice</span></th></tr></thead>
          <tbody>{models.map(model => <tr key={model.model}><th scope="row">{model.model}</th>
            <td className="number-cell">{currency(Number(model.input), 8)}</td>
            <td className="number-cell">{currency(Number(model.output), 8)}</td>
            <td>{current === model.model ? <Badge tone="green">Default</Badge>
              : <button className="button secondary compact" disabled={Boolean(saving)} onClick={() => void setDefault(model.model)}>
                {saving === model.model ? 'Saving…' : 'Set as default'}</button>}</td>
          </tr>)}</tbody>
        </table></div>}
    </Panel>
  </>
}

function CampaignTable({ items, filtered = false }: { items: Campaign[]; filtered?: boolean }) {
  if (!items.length) return filtered
    ? <Empty title="No matching campaigns" description="Choose a different status or show all campaigns." />
    : <Empty title="No campaigns yet" description="Create a business profile and approve its customer criteria to start.">
      <a className="button secondary compact" href="#profiles">Business profiles <ArrowRight size={15} /></a></Empty>
  return <div className="table-wrap"><table className="campaign-table"><thead><tr>
    <th>Campaign</th><th>Status</th><th className="number-cell">Leads</th><th className="number-cell">Qualified</th><th className="date-cell">Created</th><th><span className="sr-only">Open</span></th>
  </tr></thead><tbody>
    {items.map(campaign => <tr key={campaign.id}><td><a className="table-name" href={`#campaign/${campaign.id}`}><span className="table-icon"><Target size={17} /></span>
      <span><strong>{campaign.name}</strong><small>{campaign.location} · {MODE_LABEL[campaign.mode]}</small></span></a></td>
      <td><StateBadge state={campaign.state} /></td>
      {(campaign.research_sources || campaign.sources).length ? <>
        <td className="number-cell">{campaign.candidates}</td>
        <td className="number-cell">{campaign.qualified}<span className="muted"> / {campaign.target_count}</span></td>
      </> : <td colSpan={2} className="number-cell muted">Search preview</td>}
      <td className="date-cell">{date(campaign.created_at)}</td><td><a href={`#campaign/${campaign.id}`} className="table-link"
        aria-label={`Open ${campaign.name}`}><ArrowUpRight size={16} /></a></td></tr>)}
  </tbody></table></div>
}

function Overview({ requestedMode }: { requestedMode: OverviewMode | null }) {
  const campaigns = useCampaigns()
  const [mode, setMode] = useState(() => requestedMode ?? (localStorage.getItem('bradys-scraper-overview') === 'simple' ? 'simple' : 'pro'))

  useEffect(() => { localStorage.setItem('bradys-scraper-overview', mode) }, [mode])

  function choose(next: OverviewMode) {
    if (requestedMode) location.hash = `overview?mode=${next}`
    else setMode(next)
  }

  return <>
    <Heading title="Overview" description={mode === 'pro'
      ? 'Monitor campaign activity, qualification, and research spend.'
      : 'Manage campaigns, review qualified leads, and track research spend.'}>
      <div className="overview-switch" role="group" aria-label="Overview mode">
        <button type="button" aria-pressed={mode === 'simple'} onClick={() => choose('simple')}>Simple mode</button>
        <button type="button" aria-pressed={mode === 'pro'} onClick={() => choose('pro')}>Pro mode</button>
      </div>
      <a className="button primary" href="#draft"><Plus size={17} /> New campaign</a>
    </Heading>
    {mode === 'simple' ? <SimpleOverview campaigns={campaigns} /> : <>
      <ErrorBanner message={campaigns.error} />
      {campaigns.value ? <ProOverview campaigns={campaigns.value} /> : campaigns.loading && <Loading />}
    </>}
  </>
}

function SimpleOverview({ campaigns }: { campaigns: ReturnType<typeof useCampaigns> }) {
  const live = (campaigns.value || []).filter(campaign => campaign.mode === 'live')
  const items = (campaigns.value || []).filter(campaign => campaign.mode === 'live' || campaign.demo)
  const qualified = live.reduce((sum, item) => sum + item.qualified, 0)
  const engaged = live.filter(item => ['Running', 'Planning'].includes(item.state)).length
  const spent = live.reduce((sum, item) => sum + (item.usage?.charged_usd || 0), 0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function demo(scenario: string) {
    setBusy(scenario); setError('')
    try {
      const created = await request<{ profile: Profile; icp: ICP }>(`/examples/${scenario}`, 'POST')
      location.hash = `profile/${created.profile.id}`
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  return <>
    <section className="profile-card" aria-labelledby="profile-card-title">
      <span className="profile-card-icon"><Building2 size={21} /></span>
      <div><h2 id="profile-card-title">Business profile</h2>
        <p>Set the industries, locations, and criteria your campaigns use to qualify leads.</p></div>
      <a className="button secondary" href="#profiles">Open business profiles <ArrowRight size={16} /></a>
    </section>
    <div className="metrics" aria-label="Campaign totals">
      {[{ label: 'Campaigns', value: items.length, icon: Radar, tone: 'purple', detail: 'All campaigns' },
        { label: 'Active runs', value: engaged, icon: Activity, tone: 'blue', detail: 'Planning or running' },
        { label: 'Qualified leads', value: qualified, icon: Target, tone: 'green', detail: 'Live campaigns' },
        { label: 'Research spend', value: currency(spent, 4), icon: ArrowDownRight, tone: 'amber', detail: 'Provider-reported charges' }]
        .map(({ label, value, icon: Icon, tone, detail }) => <div className="metric" key={label}>
          <div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}><Icon size={17} /></span></div>
          <strong>{campaigns.value ? value : '—'}</strong><small>{detail}</small>
        </div>)}
    </div>
    <div className="overview-grid">
      <Panel title="Recent campaigns"
        actions={<a href="#campaigns" className="text-link">View all <ArrowRight size={15} /></a>}>
        <ErrorBanner message={campaigns.error} />
        {campaigns.loading && !campaigns.value ? <Loading /> : <CampaignTable items={items.slice(0, 5)} />}
      </Panel>
      <Panel title="Try a demo" description="Load a sample profile.">
        <ErrorBanner message={error} />
        <div className="demo-options">
          {[{ id: 'pos', name: 'Restaurant POS', detail: 'Local food businesses', icon: Utensils, tone: 'purple' },
            { id: 'hr', name: 'Enterprise HR', detail: 'Midsize and large employers', icon: Users, tone: 'blue' },
            { id: 'museum', name: 'Yangon museums', detail: 'Public directory data', icon: Globe, tone: 'green' }]
            .map(({ id, name, detail, icon: Icon, tone }) => <button className="demo-option" key={id}
              onClick={() => void demo(id)} disabled={Boolean(busy)}>
              <span className={`demo-icon ${tone}`}><Icon size={18} /></span>
              <span><strong>{name}</strong><small>{busy === id ? 'Loading…' : detail}</small></span><ArrowUpRight size={15} />
            </button>)}
        </div>
      </Panel>
    </div>
  </>
}

function useCampaigns() {
  const [revision, setRevision] = useState(0)
  const data = useData<Campaign[]>('/campaigns', revision)
  const active = Boolean(data.value?.some(item => item.state === 'Planning' || item.state === 'Running'))

  useEffect(() => {
    if (data.loading) return
    const refresh = () => {
      if (!document.hidden) setRevision(value => value + 1)
    }
    const timer = window.setTimeout(refresh, active ? 2000 : 5000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active, data.loading, revision])

  return data
}

function CampaignList() {
  const data = useCampaigns()
  const [filter, setFilter] = useState('all')
  const items = data.value || []
  const filtered = items.filter(item => filter === 'all' || item.state === filter)
  const states = [...new Set(items.map(item => item.state))]

  return <>
    <Heading title="Campaigns" description="Create, monitor, and review prospect research campaigns.">
      <a className="button primary" href="#draft"><Plus size={17} /> New campaign</a>
    </Heading>
    <Panel title="Campaign history" actions={<label className="inline-filter"><ListFilter size={16} /><span className="sr-only">Filter by status</span>
      <select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All statuses</option>
        {filter !== 'all' && !states.some(state => state === filter) && <option>{filter}</option>}
        {states.map(state => <option key={state}>{state}</option>)}</select></label>}>
      <ErrorBanner message={data.error} />
      {data.loading && !data.value ? <Loading /> : <CampaignTable items={filtered} filtered={filter !== 'all'} />}
    </Panel>
    {items.length > 0 && <div className="overview-footer">{filtered.length} campaigns</div>}
  </>
}
