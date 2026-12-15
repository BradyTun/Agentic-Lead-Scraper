import type { LeadDetail } from '../../shared/api/types'
import { Badge, SourceBadge } from '../../shared/ui/badges'
import { ExternalLink } from '../../shared/ui/ExternalLink'
import { date } from '../../shared/format'

const providerReferences: Record<string, { source: string; label: string }> = {
  maps_listing: { source: 'google_maps', label: 'Google Maps listing' },
  maps_search: { source: 'google_maps', label: 'Search on Google Maps' },
  linkedin_page: { source: 'linkedin', label: 'LinkedIn organization' },
}

export function LeadEvidence({ lead }: { lead: LeadDetail }) {
  const weightedCriteria = lead.result.criteria.filter(criterion => criterion.weight > 0)
  const assessedCriteria = weightedCriteria.filter(criterion => criterion.score !== null)
  const evidence = lead.evidence.filter(fact => !providerReferences[fact.field])
  const links = lead.evidence.filter(fact => providerReferences[fact.field])
  return <>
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
  </>
}
