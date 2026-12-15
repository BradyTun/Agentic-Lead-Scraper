import type { Mode } from './api/types'

export const SOURCE_LABEL: Record<string, string> = { google_maps: 'Google Maps', linkedin: 'LinkedIn', fsa: 'Food Standards Agency',
  open_directory: 'Public directory', openstreetmap: 'OpenStreetMap', gleif: 'GLEIF', demo: 'Demo data' }
export const sourceLabel = (source: string, names?: Record<string, string>) => names?.[source] || SOURCE_LABEL[source] || (source.startsWith('web:') ? 'Public website' : source)
export const MODE_LABEL: Record<Mode, string> = { replay: 'Demo', model_fixture: 'Demo', live: 'Live discovery' }
export const STOP_LABEL: Record<string, string> = {
  time_limit: 'Time limit reached', budget_limit: 'Research budget reached', iteration_limit: 'Agent iteration limit reached',
  sources_exhausted: 'Available searches exhausted', cancelled: 'Cancelled by operator', resumed: 'Resumed by operator',
  target_met: 'Qualified lead target reached', no_progress: 'No additional useful evidence', all_sources_failed: 'Selected sources unavailable',
  platform_review: 'Campaign searches ready',
  demo_ready: 'Demo results ready',
  worker_error: 'Worker encountered an unexpected error',
}

export const date = (value: number) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(value * 1000)
export const currency = (value: number, digits = 2) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: digits, minimumFractionDigits: digits === 2 ? 2 : 0,
}).format(value)
