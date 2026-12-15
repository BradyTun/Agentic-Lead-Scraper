import type { RunEvent } from '../../../shared/api/types'
import { STOP_LABEL, currency, sourceLabel } from '../../../shared/format'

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
