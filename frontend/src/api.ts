export type Mode = 'replay' | 'model_fixture' | 'live'
export type State = 'Draft' | 'Planning' | 'Running' | 'Paused' | 'Awaiting Review' | 'Completed' | 'Failed' | 'Cancelled'
export type CriterionKey = 'industry' | 'geography' | 'relevance' | 'size' | 'problem' | 'signal'
export type ProfileInput = {
  name: string; website: string | null; description: string; industry: string; products: string
  pricing: string; value_proposition: string; customer_characteristics: string; problems_solved: string
  target_markets: string; preferred_customer_types: string; excluded_industries: string; sales_context: string
}
export type Profile = ProfileInput & { id: string; updated_at: number }
export type Criterion = { key: CriterionKey; label: string; description: string; weight: number; required: boolean }
export type ICPData = {
  industries: string[]; categories: string[]; company_size: string; geography: string[]; problems: string[]
  buying_signals: string[]; roles: string[]; criteria: Criterion[]; disqualifiers: string[]; keywords: string[]
  negative_keywords: string[]; preferred_sources: string[]; assumptions: string[]
}
export type ICP = {
  id: string; profile_id: string; version: number; approved_at: number | null; created_at: number
  data: ICPData; profile_snapshot: ProfileInput
}
export type Source = { provider: string; name: string; mode: 'fixture' | 'live'; categories: string[]; detail_fields: string[]; coverage: string }
export type Sources = { sources: Source[]; openrouter_available: boolean; model: string; places_preview_available: boolean; linkedin_preview_available: boolean; map_research_available: boolean }
export type ModelOption = { model: string; input: string; output: string }
export type ModelCatalog = { default_model: string; models: ModelOption[] }
export type PlatformSource = 'google_maps' | 'linkedin'
export type PlatformView = { provider: PlatformSource; searches: { query: string; url: string }[]; in_app: boolean }
export type CampaignInput = {
  name: string; icp_id: string; location: string; mode: Mode; sources: string[]; target_count: number
  minimum_score: number; budget_usd: number; duration_seconds: number; max_iterations: number
  instructions: string; weights: Partial<Record<CriterionKey, number>>
  model?: string | null
  platform_sources?: PlatformSource[]
}
export type Usage = {
  model_calls: number; source_calls: number; source_api_calls: number; input_tokens: number; output_tokens: number
  estimated_usd: number; charged_usd: number; reserved_usd: number
}
export type RunEvent = {
  id: number; kind: string; at: number; state?: State; action?: string; operation?: string; source?: string
  reason?: string; code?: string; category?: string; message?: string; status?: string; lead_id?: string
  score?: number; new_candidates?: number; new_evidence?: number; score_changes?: number
  provider?: string; seconds?: number; input_tokens?: number; output_tokens?: number; iteration?: number; error?: string
  charged_usd?: number | null; cost_state?: string; disposition?: string; decision?: string
}
export type Campaign = CampaignInput & {
  id: string; created_at: number; state: State; run_id: string | null; qualified: number; candidates: number
  iterations: number; profile_name: string; queued_at?: number; deadline?: number; finished_at?: number
  stop_reason?: string; command?: string; usage?: Usage; status_counts?: Record<string, number>; events?: RunEvent[]
  run_model?: string | null; source_names?: Record<string, string>; research_sources?: string[]
  platform_views?: PlatformView[]
  demo?: boolean
}
export type Evidence = {
  id: string; field: string; value: string; retrieved_at: number; provider: string; mode: string
  source_url: string | null; attribution: string
}
export type Disposition = 'accepted' | 'rejected' | 'undecided'
export type Lead = {
  id: string; name: string; domain: string | null; status: string; score: number; coverage: number; confidence: string
  loc: string[]; categories: string[]; sources: string[]; branches: number; research_depth: number
  source_names?: Record<string, string>; exportable?: boolean
  feedback: { disposition: Disposition; note: string } | null
}
export type LeadDetail = Lead & {
  result: {
    explanation: string; criteria: (Criterion & { score: number | null; status: string; evidence_ids: string[] })[]
    inference: { text: string; evidence_ids: string[] } | null; missing: string[]; contradictions: string[]
  }
  evidence: Evidence[]
  records: { id: string; provider: string; mode: string; external_id: string; source_url: string | null; attribution: string }[]
  history: { at: number; status: string; score: number; coverage: number }[]
}
export type Duplicate = { id: string; left_id: string; right_id: string; reason: string }
export type Results = { leads: Lead[]; duplicates: Duplicate[] }
export type Place = { id: string; displayName?: { text: string }; primaryType?: string; formattedAddress?: string
  businessStatus?: string; googleMapsUri?: string; attributions?: { provider?: string; providerUri?: string }[] }
export type Preview = {
  places: Place[]
  nextPageToken: string | null
  attribution: string
  estimated_usd: number | null
  data_attributions?: { provider: string; providerUri: string }[]
}

export async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`/api${url}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = data?.detail
    const validation = Array.isArray(detail) ? detail.map(item => `${item.loc?.slice(1).join(' ') || 'Input'}: ${item.msg}`).join(' · ') : null
    throw new Error(typeof detail === 'string' ? detail : validation || 'The request could not be completed.')
  }
  return data as T
}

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

