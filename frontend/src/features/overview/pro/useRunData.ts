import { useData } from '../../../shared/hooks/useData'
import { useEffect, useState } from 'react'

export function useRunData<T>(path: string, active: boolean) {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => { if (!document.hidden) setRevision(value => value + 1) }, 4000)
    return () => window.clearInterval(id)
  }, [active])
  return useData<T>(path, revision * 2 + Number(active))
}
