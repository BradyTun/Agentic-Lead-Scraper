import { ArrowLeft, ArrowRight, Building2, Check, FileText, Plus, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ModelSelect } from './CampaignViews'
import { date, request, SOURCE_LABEL } from './api'
import type { ICP, ICPData, Profile, ProfileInput } from './api'
import { Badge, Empty, ErrorBanner, Field, Heading, Loading, Panel, StateBadge, useData } from './ui'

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

export function ProfileView({ profileId, modelAvailable }: { profileId: string; modelAvailable: boolean }) {
  if (!profileId) return <Profiles />
  return <ProfileEditor profileId={profileId} modelAvailable={modelAvailable} />
}

function Profiles() {
  const data = useData<Profile[]>('/profiles')
  return <>
    <Heading title="Business profiles" description="Describe what you sell and approve a customer profile before launching research.">
      <a className="button primary" href="#profile/new"><Plus size={17} /> New business profile</a>
    </Heading>
    <Panel title="Your business profiles"><ErrorBanner message={data.error} />
      {data.loading ? <Loading /> : !data.value?.length ? <Empty title="No business profiles" description="Add your business details to generate an ideal customer profile.">
        <a className="button secondary compact" href="#profile/new">Create a profile <ArrowRight size={15} /></a></Empty> :
        <div className="profile-list">{data.value.map(profile => <a href={`#profile/${profile.id}`} key={profile.id} className="profile-list-row">
          <span className="table-icon"><Building2 size={19} /></span><span><strong>{profile.name}</strong><small>{profile.industry || 'Business profile'} · Updated {date(profile.updated_at)}</small></span><ArrowRight size={17} />
        </a>)}</div>}
    </Panel>
  </>
}

function ProfileEditor({ profileId, modelAvailable }: { profileId: string; modelAvailable: boolean }) {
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

function ICPForm({ icp, update, refresh }: { icp: ICP; update: (result: ICP) => void; refresh: () => void }) {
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
