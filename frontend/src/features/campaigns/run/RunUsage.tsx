import type { Campaign } from '../../../shared/api/types'
import { Panel } from '../../../shared/ui/layout'
import { currency } from '../../../shared/format'

export function RunUsage({ campaign }: { campaign: Campaign }) {
  return <Panel title="Usage"><dl className="data-list">
    <div><dt>Iterations</dt><dd>{campaign.iterations} / {campaign.max_iterations}</dd></div>
    <div><dt>Model requests</dt><dd>{campaign.usage?.model_calls || 0}</dd></div>
    <div><dt>Source actions</dt><dd>{campaign.usage?.source_calls || 0}</dd></div>
    <div><dt>Source API requests</dt><dd>{campaign.usage?.source_api_calls || 0}</dd></div>
    <div><dt>Input / output tokens</dt><dd>{campaign.usage?.input_tokens || 0} / {campaign.usage?.output_tokens || 0}</dd></div>
    <div><dt>Estimated model spend</dt><dd>{currency(campaign.usage?.estimated_usd || 0, 6)}</dd></div>
    <div><dt>Reserved or uncertain</dt><dd>{currency(campaign.usage?.reserved_usd || 0, 6)}</dd></div>
    <div><dt>Spend limit</dt><dd>{currency(campaign.budget_usd)}</dd></div>
  </dl></Panel>
}
