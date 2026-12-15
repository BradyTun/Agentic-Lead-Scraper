import type { Disposition, LeadDetail } from '../../shared/api/types'
import { Badge, StateBadge } from '../../shared/ui/badges'
import { Building2, Check, FileSearch, MapPin, X } from 'lucide-react'
import { ErrorBanner, Field, Loading } from '../../shared/ui/layout'
import { LeadEvidence } from './LeadEvidence'
import { request } from '../../shared/api/request'
import { useData } from '../../shared/hooks/useData'
import { useEffect, useRef, useState } from 'react'

export function LeadSheet({ id, close, refresh }: { id: string; close: () => void; refresh: () => void }) {
  const [revision, setRevision] = useState(0)
  const data = useData<LeadDetail>(`/leads/${id}`, revision)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const lead = data.value
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  useEffect(() => { if (lead?.feedback?.note) setNote(lead.feedback.note) }, [lead?.feedback?.note])
  async function feedback(disposition: Disposition) {
    setBusy(disposition); setError('')
    try {
      await request(`/leads/${id}/feedback`, 'POST', { disposition, note })
      setRevision(value => value + 1); refresh()
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy('') }
  }
  return <dialog className="sheet" ref={dialog} aria-labelledby="lead-heading"
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => {
        if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) close()
      }}>
      <div className="sheet-head"><div><span className="subtle-label">Lead details</span><h2 id="lead-heading">{lead?.name || 'Lead evidence'}</h2></div>
        <button className="icon-button" aria-label="Close lead details" onClick={close} autoFocus><X size={21} /></button></div>
      <ErrorBanner message={error || data.error} />
      {!lead ? <Loading /> : <div className="sheet-body">
        <div className="campaign-badges"><StateBadge state={lead.status} /><Badge tone="purple">{lead.score}/100 fit</Badge>
          <Badge>{lead.coverage}% coverage</Badge><Badge>{lead.confidence} confidence</Badge></div>
        <p className="lead-explanation">{lead.result.explanation}</p>
        <div className="lead-meta"><span><MapPin size={15} />{lead.loc.join(', ') || 'Location unknown'}</span>
          <span><Building2 size={15} />{lead.branches} {lead.branches === 1 ? 'establishment' : 'establishments'}</span>
          <span><FileSearch size={15} />Research depth {lead.research_depth}</span></div>
        <LeadEvidence lead={lead} />
        <section className="lead-section"><h3>Operator feedback</h3>
          {lead.feedback && <div className="feedback-indicator"><StateBadge state={lead.feedback.disposition} /></div>}
          <Field label="Review note"><textarea rows={3} value={note} maxLength={1800} placeholder="What did you verify, and what still needs checking?"
            onChange={event => setNote(event.target.value)} /></Field>
          <div className="form-actions">
            <button className="button secondary compact" disabled={Boolean(busy)} onClick={() => void feedback(lead.feedback?.disposition || 'undecided')}>Save note</button>
            <button className="button danger compact" disabled={Boolean(busy)} onClick={() => void feedback('rejected')}><X size={15} /> Reject lead</button>
            <button className="button primary compact" disabled={Boolean(busy)} onClick={() => void feedback('accepted')}><Check size={15} /> Accept lead</button></div>
        </section>
      </div>}
  </dialog>
}
