import type { Profile } from '../../shared/api/types'
import { ArrowRight, Building2, Plus } from 'lucide-react'
import { Empty, ErrorBanner, Heading, Loading, Panel } from '../../shared/ui/layout'
import { ProfileEditor } from './ProfileEditor'
import { date } from '../../shared/format'
import { useData } from '../../shared/hooks/useData'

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
