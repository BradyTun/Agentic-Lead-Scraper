import type { ReactNode } from 'react'
import { AlertCircle, CircleHelp, Compass, LoaderCircle } from 'lucide-react'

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
