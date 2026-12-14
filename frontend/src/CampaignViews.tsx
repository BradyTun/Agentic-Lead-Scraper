import {
  Activity, AlertCircle, ArrowLeft, ArrowRight, Check, ChevronRight, Clock3, Database, DollarSign, Layers3, ListChecks,
  MapPin, Pause, Play, Radio, Search, Square, Target,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { currency, request, sourceLabel, STOP_LABEL } from './api'
import type { Campaign, CampaignInput, ICP, ModelCatalog, PlatformSource, RunEvent, Sources } from './api'
import { CampaignPlatformResults } from './ReviewViews'
import { Badge, Empty, ErrorBanner, Field, Heading, Loading, ModeBadge, Panel, ProviderMark, SourceBadge, StateBadge, useData } from './ui'

const baseCampaign: CampaignInput = {
  name: '', icp_id: '', location: '', target_count: 10, minimum_score: 70, budget_usd: 1, duration_seconds: 300,
  max_iterations: 30, mode: 'live', sources: ['open_directory', 'openstreetmap', 'gleif'], instructions: '', weights: {},
  platform_sources: ['google_maps', 'linkedin'],
}
const platforms: PlatformSource[] = ['google_maps', 'linkedin']
const durationUnits = { minutes: 60, seconds: 1 }
type DurationUnit = keyof typeof durationUnits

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
  const numbers = [
    { key: 'target_count', label: 'Target qualified leads', min: 1, max: 100, step: 1, example: '5' },
    { key: 'minimum_score', label: 'Minimum fit score', min: 0, max: 100, step: 1, example: '70' },
    { key: 'max_iterations', label: 'Maximum iterations', min: 1, max: 100, step: 1, example: '10' },
    { key: 'budget_usd', label: 'Research budget (USD)', min: 0, max: 25, step: 'any', example: '0.05' },
  ] as const
  const availableSources = sources?.sources.filter(source => source.mode === 'live') || []
  const selectedPlatforms = form.platform_sources || []
  const mapResearch = Boolean(sources?.map_research_available && selectedPlatforms.includes('google_maps'))
  const hasSource = Boolean(form.sources.length || selectedPlatforms.length)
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
        <Panel title="Campaign data sources" actions={<a href="#sources" className="text-link">Manage sources <ArrowRight size={15} /></a>}><div className="form-body">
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
        <Panel title="Research limits"><div className="form-body">
          <div className="form-grid limits-grid">{numbers.map(({ key, label, min, max, step, example }) =>
            <Field key={key} label={label}><input type="number" required min={min} max={max} step={step} placeholder={example}
              value={Number.isNaN(form[key]) ? '' : form[key]} onChange={event => setForm({ ...form, [key]: event.target.valueAsNumber })} /></Field>)}
            <div className="duration-fields">
              <Field label="Maximum duration"><input type="number" required value={duration} placeholder={durationUnit === 'minutes' ? '2' : '120'}
                min={15 / durationUnits[durationUnit]} max={1800 / durationUnits[durationUnit]}
                step={durationUnit === 'seconds' ? 1 : 'any'} onChange={event => setDuration(event.target.value)} /></Field>
              <Field label="Duration unit"><select value={durationUnit} onChange={event => {
                const unit = event.target.value as DurationUnit
                if (duration) setDuration(String(Number((Math.round(Number(duration) * durationUnits[durationUnit]) /
                  durationUnits[unit]).toFixed(6))))
                setDurationUnit(unit)
              }}><option value="minutes">Minutes</option><option value="seconds">Seconds</option></select></Field>
            </div>
          </div>
          {icp && <details className="weights"><summary>Campaign qualification weights</summary>
            <div className="form-grid limits-grid">{icp.data.criteria.map(criterion =>
              <Field key={criterion.key} label={criterion.label}>
                <input type="number" min={criterion.required ? 1 : 0} max={100} value={form.weights[criterion.key] ?? criterion.weight}
                  onChange={event => setForm({ ...form, weights: { ...form.weights, [criterion.key]: Number(event.target.value) } })} />
              </Field>)}</div>
          </details>}
        </div></Panel>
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

export function ModelSelect({ value, onChange, available, defaultModel, local = false, platformOnly = false }: {
  value: string; onChange: (value: string) => void; available: boolean; defaultModel?: string; local?: boolean; platformOnly?: boolean
}) {
  const catalog = useData<ModelCatalog>('/models')
  const options = catalog.value?.models || []
  const selectedDefault = catalog.value?.default_model || defaultModel
  const selectedOutsideCatalog = value && value !== 'none' && !options.some(option => option.model === value)
  const hint = platformOnly ? 'The research model applies when a source for ranked leads is selected.' :
    available ? 'Rates are USD per million input and output tokens.' : 'An OpenRouter key is required to launch with a selected model.'
  return <Field label="Research model" hint={hint}>
    <select value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{available ? `Workspace default${selectedDefault ? ` · ${selectedDefault}` : ''}` : 'Automatic · Local rules until OpenRouter is configured'}</option>
      {local && <option value="none">Local rules · No model charges</option>}
      {selectedOutsideCatalog && <option value={value}>{value}</option>}
      {options.map(option => <option key={option.model} value={option.model}>
        {option.model} · {Number(option.input) === 0 && Number(option.output) === 0 ? 'Free' : `$${Number(option.input)} / $${Number(option.output)}`}
      </option>)}
    </select>
  </Field>
}

export function renderEvent(item: RunEvent) {
  if (item.kind === 'state') return { title: item.state || 'State changed', text: item.reason ? STOP_LABEL[item.reason] || item.reason : '' }
  if (item.kind === 'decision') return { title: ({ search: 'Search planned', page: 'Continue search', retrieve: 'Enrich candidate', assess: 'Assess evidence' })[item.action || ''] || 'Agent decision',
    text: [item.source && sourceLabel(item.source), item.category, item.reason].filter(Boolean).join(' · ') }
  if (item.kind === 'action_result') return { title: `${item.new_candidates || 0} new candidates · ${item.new_evidence || 0} new facts`,
    text: `${item.score_changes || 0} assessment changes` }
  if (item.kind === 'qualification') return { title: `Lead marked ${item.status}`, text: `Fit score ${item.score ?? 0}/100` }
  if (item.kind === 'source_error') return { title: `${item.source ? sourceLabel(item.source) : 'Source'} unavailable`, text: item.message || '' }
  if (item.kind === 'model_fallback') return { title: 'Used local decision rules', text: `OpenRouter ${(item.reason || 'error').replaceAll('_', ' ')}` }
  if (item.kind === 'usage') return { title: `${item.provider || 'Provider'} · ${item.operation || 'request'}`,
    text: `${(item.input_tokens || 0) + (item.output_tokens || 0)} tokens · ${item.charged_usd == null ? 'Charge unconfirmed' : currency(item.charged_usd, 6)}` }
  if (item.kind === 'duplicate') return { title: 'Potential duplicate found', text: 'The records are available for review.' }
  if (item.kind === 'duplicate_review') return { title: 'Duplicate reviewed', text: item.decision || '' }
  if (item.kind === 'feedback') return { title: 'Lead feedback recorded', text: item.disposition || '' }
  if (item.kind === 'recovery') return { title: 'Recovered interrupted request', text: 'The spend reservation was retained.' }
  return { title: item.kind.replaceAll('_', ' '), text: item.reason || '' }
}

export function RunView({ id }: { id: string }) {
  const data = useData<Campaign>(id ? `/campaigns/${id}` : null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [now, setNow] = useState(Date.now() / 1000)
  const [allEvents, setAllEvents] = useState(false)
  const cursor = useRef(0)
  const campaign = data.value
  const active = campaign?.state === 'Running' || campaign?.state === 'Planning'
  const paused = campaign?.state === 'Paused'
  const runId = campaign?.run_id
  const update = data.setValue
  useEffect(() => {
    if (!active && !paused) return
    const handle = setInterval(() => setNow(Date.now() / 1000), 500)
    return () => clearInterval(handle)
  }, [active, paused])
  useEffect(() => {
    if (!active || !runId) return
    let live = true
    let pending: ReturnType<typeof setTimeout> | undefined
    const sync = () => {
      clearTimeout(pending)
      pending = setTimeout(() => {
        request<Campaign>(`/campaigns/${id}`).then(value => { if (live) update(value) }).catch(() => {})
      }, 360)
    }
    const stream = new EventSource(`/api/runs/${runId}/events?after=${cursor.current}`)
    stream.onmessage = event => { cursor.current = Number(event.lastEventId); sync() }
    stream.addEventListener('settled', () => { stream.close(); sync() })
    stream.onerror = sync
    return () => { live = false; clearTimeout(pending); stream.close() }
  }, [active, runId, id, update])
  async function control(action: string) {
    setBusy(action); setError('')
    try { update(await request<Campaign>(`/campaigns/${id}/control`, 'POST', { action })); setNow(Date.now() / 1000) }
    catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  if (!campaign) return <><ErrorBanner message={data.error} />{data.loading ? <Loading /> :
    <Panel><Empty title="Campaign unavailable" description="Choose a campaign from your history." /></Panel>}</>
  const done = campaign.finished_at || now
  const seconds = campaign.queued_at ? Math.max(0, Math.floor(done - campaign.queued_at)) : 0
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const spend = campaign.usage?.charged_usd || 0
  const progress = Math.min(100, Math.round(100 * campaign.qualified / campaign.target_count))
  const events = (campaign.events || []).filter(item => allEvents || !['usage', 'qualification'].includes(item.kind)).slice().reverse()
  const sourceErrors = [...new Map(events.filter(item => item.kind === 'source_error' && item.message)
    .map(item => [item.source, item.message])).values()]
  const draft = campaign.state === 'Draft'
  const hasResearch = (campaign.research_sources || campaign.sources).length > 0
  return <>
    <a className="back-link" href="#campaigns"><ArrowLeft size={15} /> Campaigns</a>
    <Heading title={campaign.name} description={`${campaign.location} · ${campaign.profile_name}`}>
      {draft && <a className="button secondary" href={`#draft/${id}`}>Edit draft</a>}
      {draft && <button className="button primary" disabled={Boolean(busy)} onClick={() => void control('launch')}><Play size={16} /> Launch campaign</button>}
      {!draft && <a className="button primary" href={`#results/${id}`}>{hasResearch ? 'Review leads' : 'Open campaign results'} <ChevronRight size={17} /></a>}
    </Heading>
    <ErrorBanner message={error || data.error} />
    <div className="campaign-badges"><StateBadge state={campaign.state} /><ModeBadge mode={campaign.mode} />
      {campaign.sources.map(source => <SourceBadge key={source} source={source} name={campaign.source_names?.[source]} fixture={campaign.mode !== 'live'} />)}
      {campaign.platform_sources?.map(source => <SourceBadge key={source} source={source} />)}
      {campaign.run_id && hasResearch && <Badge>{campaign.run_model || 'Local rules'}</Badge>}
    </div>
    {(campaign.mode !== 'live' || !hasResearch) && <CampaignPlatformResults id={id} views={campaign.platform_views} />}
    {draft && <Panel title="Ready to launch"><Empty title="Campaign draft" description="Launch the campaign to build a research plan from the approved ICP." /></Panel>}
    {!draft && hasResearch && <>
      <div className="metrics run-metrics">{[{ label: 'Qualified leads', value: `${campaign.qualified} / ${campaign.target_count}`, icon: Target, tone: 'green' },
        { label: 'Candidates', value: campaign.candidates, icon: Layers3, tone: 'purple' },
        { label: 'Elapsed time', value: elapsed, icon: Clock3, tone: 'blue' },
        { label: 'Research spend', value: currency(spend, 4), icon: DollarSign, tone: 'amber' }].map(({ label, value, icon: Icon, tone }) =>
        <div className="metric" key={label}><div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}><Icon size={17} /></span></div><strong>{value}</strong></div>)}</div>
      <div className="run-grid">
        <Panel title="Research timeline" description="Search decisions, evidence collection, and campaign events."
          actions={<button className="button secondary compact" onClick={() => setAllEvents(value => !value)}><ListChecks size={15} />{allEvents ? 'Decision view' : 'All events'}</button>}>
          {events.length ? <ol className="timeline">{events.map(item => {
            const detail = renderEvent(item)
            const Icon = item.kind === 'decision' ? Search : item.kind === 'action_result' ? Database : item.kind.includes('source') ? Radio : Activity
            return <li key={item.id}><span className="timeline-icon"><Icon size={16} /></span>
              <div><strong>{detail.title}</strong>{detail.text && <p>{detail.text}</p>}</div>
              <time>{new Date(item.at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time></li>
          })}</ol> : <Empty title="Waiting for the worker" description="Decisions appear here as they are committed." />}
        </Panel>
        <div className="stack">
          <Panel title="Run controls"><div className="form-body">
            <div className="progress-head"><span>Qualified lead target</span><strong>{progress}%</strong></div>
            <progress value={progress} max={100} aria-label="Qualified lead target" />
            <div className="meter-meta"><span>{campaign.qualified} qualified</span><span>Target {campaign.target_count}</span></div>
            {campaign.stop_reason && <div className="stop-info">{campaign.state === 'Failed' ? <AlertCircle size={16} /> : <Check size={16} />}
              {STOP_LABEL[campaign.stop_reason] || campaign.stop_reason}</div>}
            {campaign.stop_reason === 'all_sources_failed' && sourceErrors.length > 0 &&
              <ul className="source-failure-list">{sourceErrors.map(message => <li key={message}>{message}</li>)}</ul>}
            {campaign.command && <div className="stop-info">Waiting for current action to finish…</div>}
            {(active || paused) && <div className="control-actions">
              <button className="button secondary compact" disabled={Boolean(busy || campaign.command)}
                onClick={() => void control(paused ? 'resume' : 'pause')}>{paused ? <Play size={16} /> : <Pause size={16} />}{paused ? 'Resume' : 'Pause'}</button>
              <button className="button danger compact" disabled={Boolean(busy || campaign.command)} onClick={() => void control('cancel')}><Square size={14} /> Cancel</button>
            </div>}
          </div></Panel>
          <Panel title="Usage"><dl className="data-list">
            <div><dt>Iterations</dt><dd>{campaign.iterations} / {campaign.max_iterations}</dd></div>
            <div><dt>Model requests</dt><dd>{campaign.usage?.model_calls || 0}</dd></div>
            <div><dt>Source actions</dt><dd>{campaign.usage?.source_calls || 0}</dd></div>
            <div><dt>Source API requests</dt><dd>{campaign.usage?.source_api_calls || 0}</dd></div>
            <div><dt>Input / output tokens</dt><dd>{campaign.usage?.input_tokens || 0} / {campaign.usage?.output_tokens || 0}</dd></div>
            <div><dt>Estimated model spend</dt><dd>{currency(campaign.usage?.estimated_usd || 0, 6)}</dd></div>
            <div><dt>Reserved or uncertain</dt><dd>{currency(campaign.usage?.reserved_usd || 0, 6)}</dd></div>
            <div><dt>Spend limit</dt><dd>{currency(campaign.budget_usd)}</dd></div>
          </dl></Panel>
        </div>
      </div>
    </>}
    <div className="overview-footer"><MapPin size={14} />{campaign.location}
      {hasResearch && <Badge tone="neutral">Minimum fit {campaign.minimum_score}</Badge>}</div>
  </>
}
