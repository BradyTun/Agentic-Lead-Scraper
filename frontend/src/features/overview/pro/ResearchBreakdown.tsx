import type { Campaign } from '../../../shared/api/types'
import { ArrowRight } from 'lucide-react'
import { Panel } from '../../../shared/ui/layout'
import { currency, sourceLabel } from '../../../shared/format'

const number = new Intl.NumberFormat()

export function activeRun(campaign: Campaign) {
  return campaign.state === 'Planning' || campaign.state === 'Running' || campaign.state === 'Paused'
}

function formatElapsed(seconds: number) {
  if (seconds < 1) return '<1s'
  const whole = Math.floor(seconds)
  return whole < 60 ? `${whole}s` : `${Math.floor(whole / 60)}m ${whole % 60}s`
}

export function ResearchBreakdown({ items }: { items: Campaign[] }) {
  const runs = items.filter(item => item.run_id && (item.research_sources || item.sources).length)
  const sourceCounts = new Map<string, number>()
  const models = new Map<string, { runs: number; calls: number; spend: number }>()

  for (const run of runs) {
    for (const source of new Set(run.research_sources || run.sources)) {
      const label = sourceLabel(source, run.source_names)
      sourceCounts.set(label, (sourceCounts.get(label) || 0) + 1)
    }
    const calls = run.usage?.model_calls || 0
    if (run.run_model && calls) {
      const model = models.get(run.run_model) || { runs: 0, calls: 0, spend: 0 }
      models.set(run.run_model, {
        runs: model.runs + 1, calls: model.calls + calls, spend: model.spend + (run.usage?.charged_usd || 0),
      })
    }
  }

  const sources = [...sourceCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const activity = [...models].sort((a, b) => b[1].calls - a[1].calls || a[0].localeCompare(b[0]))
  const durations = runs.flatMap(run => run.finished_at !== undefined && run.queued_at !== undefined
    ? [Math.max(0, run.finished_at - run.queued_at)] : []).sort((a, b) => a - b)
  const middle = Math.floor(durations.length / 2)
  const median = durations.length % 2 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2
  const health = [
    { label: 'Reached lead target', value: number.format(runs.filter(run => run.stop_reason === 'target_met').length) },
    { label: 'Failed runs', value: number.format(runs.filter(run => run.state === 'Failed').length) },
    { label: 'Stopped at a limit', value: number.format(runs.filter(run =>
      ['time_limit', 'budget_limit', 'iteration_limit'].includes(run.stop_reason || '')).length) },
    { label: 'Median elapsed time', value: durations.length ? formatElapsed(median) : '—' },
  ]

  return <div className="pro-breakdown">
    <Panel title="Source usage" description="Ranked runs using each source">
      <div className="pro-insights-body">
        {sources.length ? <ul className="pro-source-usage">{sources.map(([label, count]) => <li key={label}>
          <div><span>{label}</span><strong>{number.format(count)}</strong></div>
          <progress value={count} max={runs.length} aria-label={`${label}, ${count} of ${runs.length} ranked runs`} />
        </li>)}</ul> : <p className="pro-data-empty">No ranked runs in this selection.</p>}
        <div className="pro-insights-footer"><span>Source API requests</span>
          <strong>{number.format(runs.reduce((sum, run) => sum + (run.usage?.source_api_calls || 0), 0))}</strong></div>
      </div>
    </Panel>
    <Panel title="Model activity" description="Calls recorded by research model">
      <div className="pro-insights-body">
        {activity.length ? <div className="table-wrap"><table className="pro-model-table">
          <thead><tr><th>Model</th><th>Runs</th><th>Calls</th><th>Spend</th></tr></thead>
          <tbody>{activity.map(([model, usage]) => <tr key={model}>
            <th scope="row">{model}</th><td>{number.format(usage.runs)}</td><td>{number.format(usage.calls)}</td>
            <td>{currency(usage.spend, 6)}</td>
          </tr>)}</tbody>
        </table></div> : <p className="pro-data-empty">No model calls in this selection.</p>}
        <div className="pro-insights-footer"><a href="#models" className="text-link">AI Models <ArrowRight size={14} /></a></div>
      </div>
    </Panel>
    <Panel title="Run health" description="Ranked campaign outcomes">
      <div className="pro-insights-body"><dl className="pro-health-list">{health.map(item => <div key={item.label}>
        <dt>{item.label}</dt><dd>{item.value}</dd>
      </div>)}</dl></div>
    </Panel>
  </div>
}
