import type { ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { ProviderMark } from './badges'

export function ExternalLink({ href, source, children }: { href: string | null | undefined; source?: string; children: ReactNode }) {
  if (!href || !/^https:\/\//i.test(href)) return null
  return <a href={href} target="_blank" rel="noreferrer" className={source ? 'provider-link' : 'text-link'}>
    {source && <ProviderMark source={source} />}{children}<ArrowUpRight aria-hidden="true" size={14} />
  </a>
}
