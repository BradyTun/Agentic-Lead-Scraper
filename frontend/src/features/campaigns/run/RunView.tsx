import type { Campaign } from '../../../shared/api/types'
import { ArrowLeft, ChevronRight, MapPin, Play } from 'lucide-react'
import { Badge, ModeBadge, SourceBadge, StateBadge } from '../../../shared/ui/badges'
import { CampaignPlatformResults } from '../../sources/CampaignPlatformResults'
import { Empty, ErrorBanner, Heading, Loading, Panel } from '../../../shared/ui/layout'
import { RunMetrics } from './RunMetrics'
import { RunTimeline } from './RunTimeline'
import { RunUsage } from './RunUsage'
import { RunControls } from './RunControls'
import { request } from '../../../shared/api/request'
import { useData } from '../../../shared/hooks/useData'
import { useEffect, useRef, useState } from 'react'

export function RunView({ id }: { id: string }) {
  const data = useData<Campaign>(id ? `/campaigns/${id}` : null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [now, setNow] = useState(Date.now() / 1000)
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
      <RunMetrics campaign={campaign} elapsed={elapsed} spend={spend} />
      <div className="run-grid">
        <RunTimeline items={campaign.events || []} />
        <div className="stack">
          <RunControls campaign={campaign} busy={busy} control={control} />
          <RunUsage campaign={campaign} />
        </div>
      </div>
    </>}
    <div className="overview-footer"><MapPin size={14} />{campaign.location}
      {hasResearch && <Badge tone="neutral">Minimum fit {campaign.minimum_score}</Badge>}</div>
  </>
}
