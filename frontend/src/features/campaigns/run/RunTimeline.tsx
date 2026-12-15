import type { RunEvent } from '../../../shared/api/types'
import { Activity, Database, ListChecks, Radio, Search } from 'lucide-react'
import { Empty, Panel } from '../../../shared/ui/layout'
import { renderEvent } from './renderEvent'
import { useState } from 'react'

export function RunTimeline({ items }: { items: RunEvent[] }) {
  const [allEvents, setAllEvents] = useState(false)
  const events = items.filter(item => allEvents || !['usage', 'qualification'].includes(item.kind)).slice().reverse()
  return <Panel title="Research timeline" description="Search decisions, evidence collection, and campaign events."
    actions={<button className="button secondary compact" onClick={() => setAllEvents(value => !value)}><ListChecks size={15} />{allEvents ? 'Decision view' : 'All events'}</button>}>
    {events.length ? <ol className="timeline">{events.map(item => {
      const detail = renderEvent(item)
      const Icon = item.kind === 'decision' ? Search : item.kind === 'action_result' ? Database : item.kind.includes('source') ? Radio : Activity
      return <li key={item.id}><span className="timeline-icon"><Icon size={16} /></span>
        <div><strong>{detail.title}</strong>{detail.text && <p>{detail.text}</p>}</div>
        <time>{new Date(item.at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time></li>
    })}</ol> : <Empty title="Waiting for the worker" description="Decisions appear here as they are committed." />}
  </Panel>
}
