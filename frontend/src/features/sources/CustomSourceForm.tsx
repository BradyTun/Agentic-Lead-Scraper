import type { FormEvent } from 'react'
import type { Source } from '../../shared/api/types'
import { Check, Globe2 } from 'lucide-react'
import { ErrorBanner, Field, Panel } from '../../shared/ui/layout'
import { request } from '../../shared/api/request'
import { useState } from 'react'

export function CustomSourceForm({ refresh }: { refresh: () => void }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [listingClass, setListingClass] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const source = await request<Source>('/custom-sources', 'POST', { name, url, listing_class: listingClass.trim() || null })
      setNotice(`${source.name} is ready to select in a campaign.`)
      setName(''); setUrl(''); setListingClass(''); refresh()
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <Panel title="Add a public website">
    <form className="form-body" onSubmit={event => void add(event)}>
      <div className="form-grid">
        <Field label="Source name"><input value={name} onChange={event => setName(event.target.value)} required maxLength={160}
          placeholder="Yangon chamber member directory" /></Field>
        <Field label="Directory page URL" hint="Use the final public URL for a page with business listings.">
          <input type="url" value={url} onChange={event => setUrl(event.target.value)} required maxLength={2000} placeholder="https://example.org/members" />
        </Field>
        <Field label="Listing link class (optional)" hint="The app reads JSON-LD by default. For static HTML, enter the CSS class used on business-name links, without the dot.">
          <input value={listingClass} onChange={event => setListingClass(event.target.value)} maxLength={80} placeholder="member-name" />
        </Field>
      </div>
      <ErrorBanner message={error} />
      {notice && <p className="notice" role="status"><Check size={16} />{notice}</p>}
      <div className="form-actions"><button className="button primary" disabled={busy}><Globe2 size={16} />
        {busy ? 'Checking website…' : 'Add website'}</button></div>
    </form>
  </Panel>
}
