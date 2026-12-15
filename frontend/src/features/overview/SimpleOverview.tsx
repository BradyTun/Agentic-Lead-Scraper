import type { ICP, Profile } from '../../shared/api/types'
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Building2, Globe, Radar, Target, Users, Utensils } from 'lucide-react'
import { CampaignTable } from '../campaigns/CampaignTable'
import { ErrorBanner, Loading, Panel } from '../../shared/ui/layout'
import { currency } from '../../shared/format'
import { request } from '../../shared/api/request'
import { useCampaigns } from '../campaigns/useCampaigns'
import { useState } from 'react'

export function SimpleOverview({ campaigns }: { campaigns: ReturnType<typeof useCampaigns> }) {
  const live = (campaigns.value || []).filter(campaign => campaign.mode === 'live')
  const items = (campaigns.value || []).filter(campaign => campaign.mode === 'live' || campaign.demo)
  const qualified = live.reduce((sum, item) => sum + item.qualified, 0)
  const engaged = live.filter(item => ['Running', 'Planning'].includes(item.state)).length
  const spent = live.reduce((sum, item) => sum + (item.usage?.charged_usd || 0), 0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function demo(scenario: string) {
    setBusy(scenario); setError('')
    try {
      const created = await request<{ profile: Profile; icp: ICP }>(`/examples/${scenario}`, 'POST')
      location.hash = `profile/${created.profile.id}`
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  return <>
    <section className="profile-card" aria-labelledby="profile-card-title">
      <span className="profile-card-icon"><Building2 size={21} /></span>
      <div><h2 id="profile-card-title">Business profile</h2>
        <p>Set the industries, locations, and criteria your campaigns use to qualify leads.</p></div>
      <a className="button secondary" href="#profiles">Open business profiles <ArrowRight size={16} /></a>
    </section>
    <div className="metrics" aria-label="Campaign totals">
      {[{ label: 'Campaigns', value: items.length, icon: Radar, tone: 'purple', detail: 'All campaigns' },
        { label: 'Active runs', value: engaged, icon: Activity, tone: 'blue', detail: 'Planning or running' },
        { label: 'Qualified leads', value: qualified, icon: Target, tone: 'green', detail: 'Live campaigns' },
        { label: 'Research spend', value: currency(spent, 4), icon: ArrowDownRight, tone: 'amber', detail: 'Provider-reported charges' }]
        .map(({ label, value, icon: Icon, tone, detail }) => <div className="metric" key={label}>
          <div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}><Icon size={17} /></span></div>
          <strong>{campaigns.value ? value : '—'}</strong><small>{detail}</small>
        </div>)}
    </div>
    <div className="overview-grid">
      <Panel title="Recent campaigns"
        actions={<a href="#campaigns" className="text-link">View all <ArrowRight size={15} /></a>}>
        <ErrorBanner message={campaigns.error} />
        {campaigns.loading && !campaigns.value ? <Loading /> : <CampaignTable items={items.slice(0, 5)} />}
      </Panel>
      <Panel title="Try a demo" description="Load a sample profile.">
        <ErrorBanner message={error} />
        <div className="demo-options">
          {[{ id: 'pos', name: 'Restaurant POS', detail: 'Local food businesses', icon: Utensils, tone: 'purple' },
            { id: 'hr', name: 'Enterprise HR', detail: 'Midsize and large employers', icon: Users, tone: 'blue' },
            { id: 'museum', name: 'Yangon museums', detail: 'Public directory data', icon: Globe, tone: 'green' }]
            .map(({ id, name, detail, icon: Icon, tone }) => <button className="demo-option" key={id}
              onClick={() => void demo(id)} disabled={Boolean(busy)}>
              <span className={`demo-icon ${tone}`}><Icon size={18} /></span>
              <span><strong>{name}</strong><small>{busy === id ? 'Loading…' : detail}</small></span><ArrowUpRight size={15} />
            </button>)}
        </div>
      </Panel>
    </div>
  </>
}
