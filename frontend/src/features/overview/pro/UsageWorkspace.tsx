import type { Campaign } from '../../../shared/api/types'
import type { ReactNode } from 'react'
import { Empty, Panel } from '../../../shared/ui/layout'
import { campaignUrl, sourcesFor } from './campaignHelpers'
import { currency } from '../../../shared/format'

const count = new Intl.NumberFormat()

export function UsageWorkspace({ items, summary }: { items: Campaign[]; summary: ReactNode }) {
  const ranked = items.filter(item => item.run_id && sourcesFor(item).length)
  const charges = ranked.reduce((value, item) => value + (item.usage?.charged_usd || 0), 0)
  const qualified = ranked.reduce((value, item) => value + item.qualified, 0)
  const budget = ranked.reduce((value, item) => value + item.budget_usd, 0)
  const reserved = ranked.reduce((value, item) => value + (item.usage?.reserved_usd || 0), 0)
  const input = ranked.reduce((value, item) => value + (item.usage?.input_tokens || 0), 0)
  const output = ranked.reduce((value, item) => value + (item.usage?.output_tokens || 0), 0)
  const tokens = input + output

  return <>
    <div className="pro-extra-grid">
      <Panel title="Budget and spend" description="Combined limits for the ranked campaigns in this view">
        <div className="pro-insights-body"><dl className="pro-health-list">
          <div><dt>Campaign budgets</dt><dd>{currency(budget)}</dd></div>
          <div><dt>Reported charges</dt><dd>{currency(charges, 6)}</dd></div>
          <div><dt>Reserved or uncertain</dt><dd>{currency(reserved, 6)}</dd></div>
          <div><dt>Spend per qualified lead</dt><dd>{qualified ? currency(charges / qualified, 6) : '—'}</dd></div>
        </dl></div>
      </Panel>
      <Panel title="Token usage" description="Input and output recorded by model calls">
        <div className="pro-insights-body">
          <div className="pro-outcome-track" aria-hidden="true">
            {tokens > 0 && <><span className="pro-outcome-potential" style={{ flexGrow: input / tokens }} />
              <span className="pro-outcome-early" style={{ flexGrow: output / tokens }} /></>}
          </div>
          <dl className="pro-outcome-list">
            <div><dt><span className="pro-outcome-dot pro-outcome-potential" />Input tokens</dt><dd>{count.format(input)}</dd></div>
            <div><dt><span className="pro-outcome-dot pro-outcome-early" />Output tokens</dt><dd>{count.format(output)}</dd></div>
            <div><dt>Total tokens</dt><dd>{count.format(tokens)}</dd></div>
          </dl>
        </div>
      </Panel>
    </div>
    {summary}
    <Panel title="Campaign usage ledger">
      {ranked.length ? <div className="table-wrap pro-scroll-table"><table className="pro-workspace-table">
        <thead><tr><th>Campaign</th><th className="number-cell">Model calls</th><th className="number-cell">Source requests</th>
          <th className="number-cell">Budget</th><th className="number-cell">Charges</th></tr></thead>
        <tbody>{ranked.map(item => <tr key={item.id}><th scope="row"><a className="pro-row-button" href={campaignUrl(item)}>
          {item.name}<small>{item.run_model || 'Local rules'}</small></a></th>
          <td className="number-cell">{count.format(item.usage?.model_calls || 0)}</td>
          <td className="number-cell">{count.format(item.usage?.source_api_calls || 0)}</td>
          <td className="number-cell">{currency(item.budget_usd)}</td>
          <td className="number-cell">{currency(item.usage?.charged_usd || 0, 6)}</td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No usage to show" description="Choose a range with ranked campaigns." />}
    </Panel>
  </>
}
