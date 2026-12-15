import type { Sources } from '../../shared/api/types'
import { ArrowRight, RefreshCw } from 'lucide-react'
import { Badge, ProviderMark } from '../../shared/ui/badges'
import { CustomSourceForm } from './CustomSourceForm'
import { ErrorBanner, Heading, Loading, Panel } from '../../shared/ui/layout'
import { ExternalLink } from '../../shared/ui/ExternalLink'
import { sourceLabel } from '../../shared/format'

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
