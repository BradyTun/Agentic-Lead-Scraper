export async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`/api${url}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = data?.detail
    const validation = Array.isArray(detail) ? detail.map(item => `${item.loc?.slice(1).join(' ') || 'Input'}: ${item.msg}`).join(' · ') : null
    throw new Error(typeof detail === 'string' ? detail : validation || 'The request could not be completed.')
  }
  return data as T
}
