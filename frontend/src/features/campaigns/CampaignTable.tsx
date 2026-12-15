import type { Campaign } from '../../shared/api/types'
import { ArrowRight, ArrowUpRight, Target } from 'lucide-react'
import { Empty } from '../../shared/ui/layout'
import { MODE_LABEL, date } from '../../shared/format'
import { StateBadge } from '../../shared/ui/badges'

export function CampaignTable({ items, filtered = false }: { items: Campaign[]; filtered?: boolean }) {
  if (!items.length) return filtered
    ? <Empty title="No matching campaigns" description="Choose a different status or show all campaigns." />
    : <Empty title="No campaigns yet" description="Create a business profile and approve its customer criteria to start.">
      <a className="button secondary compact" href="#profiles">Business profiles <ArrowRight size={15} /></a></Empty>
  return <div className="table-wrap"><table className="campaign-table"><thead><tr>
    <th>Campaign</th><th>Status</th><th className="number-cell">Leads</th><th className="number-cell">Qualified</th><th className="date-cell">Created</th><th><span className="sr-only">Open</span></th>
  </tr></thead><tbody>
    {items.map(campaign => <tr key={campaign.id}><td><a className="table-name" href={`#campaign/${campaign.id}`}><span className="table-icon"><Target size={17} /></span>
      <span><strong>{campaign.name}</strong><small>{campaign.location} · {MODE_LABEL[campaign.mode]}</small></span></a></td>
      <td><StateBadge state={campaign.state} /></td>
      {(campaign.research_sources || campaign.sources).length ? <>
        <td className="number-cell">{campaign.candidates}</td>
        <td className="number-cell">{campaign.qualified}<span className="muted"> / {campaign.target_count}</span></td>
      </> : <td colSpan={2} className="number-cell muted">Search preview</td>}
      <td className="date-cell">{date(campaign.created_at)}</td><td><a href={`#campaign/${campaign.id}`} className="table-link"
        aria-label={`Open ${campaign.name}`}><ArrowUpRight size={16} /></a></td></tr>)}
  </tbody></table></div>
}
