import { CampaignTable } from './CampaignTable'
import { ErrorBanner, Heading, Loading, Panel } from '../../shared/ui/layout'
import { ListFilter, Plus } from 'lucide-react'
import { useCampaigns } from './useCampaigns'
import { useState } from 'react'

export function CampaignList() {
  const data = useCampaigns()
  const [filter, setFilter] = useState('all')
  const items = data.value || []
  const filtered = items.filter(item => filter === 'all' || item.state === filter)
  const states = [...new Set(items.map(item => item.state))]

  return <>
    <Heading title="Campaigns" description="Create, monitor, and review prospect research campaigns.">
      <a className="button primary" href="#draft"><Plus size={17} /> New campaign</a>
    </Heading>
    <Panel title="Campaign history" actions={<label className="inline-filter"><ListFilter size={16} /><span className="sr-only">Filter by status</span>
      <select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All statuses</option>
        {filter !== 'all' && !states.some(state => state === filter) && <option>{filter}</option>}
        {states.map(state => <option key={state}>{state}</option>)}</select></label>}>
      <ErrorBanner message={data.error} />
      {data.loading && !data.value ? <Loading /> : <CampaignTable items={filtered} filtered={filter !== 'all'} />}
    </Panel>
    {items.length > 0 && <div className="overview-footer">{filtered.length} campaigns</div>}
  </>
}
