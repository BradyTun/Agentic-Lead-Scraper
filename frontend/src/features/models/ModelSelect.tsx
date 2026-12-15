import type { ModelCatalog } from '../../shared/api/types'
import { Field } from '../../shared/ui/layout'
import { useData } from '../../shared/hooks/useData'

export function ModelSelect({ value, onChange, available, defaultModel, local = false, platformOnly = false }: {
  value: string; onChange: (value: string) => void; available: boolean; defaultModel?: string; local?: boolean; platformOnly?: boolean
}) {
  const catalog = useData<ModelCatalog>('/models')
  const options = catalog.value?.models || []
  const selectedDefault = catalog.value?.default_model || defaultModel
  const selectedOutsideCatalog = value && value !== 'none' && !options.some(option => option.model === value)
  const hint = platformOnly ? 'The research model applies when a source for ranked leads is selected.' :
    available ? 'Rates are USD per million input and output tokens.' : 'An OpenRouter key is required to launch with a selected model.'
  return <Field label="Research model" hint={hint}>
    <select value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{available ? `Workspace default${selectedDefault ? ` · ${selectedDefault}` : ''}` : 'Automatic · Local rules until OpenRouter is configured'}</option>
      {local && <option value="none">Local rules · No model charges</option>}
      {selectedOutsideCatalog && <option value={value}>{value}</option>}
      {options.map(option => <option key={option.model} value={option.model}>
        {option.model} · {Number(option.input) === 0 && Number(option.output) === 0 ? 'Free' : `$${Number(option.input)} / $${Number(option.output)}`}
      </option>)}
    </select>
  </Field>
}
