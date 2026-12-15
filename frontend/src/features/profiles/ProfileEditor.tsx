import type { FormEvent } from 'react'
import type { ICP, Profile, ProfileInput } from '../../shared/api/types'
import { ArrowLeft, ArrowRight, Building2, Check, FileText, Sparkles } from 'lucide-react'
import { Badge, StateBadge } from '../../shared/ui/badges'
import { Empty, ErrorBanner, Field, Heading, Loading, Panel } from '../../shared/ui/layout'
import { ICPForm } from './ICPForm'
import { ModelSelect } from '../models/ModelSelect'
import { request } from '../../shared/api/request'
import { useData } from '../../shared/hooks/useData'
import { useEffect, useState } from 'react'

const profileFields: { key: keyof ProfileInput; label: string; placeholder: string; type?: string; required?: boolean }[] = [
  { key: 'name', label: 'Business name', required: true, placeholder: 'Acme Software' },
  { key: 'website', label: 'Website', type: 'url', placeholder: 'https://example.com' },
  { key: 'industry', label: 'Industry', placeholder: 'Retail software' },
  { key: 'pricing', label: 'Pricing range', placeholder: '$30–$100 per location per month' },
  { key: 'description', label: 'Business description', type: 'area', required: true,
    placeholder: 'We build point-of-sale software for businesses that sell in person.' },
  { key: 'products', label: 'Products and services', type: 'area', placeholder: 'Checkout, inventory tracking, and sales reports' },
  { key: 'value_proposition', label: 'Value proposition', type: 'area', placeholder: 'Track sales and stock across locations in one place.' },
  { key: 'problems_solved', label: 'Problems the business solves', type: 'area', placeholder: 'Manual inventory counts and slow checkout' },
  { key: 'customer_characteristics', label: 'Existing customer characteristics', type: 'area',
    placeholder: 'Independent businesses with one to five locations' },
  { key: 'target_markets', label: 'Target geographical markets', placeholder: 'Yangon, Myanmar' },
  { key: 'preferred_customer_types', label: 'Preferred customer types', placeholder: 'Cafes, bakeries, and neighborhood retailers' },
  { key: 'excluded_industries', label: 'Excluded industries', placeholder: 'Online-only stores' },
  { key: 'sales_context', label: 'Additional sales context', type: 'area', placeholder: 'Start with operators planning a second location.' },
]
const emptyProfile = Object.fromEntries(profileFields.map(field => [field.key, ''])) as ProfileInput

export function ProfileEditor({ profileId, modelAvailable }: { profileId: string; modelAvailable: boolean }) {
  const isNew = profileId === 'new'
  const profiles = useData<Profile[]>(isNew ? null : '/profiles')
  const [revision, setRevision] = useState(0)
  const versions = useData<ICP[]>(isNew ? null : `/icps?profile_id=${encodeURIComponent(profileId)}`, revision)
  const [form, setForm] = useState<ProfileInput>(emptyProfile)
  const [selected, setSelected] = useState('')
  const [tab, setTab] = useState<'profile' | 'icp'>('profile')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [model, setModel] = useState('')
  const profile = profiles.value?.find(item => item.id === profileId)
  const icp = versions.value?.find(item => item.id === selected) || versions.value?.[0]
  useEffect(() => {
    if (profile) setForm(Object.fromEntries(profileFields.map(field => [field.key, profile[field.key]])) as ProfileInput)
  }, [profile])
  useEffect(() => {
    if (versions.value?.length && !selected) { setTab('icp'); setSelected(versions.value[0].id) }
  }, [versions.value, selected])
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy('profile'); setError(''); setNotice('')
    try {
      const result = await request<Profile>(isNew ? '/profiles' : `/profiles/${profileId}`, isNew ? 'POST' : 'PATCH',
        { ...form, website: form.website || null })
      if (isNew) location.hash = `profile/${result.id}`
      else { profiles.setValue((profiles.value || []).map(item => item.id === result.id ? result : item)); setNotice('Profile saved.') }
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  async function generate(assisted: boolean) {
    setBusy('generate'); setError(''); setNotice('')
    try {
      const result = await request<ICP>(`/profiles/${profileId}/icps`, 'POST', { assisted, model: assisted ? model || null : null })
      versions.setValue([result, ...(versions.value || [])]); setSelected(result.id); setTab('icp')
      setNotice(assisted ? 'AI draft created.' : 'Local draft created.')
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  return <>
    <a className="back-link" href="#profiles"><ArrowLeft size={15} /> Business profiles</a>
    <Heading title={isNew ? 'New business profile' : profile?.name || 'Business profile'}
      description={isNew ? 'Add verified information about your company and target customers.' : 'Manage company details and version the ideal customer profile.'}
    >{icp?.approved_at && <a className="button primary" href={`#draft?audience=${encodeURIComponent(icp.id)}`}>Create campaign <ArrowRight size={16} /></a>}</Heading>
    <ErrorBanner message={error || profiles.error || versions.error} />
    {notice && <div className="notice" role="status"><Check size={16} />{notice}</div>}
    {!isNew && profiles.loading && !profile ? <Loading /> : !isNew && !profile ? <Panel><Empty title="Profile unavailable"
      description="Return to the business profile list to choose an existing profile." /></Panel> : <>
      {!isNew && <div className="tabs" aria-label="Profile sections">
        <button className={tab === 'profile' ? 'selected' : ''} onClick={() => setTab('profile')}><Building2 size={16} /> Business details</button>
        <button className={tab === 'icp' ? 'selected' : ''} onClick={() => setTab('icp')}><FileText size={16} /> Ideal customer profile</button>
      </div>}
      {tab === 'profile' ? <Panel title="Business details" actions={<Badge tone="green">User-provided</Badge>}>
        <form className="form-body" onSubmit={event => void save(event)}><div className="form-grid">
          {profileFields.map(field => <Field key={field.key} label={field.label}>
            {field.type === 'area' ? <textarea required={field.required} rows={3} maxLength={1800} placeholder={field.placeholder}
              value={form[field.key] || ''} onChange={event => setForm({ ...form, [field.key]: event.target.value })} />
              : <input type={field.type || 'text'} placeholder={field.placeholder} required={field.required} maxLength={field.key === 'name' ? 160 : 1800}
                value={form[field.key] || ''} onChange={event => setForm({ ...form, [field.key]: event.target.value })} />}
          </Field>)}</div>
          <div className="form-actions">{!isNew && <button type="button" className="button secondary" disabled={Boolean(busy)}
            onClick={() => { setTab('icp'); if (!icp) void generate(modelAvailable) }}><Sparkles size={16} /> {icp ? 'Review ICP' : 'Generate ICP'}</button>}
            <button type="submit" className="button primary" disabled={Boolean(busy)}>{busy === 'profile' ? 'Saving…' : 'Save profile'}</button></div>
        </form>
      </Panel> : <>
        <Panel title="ICP versions" description="Review the criteria and assumptions before approval."
          actions={<div className="heading-actions"><button className="button secondary compact" disabled={Boolean(busy)}
            onClick={() => void generate(false)}>Generate local draft</button>{modelAvailable &&
            <button className="button primary compact" disabled={Boolean(busy)} onClick={() => void generate(true)}><Sparkles size={15} /> Generate with AI</button>}</div>}>
          {modelAvailable && <div className="form-body"><ModelSelect value={model} onChange={setModel} available /></div>}
          {versions.value?.length ? <div className="version-strip">
            {versions.value.map(version => <button key={version.id} onClick={() => setSelected(version.id)}
              className={icp?.id === version.id ? 'version selected' : 'version'}>Version {version.version} <StateBadge state={version.approved_at ? 'Approved' : 'Draft'} /></button>)}
          </div> : <Empty title={busy === 'generate' ? 'Generating ICP…' : 'Create an ICP draft'} description="Use your saved business profile to propose initial criteria." />}
        </Panel>
        {icp && <ICPForm key={icp.id} icp={icp} update={result => {
          versions.setValue((versions.value || []).map(item => item.id === result.id ? result : item))
        }} refresh={() => setRevision(value => value + 1)} />}
      </>}
    </>}
  </>
}
