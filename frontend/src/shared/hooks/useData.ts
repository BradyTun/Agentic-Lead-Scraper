import { request } from '../api/request'
import { useEffect, useState } from 'react'

export function useData<T>(path: string | null, revision = 0) {
  const [value, setValue] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(Boolean(path))
  useEffect(() => {
    if (!path) return
    let current = true
    setLoading(true)
    setError('')
    request<T>(path).then(data => { if (current) setValue(data) })
      .catch(problem => { if (current) setError(problem.message) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [path, revision])
  return { value, error, loading, setValue }
}
