import type { CampaignInput, ICP } from '../../shared/api/types'
import { Field, Panel } from '../../shared/ui/layout'

export const durationUnits = { minutes: 60, seconds: 1 }
export type DurationUnit = keyof typeof durationUnits

export function ResearchLimits({ form, setForm, icp, duration, setDuration, durationUnit, setDurationUnit }: {
  form: CampaignInput
  setForm: (form: CampaignInput) => void
  icp: ICP | undefined
  duration: string
  setDuration: (duration: string) => void
  durationUnit: DurationUnit
  setDurationUnit: (unit: DurationUnit) => void
}) {
  const numbers = [
    { key: 'target_count', label: 'Target qualified leads', min: 1, max: 100, step: 1, example: '5' },
    { key: 'minimum_score', label: 'Minimum fit score', min: 0, max: 100, step: 1, example: '70' },
    { key: 'max_iterations', label: 'Maximum iterations', min: 1, max: 100, step: 1, example: '10' },
    { key: 'budget_usd', label: 'Research budget (USD)', min: 0, max: 25, step: 'any', example: '0.05' },
  ] as const
  return <Panel title="Research limits"><div className="form-body">
    <div className="form-grid limits-grid">{numbers.map(({ key, label, min, max, step, example }) =>
      <Field key={key} label={label}><input type="number" required min={min} max={max} step={step} placeholder={example}
        value={Number.isNaN(form[key]) ? '' : form[key]} onChange={event => setForm({ ...form, [key]: event.target.valueAsNumber })} /></Field>)}
      <div className="duration-fields">
        <Field label="Maximum duration"><input type="number" required value={duration} placeholder={durationUnit === 'minutes' ? '2' : '120'}
          min={15 / durationUnits[durationUnit]} max={1800 / durationUnits[durationUnit]}
          step={durationUnit === 'seconds' ? 1 : 'any'} onChange={event => setDuration(event.target.value)} /></Field>
        <Field label="Duration unit"><select value={durationUnit} onChange={event => {
          const unit = event.target.value as DurationUnit
          if (duration) setDuration(String(Number((Math.round(Number(duration) * durationUnits[durationUnit]) /
            durationUnits[unit]).toFixed(6))))
          setDurationUnit(unit)
        }}><option value="minutes">Minutes</option><option value="seconds">Seconds</option></select></Field>
      </div>
    </div>
    {icp && <details className="weights"><summary>Campaign qualification weights</summary>
      <div className="form-grid limits-grid">{icp.data.criteria.map(criterion =>
        <Field key={criterion.key} label={criterion.label}>
          <input type="number" min={criterion.required ? 1 : 0} max={100} value={form.weights[criterion.key] ?? criterion.weight}
            onChange={event => setForm({ ...form, weights: { ...form.weights, [criterion.key]: Number(event.target.value) } })} />
        </Field>)}</div>
    </details>}
  </div></Panel>
}
