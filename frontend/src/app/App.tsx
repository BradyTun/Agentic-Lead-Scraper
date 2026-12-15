import type { OverviewMode } from '../features/overview/Overview'
import type { Sources } from '../shared/api/types'
import { ArrowUpRight, Building2, Cpu, Database, LayoutDashboard, Radar, Waypoints } from 'lucide-react'
import { Brand } from '../shared/ui/layout'
import { CampaignForm } from '../features/campaigns/CampaignForm'
import { CampaignList } from '../features/campaigns/CampaignList'
import { ModelsView } from '../features/models/ModelsView'
import { Overview } from '../features/overview/Overview'
import { ProfileView } from '../features/profiles/ProfileView'
import { ReviewView } from '../features/review/ReviewView'
import { RunView } from '../features/campaigns/run/RunView'
import { SourcesView } from '../features/sources/SourcesView'
import { useData } from '../shared/hooks/useData'
import { useEffect, useState } from 'react'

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
