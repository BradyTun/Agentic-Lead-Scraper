import type { ModelCatalog } from '../../shared/api/types'
import { Badge } from '../../shared/ui/badges'
import { Check, Search } from 'lucide-react'
import { Empty, ErrorBanner, Heading, Loading, Panel } from '../../shared/ui/layout'
import { currency } from '../../shared/format'
import { request } from '../../shared/api/request'
import { useData } from '../../shared/hooks/useData'
import { useState } from 'react'

export function ModelsView({ onSaved }: { onSaved: () => void }) {
  const data = useData<ModelCatalog>('/models')
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const catalog = data.value
  const current = catalog?.default_model
  const models = catalog?.models.filter(item => item.model.toLowerCase().includes(query.trim().toLowerCase())) || []

  async function setDefault(model: string) {
    if (!catalog) return
    setSaving(model); setError(''); setNotice('')
    try {
      const result = await request<{ default_model: string }>('/models/default', 'PUT', { model })
      data.setValue({ ...catalog, default_model: result.default_model })
      setNotice(`${result.default_model} is now the workspace default.`)
      onSaved()
    } catch (problem) { setError((problem as Error).message) }
    finally { setSaving('') }
  }

  return <>
    <Heading title="AI Models" description="Compare model prices and choose the workspace default for campaigns and AI-generated profiles." />
    <Panel title="Model catalog" description={current ? `Workspace default · ${current}` : undefined}
      actions={<label className="search-box"><Search size={17} /><span className="sr-only">Search AI models</span>
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search models" /></label>}>
      <ErrorBanner message={error || data.error} />
      {notice && <p className="notice" role="status"><Check size={16} />{notice}</p>}
      {data.loading && !catalog ? <Loading /> : !models.length
        ? <Empty title="No models found" description={query ? 'Try a different model name.' : 'The model catalog is unavailable.'} />
        : <div className="table-wrap"><table className="lead-table">
          <thead><tr><th>Model</th><th className="number-cell">Input / 1M tokens</th>
            <th className="number-cell">Output / 1M tokens</th><th><span className="sr-only">Default choice</span></th></tr></thead>
          <tbody>{models.map(model => <tr key={model.model}><th scope="row">{model.model}</th>
            <td className="number-cell">{currency(Number(model.input), 8)}</td>
            <td className="number-cell">{currency(Number(model.output), 8)}</td>
            <td>{current === model.model ? <Badge tone="green">Default</Badge>
              : <button className="button secondary compact" disabled={Boolean(saving)} onClick={() => void setDefault(model.model)}>
                {saving === model.model ? 'Saving…' : 'Set as default'}</button>}</td>
          </tr>)}</tbody>
        </table></div>}
    </Panel>
  </>
}
