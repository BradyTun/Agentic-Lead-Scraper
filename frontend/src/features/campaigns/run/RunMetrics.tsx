import type { Campaign } from '../../../shared/api/types'
import { Clock3, DollarSign, Layers3, Target } from 'lucide-react'
import { currency } from '../../../shared/format'

export function RunMetrics({ campaign, elapsed, spend }: { campaign: Campaign; elapsed: string; spend: number }) {
  return <div className="metrics run-metrics">{[{ label: 'Qualified leads', value: `${campaign.qualified} / ${campaign.target_count}`, icon: Target, tone: 'green' },
    { label: 'Candidates', value: campaign.candidates, icon: Layers3, tone: 'purple' },
    { label: 'Elapsed time', value: elapsed, icon: Clock3, tone: 'blue' },
    { label: 'Research spend', value: currency(spend, 4), icon: DollarSign, tone: 'amber' }].map(({ label, value, icon: Icon, tone }) =>
    <div className="metric" key={label}><div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}><Icon size={17} /></span></div><strong>{value}</strong></div>)}</div>
}
