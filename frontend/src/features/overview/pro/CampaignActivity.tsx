import type { Campaign } from '../../../shared/api/types'
import { Panel } from '../../../shared/ui/layout'

const number = new Intl.NumberFormat()

const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
const dayNumber = new Intl.DateTimeFormat(undefined, { day: 'numeric' })

export function dateBuckets(length: number) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Array.from({ length }, (_, index) => {
    const start = new Date(today)
    start.setDate(today.getDate() - length + index + 1)
    const end = new Date(start)
    end.setDate(start.getDate() + 1)
    return { start: start.getTime() / 1000, end: end.getTime() / 1000, label: dayName.format(start) }
  })
}

export function CampaignActivity({ items, buckets, selectedDay, setSelectedDay }: {
  items: Campaign[]
  buckets: ReturnType<typeof dateBuckets>
  selectedDay: number | null
  setSelectedDay: (day: number) => void
}) {
  const days = buckets.map(day => ({
    ...day,
    count: items.filter(item => item.queued_at !== undefined && item.queued_at >= day.start && item.queued_at < day.end).length,
  }))
  const maxDay = Math.max(1, ...days.map(day => day.count))
  const selected = days.find(day => day.start === selectedDay) || days.filter(day => day.count).at(-1) || days[days.length - 1]
  return <Panel title="Campaign activity" description="Runs started each day">
    <div className="pro-activity">
      <div className="pro-activity-total" aria-live="polite">
        <strong>{number.format(selected.count)}</strong><span>{selected.label}</span>
      </div>
      <div className="pro-activity-chart" aria-label="Daily campaign starts"
        style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
        {days.map((day, index) => <button key={day.start} type="button" className="pro-day"
          aria-label={`${day.label}, ${day.count} ${day.count === 1 ? 'run' : 'runs'} started`}
          aria-pressed={day.start === selected.start} onClick={() => setSelectedDay(day.start)}>
          <span className="pro-day-track"><span className="pro-day-bar" style={{ height: `${100 * day.count / maxDay}%` }} /></span>
          <span className="pro-day-label">{days.length <= 7 || index === 0 || index === days.length - 1 || (index + 1) % Math.ceil(days.length / 6) === 0
            ? dayNumber.format(day.start * 1000) : ''}</span>
        </button>)}
      </div>
    </div>
  </Panel>
}
