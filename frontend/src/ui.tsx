import { AlertCircle, ArrowUpRight, CircleHelp, Compass, Database, FlaskConical, Globe2, LoaderCircle, Radio } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { MODE_LABEL, request, SOURCE_LABEL } from './api'
import type { Mode } from './api'
import googleMapsMark from './assets/google-maps.svg'
import linkedinMark from './assets/linkedin-icon.svg'

export function useData<T>(path: string | null, revision = 0) {
  const [value, setValue] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(Boolean(path))
  useEffect(() => {
    if (!path) return
    let current = true
    setLoading(true)
    setError('')
    request<T>(path).then(data => { if (current) setValue(data) })
      .catch(problem => { if (current) setError(problem.message) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [path, revision])
  return { value, error, loading, setValue }
}

export function Brand() {
  return <a className="brand" href="#overview" aria-label="Brady's Scraper overview">
    <span className="brand-mark"><Compass size={21} strokeWidth={2.4} /></span>
    <span>Brady's Scraper</span>
  </a>
}

export function Heading({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="heading-actions">{children}</div>}</header>
}

export function Panel({ title, description, actions, children, className = '' }: {
  title?: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string
}) {
  return <section className={`panel ${className}`}>
    {(title || actions) && <header className="panel-heading"><div>{title && <h2>{title}</h2>}{description && <p>{description}</p>}</div>{actions}</header>}
    {children}
  </section>
}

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

export function Empty({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon"><CircleHelp size={21} /></div><strong>{title}</strong>
    <p>{description}</p>{children}</div>
}

export function ErrorBanner({ message }: { message: string }) {
  return message ? <div className="error-banner" role="alert"><AlertCircle size={16} />{message}</div> : null
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="loading" role="status"><LoaderCircle className="spin" size={18} />{label}</div>
}

export function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return <label className={`field ${className}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function ExternalLink({ href, source, children }: { href: string | null | undefined; source?: string; children: ReactNode }) {
  if (!href || !/^https:\/\//i.test(href)) return null
  return <a href={href} target="_blank" rel="noreferrer" className={source ? 'provider-link' : 'text-link'}>
    {source && <ProviderMark source={source} />}{children}<ArrowUpRight aria-hidden="true" size={14} />
  </a>
}

