import type { ICP, ICPData } from '../../shared/api/types'
import { Badge } from '../../shared/ui/badges'
import { Check } from 'lucide-react'
import { ErrorBanner, Field, Panel } from '../../shared/ui/layout'
import { SOURCE_LABEL } from '../../shared/format'
import { request } from '../../shared/api/request'
import { useState } from 'react'

const icpFields: { key: Exclude<keyof ICPData, 'criteria' | 'company_size'>; label: string; placeholder: string }[] = [
  { key: 'industries', label: 'Target industries', placeholder: 'Hospitality\nSpecialty retail' },
  { key: 'categories', label: 'Business categories', placeholder: 'Cafe\nBakery' },
  { key: 'geography', label: 'Target geography', placeholder: 'Yangon, Myanmar\nMandalay, Myanmar' },
  { key: 'roles', label: 'Decision-maker roles', placeholder: 'Owner\nOperations manager' },
  { key: 'problems', label: 'Potential business problems', placeholder: 'Stock discrepancies\nLong checkout queues' },
  { key: 'buying_signals', label: 'Potential buying signals', placeholder: 'Opening a new location\nReplacing a checkout system' },
  { key: 'keywords', label: 'Search keywords', placeholder: 'Independent bakery\nSpecialty coffee' },
  { key: 'negative_keywords', label: 'Negative keywords', placeholder: 'Wholesale only\nOnline only' },
  { key: 'disqualifiers', label: 'Disqualifiers', placeholder: 'No physical storefront' },
  { key: 'preferred_sources', label: 'Preferred source IDs', placeholder: 'google_maps\nopen_directory' },
  { key: 'assumptions', label: 'Research assumptions', placeholder: 'A directory listing can establish location, but buying intent needs other evidence.' },
]

export function ICPForm({ icp, update, refresh }: { icp: ICP; update: (result: ICP) => void; refresh: () => void }) {
  const [content, setContent] = useState(icp.data)
  const [lists, setLists] = useState(Object.fromEntries(icpFields.map(({ key }) => [key, icp.data[key].join('\n')])) as Record<string, string>)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const readonly = Boolean(icp.approved_at)
  async function commit(approve: boolean) {
    setBusy(approve ? 'approve' : 'save'); setError(''); setMessage('')
    try {
      const data = { ...content, ...Object.fromEntries(icpFields.map(({ key }) => [key,
        lists[key].split('\n').map(value => value.trim()).filter(Boolean)])) }
      const draft = await request<ICP>(`/icps/${icp.id}`, 'PATCH', data)
      const result = approve ? await request<ICP>(`/icps/${icp.id}/approve`, 'POST') : draft
      update(result)
      if (approve) refresh()
      setMessage(approve ? 'ICP approved. You can now create a campaign.' : 'ICP draft saved.')
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  return <Panel title={`Ideal customer profile · Version ${icp.version}`} description={`Based on the saved profile for ${icp.profile_snapshot.name}.`}
    actions={<Badge tone={readonly ? 'green' : 'purple'}>{readonly ? 'Approved by operator' : 'Proposed criteria'}</Badge>}>
    <div className="form-body">
      <ErrorBanner message={error} />
      {message && <div className="notice" role="status"><Check size={16} />{message}</div>}
      <div className="form-grid">
        {icpFields.map(({ key, label, placeholder }) => <Field key={key} label={label} hint={readonly ? undefined
          : key === 'preferred_sources' ? Object.keys(SOURCE_LABEL).join(', ') : 'One entry per line'}>
          <textarea rows={3} value={lists[key]} readOnly={readonly} placeholder={readonly ? undefined : placeholder}
            onChange={event => setLists({ ...lists, [key]: event.target.value })} />
        </Field>)}
        <Field label="Company size"><input value={content.company_size} readOnly={readonly} placeholder={readonly ? undefined : '10–100 employees'}
          onChange={event => setContent({ ...content, company_size: event.target.value })} /></Field>
      </div>
      <h3 className="section-title">Qualification criteria</h3>
      <div className="criterion-edit">{content.criteria.map((criterion, index) => {
        const change = (patch: Partial<typeof criterion>) => setContent({ ...content,
          criteria: content.criteria.map((item, offset) => offset === index ? { ...item, ...patch } : item) })
        return <div className="criterion-row" key={criterion.key}><strong>{criterion.label}</strong>
          <Field label={`Rule for ${criterion.label}`}><input value={criterion.description} readOnly={readonly}
            onChange={event => change({ description: event.target.value })} /></Field>
          <Field label="Weight"><input type="number" min={0} max={100} value={criterion.weight} readOnly={readonly}
            onChange={event => change({ weight: Number(event.target.value) })} /></Field>
          <label className="check-label"><input type="checkbox" checked={criterion.required} disabled={readonly}
            onChange={event => change({ required: event.target.checked })} /> Required</label></div>
      })}</div>
      {!readonly && <div className="form-actions"><button className="button secondary" disabled={Boolean(busy)} onClick={() => void commit(false)}>Save ICP draft</button>
        <button className="button primary" disabled={Boolean(busy)} onClick={() => void commit(true)}><Check size={17} /> Approve ICP</button></div>}
    </div>
  </Panel>
}
