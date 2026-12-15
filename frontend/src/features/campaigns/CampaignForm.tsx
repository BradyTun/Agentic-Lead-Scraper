import type { Campaign, CampaignInput, ICP, Sources } from '../../shared/api/types'
import type { DurationUnit } from './ResearchLimits'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Play } from 'lucide-react'
import { Empty, ErrorBanner, Field, Heading, Loading, Panel } from '../../shared/ui/layout'
import { CampaignSources } from './CampaignSources'
import { ResearchLimits, durationUnits } from './ResearchLimits'
import { request } from '../../shared/api/request'
import { useData } from '../../shared/hooks/useData'
import { useEffect, useState } from 'react'

const baseCampaign: CampaignInput = {
  name: '', icp_id: '', location: '', target_count: 10, minimum_score: 70, budget_usd: 1, duration_seconds: 300,
  max_iterations: 30, mode: 'live', sources: ['open_directory', 'openstreetmap', 'gleif'], instructions: '', weights: {},
  platform_sources: ['google_maps', 'linkedin'],
}

function draftValues(campaign: Campaign): CampaignInput {
  return {
    name: campaign.name, icp_id: campaign.icp_id, location: campaign.location, target_count: campaign.target_count,
    minimum_score: campaign.minimum_score, budget_usd: campaign.budget_usd, duration_seconds: campaign.duration_seconds,
    max_iterations: campaign.max_iterations, mode: 'live', sources: campaign.mode === 'live' ? campaign.sources : baseCampaign.sources,
    instructions: campaign.instructions, weights: campaign.weights, model: campaign.model,
    platform_sources: campaign.platform_sources || [],
  }
}

export function CampaignForm({ id, audienceId, sources }: { id: string; audienceId: string; sources: Sources | null }) {
  const approved = useData<ICP[]>('/icps?approved=true')
  const current = useData<Campaign>(id ? `/campaigns/${id}` : null)
  const [form, setForm] = useState<CampaignInput>(baseCampaign)
  const [savedId, setSavedId] = useState('')
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('minutes')
  const [duration, setDuration] = useState(String(baseCampaign.duration_seconds / durationUnits.minutes))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const icp = approved.value?.find(item => item.id === form.icp_id)
  useEffect(() => {
    if (current.value) {
      const values = draftValues(current.value)
      const unit = values.duration_seconds % durationUnits.minutes ? 'seconds' : 'minutes'
      setForm(values)
      setDurationUnit(unit)
      setDuration(String(values.duration_seconds / durationUnits[unit]))
    }
    else if (!id && approved.value?.[0]) {
      const first = approved.value.find(item => item.id === audienceId) || approved.value[0]
      const publicSample = first.data.preferred_sources.length === 1 && first.data.preferred_sources[0] === 'open_directory'
      setForm(previous => previous.icp_id ? previous : { ...previous, icp_id: first.id, location: first.data.geography[0] || '',
        ...(publicSample ? { mode: 'live', sources: ['open_directory'] } : {}) })
    }
  }, [id, audienceId, approved.value, current.value])
  async function submit(event: FormEvent<HTMLFormElement>, launch = false) {
    event.preventDefault()
    setBusy(launch ? 'launch' : 'save'); setError('')
    try {
      const payload = { ...form, duration_seconds: Math.round(Number(duration) * durationUnits[durationUnit]) }
      const campaignId = id || savedId
      const campaign = await request<Campaign>(campaignId ? `/campaigns/${campaignId}` : '/campaigns', campaignId ? 'PATCH' : 'POST', payload)
      let result = campaign
      if (launch) {
        try { result = await request<Campaign>(`/campaigns/${campaign.id}/control`, 'POST', { action: 'launch' }) }
        catch (problem) {
          setSavedId(campaign.id)
          setError(`${(problem as Error).message} Your draft was saved.`)
          return
        }
      }
      location.hash = launch && !(result.research_sources || result.sources).length ? `results/${campaign.id}` : `campaign/${campaign.id}`
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  const hasSource = Boolean(form.sources.length || form.platform_sources?.length)
  return <>
    <a className="back-link" href="#campaigns"><ArrowLeft size={15} /> Campaigns</a>
    <Heading title={id ? 'Edit campaign draft' : 'New campaign'} description="Select an approved ICP, set research limits, and let the agent choose its searches." />
    <ErrorBanner message={error || approved.error || current.error} />
    {(approved.loading || current.loading) && !approved.value ? <Loading /> : !approved.value?.length ?
      <Panel><Empty title="An approved ICP is required" description="Open a business profile to edit and approve its ICP.">
        <a className="button primary compact" href="#profiles">Open business profiles <ArrowRight size={15} /></a></Empty></Panel> :
      <form className="campaign-form" onSubmit={event => {
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        void submit(event, submitter?.value === 'launch')
      }}>
        <Panel title="Campaign details"><div className="form-body form-grid">
          <Field label="Campaign name"><input required maxLength={160} value={form.name} placeholder="Yangon restaurant prospects"
            onChange={event => setForm({ ...form, name: event.target.value })} /></Field>
          <Field label="Approved ICP"><select value={form.icp_id} required onChange={event => {
            const next = approved.value?.find(item => item.id === event.target.value)
            setForm({ ...form, icp_id: event.target.value, location: next?.data.geography[0] || form.location, weights: {} })
          }}><option value="">Choose an approved profile</option>{approved.value.map(item =>
            <option key={item.id} value={item.id}>{item.profile_snapshot.name} · Version {item.version}</option>)}</select></Field>
          <Field label="Target location" hint="Use a city name. Coverage depends on the selected sources.">
            <input value={form.location} required maxLength={160} placeholder="Yangon, Myanmar"
              onChange={event => setForm({ ...form, location: event.target.value })} />
          </Field>
          <Field label="Research instructions"><textarea rows={2} maxLength={1800} value={form.instructions}
            placeholder="Look for independent cafes and bakeries with a physical storefront." onChange={event => setForm({ ...form, instructions: event.target.value })} /></Field>
        </div></Panel>
        <CampaignSources form={form} setForm={setForm} sources={sources} />
        <ResearchLimits form={form} setForm={setForm} icp={icp} duration={duration}
          setDuration={setDuration} durationUnit={durationUnit} setDurationUnit={setDurationUnit} />
        <div className="form-actions">
          <button type="submit" className="button secondary" value="save" disabled={Boolean(busy) || !hasSource}>
            {busy === 'save' ? 'Saving draft…' : 'Save campaign draft'}</button>
          <button type="submit" className="button primary" value="launch" disabled={Boolean(busy) || !hasSource}>
            <Play size={16} /> {busy === 'launch' ? 'Launching…' : 'Launch campaign'}</button>
        </div>
        {!hasSource && <p className="source-detail" role="status">Select a data source to save or launch this campaign.</p>}
      </form>}
  </>
}
