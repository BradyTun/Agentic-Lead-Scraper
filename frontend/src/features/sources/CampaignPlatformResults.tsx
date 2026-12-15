import type { PlatformView, Preview } from '../../shared/api/types'
import { ArrowRight, Search } from 'lucide-react'
import { ErrorBanner, Field, Panel } from '../../shared/ui/layout'
import { ExternalLink } from '../../shared/ui/ExternalLink'
import { ProviderMark } from '../../shared/ui/badges'
import { currency, sourceLabel } from '../../shared/format'
import { request } from '../../shared/api/request'
import { useState } from 'react'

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
