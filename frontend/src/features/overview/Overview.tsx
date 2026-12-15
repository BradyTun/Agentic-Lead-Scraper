import { ErrorBanner, Heading, Loading } from '../../shared/ui/layout'
import { Plus } from 'lucide-react'
import { ProOverview } from './pro/ProOverview'
import { SimpleOverview } from './SimpleOverview'
import { useCampaigns } from '../campaigns/useCampaigns'
import { useEffect, useState } from 'react'

export type OverviewMode = 'simple' | 'pro'

export function Overview({ requestedMode }: { requestedMode: OverviewMode | null }) {
  const campaigns = useCampaigns()
  const [mode, setMode] = useState(() => requestedMode ?? (localStorage.getItem('bradys-scraper-overview') === 'simple' ? 'simple' : 'pro'))

  useEffect(() => { localStorage.setItem('bradys-scraper-overview', mode) }, [mode])

  function choose(next: OverviewMode) {
    if (requestedMode) location.hash = `overview?mode=${next}`
    else setMode(next)
  }

  return <>
    <Heading title="Overview" description={mode === 'pro'
      ? 'Monitor campaign activity, qualification, and research spend.'
      : 'Manage campaigns, review qualified leads, and track research spend.'}>
      <div className="overview-switch" role="group" aria-label="Overview mode">
        <button type="button" aria-pressed={mode === 'simple'} onClick={() => choose('simple')}>Simple mode</button>
        <button type="button" aria-pressed={mode === 'pro'} onClick={() => choose('pro')}>Pro mode</button>
      </div>
      <a className="button primary" href="#draft"><Plus size={17} /> New campaign</a>
    </Heading>
    {mode === 'simple' ? <SimpleOverview campaigns={campaigns} /> : <>
      <ErrorBanner message={campaigns.error} />
      {campaigns.value ? <ProOverview campaigns={campaigns.value} /> : campaigns.loading && <Loading />}
    </>}
  </>
}
