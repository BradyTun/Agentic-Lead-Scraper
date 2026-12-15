import type { Campaign } from '../../../shared/api/types'
import { Panel } from '../../../shared/ui/layout'

const number = new Intl.NumberFormat()

const outcomes = [
  { status: 'Qualified', label: 'Qualified', tone: 'qualified' },
  { status: 'Potentially Qualified', label: 'Potentially qualified', tone: 'potential' },
  { status: 'Early Match', label: 'Early match', tone: 'early' },
  { status: 'Needs Review', label: 'Needs review', tone: 'review' },
  { status: 'Insufficient Information', label: 'Insufficient evidence', tone: 'insufficient' },
  { status: 'Rejected', label: 'Rejected', tone: 'rejected' },
] as const

export function LeadOutcomes({ items }: { items: Campaign[] }) {
  const breakdown = outcomes.map(item => ({
    ...item, count: items.reduce((sum, run) => sum + (run.status_counts?.[item.status] ?? 0), 0),
  }))
  const graded = breakdown.reduce((sum, item) => sum + item.count, 0)
  return <Panel title="Lead outcomes" description="Latest qualification across selected campaigns">
    <div className="pro-outcomes">
      <div className="pro-outcome-track" aria-hidden="true">
        {breakdown.filter(item => item.count).map(item => <span key={item.status}
          className={`pro-outcome-${item.tone}`} style={{ flexGrow: item.count / graded }} />)}
      </div>
      <dl className="pro-outcome-list">{breakdown.map(item => <div key={item.status}>
        <dt><span className={`pro-outcome-dot pro-outcome-${item.tone}`} />{item.label}</dt>
        <dd>{number.format(item.count)}</dd>
      </div>)}</dl>
    </div>
  </Panel>
}
