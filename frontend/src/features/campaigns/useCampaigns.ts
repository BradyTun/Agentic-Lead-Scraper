import type { Campaign } from '../../shared/api/types'
import { useData } from '../../shared/hooks/useData'
import { useEffect, useState } from 'react'

export function useCampaigns() {
  const [revision, setRevision] = useState(0)
  const data = useData<Campaign[]>('/campaigns', revision)
  const active = Boolean(data.value?.some(item => item.state === 'Planning' || item.state === 'Running'))

  useEffect(() => {
    if (data.loading) return
    const refresh = () => {
      if (!document.hidden) setRevision(value => value + 1)
    }
    const timer = window.setTimeout(refresh, active ? 2000 : 5000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active, data.loading, revision])

  return data
}
