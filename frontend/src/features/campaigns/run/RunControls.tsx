import { AlertCircle, Check, Pause, Play, Square } from 'lucide-react'
import type { Campaign } from '../../../shared/api/types'
import { STOP_LABEL } from '../../../shared/format'
import { Panel } from '../../../shared/ui/layout'

export function RunControls({ campaign, busy, control }: {
  campaign: Campaign
  busy: string
  control: (action: 'pause' | 'resume' | 'cancel') => Promise<void>
}) {
  const active = campaign.state === 'Running' || campaign.state === 'Planning'
  const paused = campaign.state === 'Paused'
  const progress = Math.min(100, Math.round(100 * campaign.qualified / campaign.target_count))
  const sourceErrors = [...new Map((campaign.events || []).slice().reverse().filter(item => item.kind === 'source_error' && item.message)
    .map(item => [item.source, item.message])).values()]
  return <Panel title="Run controls"><div className="form-body">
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
}
