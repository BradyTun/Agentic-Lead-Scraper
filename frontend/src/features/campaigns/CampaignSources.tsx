import { ArrowRight } from 'lucide-react'
import type { CampaignInput, PlatformSource, Sources } from '../../shared/api/types'
import { sourceLabel } from '../../shared/format'
import { ProviderMark, SourceBadge } from '../../shared/ui/badges'
import { Panel } from '../../shared/ui/layout'
import { ModelSelect } from '../models/ModelSelect'

const platforms: PlatformSource[] = ['google_maps', 'linkedin']

export function CampaignSources({ form, setForm, sources }: {
  form: CampaignInput
  setForm: (form: CampaignInput) => void
  sources: Sources | null
}) {
  const availableSources = sources?.sources.filter(source => source.mode === 'live') || []
  const selectedPlatforms = form.platform_sources || []
  const mapResearch = Boolean(sources?.map_research_available && selectedPlatforms.includes('google_maps'))
  return <Panel title="Campaign data sources" actions={<a href="#sources" className="text-link">Manage sources <ArrowRight size={15} /></a>}><div className="form-body">
    <div className="source-grid source-platforms">
      {platforms.map(provider => <label className="check-label platform-choice" key={provider}>
        <ProviderMark source={provider} /><strong>{sourceLabel(provider)}</strong>
        <input type="checkbox" checked={selectedPlatforms.includes(provider)} onChange={event => setForm({ ...form,
          platform_sources: event.target.checked ? [...selectedPlatforms, provider] : selectedPlatforms.filter(item => item !== provider) })} />
      </label>)}
    </div>
    <p className="source-detail">{mapResearch
      ? 'Google Maps can collect and score candidates through the configured map data.'
      : 'Select a research source below to collect and score candidates.'}</p>
    <div className="checkboxes">{availableSources.map(source => <label className="check-label source-check" key={source.provider}>
      <input type="checkbox" checked={form.sources.includes(source.provider)} onChange={event => setForm({ ...form,
        sources: event.target.checked ? [...form.sources, source.provider] : form.sources.filter(item => item !== source.provider) })} />
      <SourceBadge source={source.provider} name={source.name} /></label>)}</div>
    <ModelSelect value={form.model ?? ''} onChange={model => setForm({ ...form, model: model || null })}
      available={Boolean(sources?.openrouter_available)} defaultModel={sources?.model} local
      platformOnly={!form.sources.length && !mapResearch} />
  </div></Panel>
}
