import type { Mode } from '../api/types'
import type { ReactNode } from 'react'
import { Database, FlaskConical, Globe2, Radio } from 'lucide-react'
import { MODE_LABEL, SOURCE_LABEL } from '../format'
import googleMapsMark from '../../assets/google-maps.svg'
import linkedinMark from '../../assets/linkedin-icon.svg'

export function Badge({ children, tone = 'neutral', dot = false }: { children: ReactNode; tone?: string; dot?: boolean }) {
  return <span className={`badge ${tone}`}>{dot && <span className="badge-dot" />}{children}</span>
}

export function StateBadge({ state }: { state: string }) {
  const tones: Record<string, string> = {
    Qualified: 'green', Completed: 'green', Running: 'purple', Planning: 'purple', 'Awaiting Review': 'amber',
    'Needs Review': 'amber', 'Potentially Qualified': 'blue', 'Early Match': 'blue', Rejected: 'red', Failed: 'red', Paused: 'amber',
    Cancelled: 'neutral', accepted: 'green', rejected: 'red', Approved: 'green',
  }
  return <Badge tone={tones[state]} dot>{state}</Badge>
}

export function ModeBadge({ mode }: { mode: Mode }) {
  return <Badge tone={mode === 'live' ? 'green' : 'neutral'}>{mode === 'live' ? <Radio size={13} /> : <FlaskConical size={13} />}{MODE_LABEL[mode]}</Badge>
}

export function ProviderMark({ source }: { source: string }) {
  const asset = source === 'google_maps' ? googleMapsMark : source === 'linkedin' ? linkedinMark : null
  const Icon = source === 'open_directory' ? Globe2 : Database
  return <span className={`provider-mark ${asset ? 'branded' : 'provider-symbol'}`} aria-hidden="true">
    {asset ? <img src={asset} alt="" width={22} height={22} /> : <Icon size={17} />}
  </span>
}

export function SourceBadge({ source, name, fixture = false }: { source: string; name?: string; fixture?: boolean }) {
  return <Badge tone="source"><ProviderMark source={source} />{name || SOURCE_LABEL[source] || (source.startsWith('web:') ? 'Public website' : source)}{fixture && source !== 'demo' && ' · Demo'}</Badge>
}
