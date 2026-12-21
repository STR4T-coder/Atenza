import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { centavos, sumCentavos } from '../lib/finance'
import { supabase } from '../lib/supabase'
import { grid2, input } from '../lib/ui'

type Period = {
  id: string; term: 'first' | 'second' | 'summer'; year_start: number; starts: string; ends: string
  regular: boolean; opened: boolean; enrolled: boolean
}
type Charge = {
  id: string; period_id: string; title: string; cents: number; deadline: string | null
  kind: 'membership' | 'required' | 'voluntary'; effective_on: string
}
type Campaign = Charge & {
  state: 'pending' | 'approved' | 'declined' | 'cancelled'; audience: 'participants' | 'everyone'; issued: number
}
type Summary = {
  periods: Period[]; campaigns: Campaign[]; mine: Charge[]; events: { id: string; title: string; date: string }[]
  finance: boolean; organizer: boolean; today: string
}
type Action = 'open' | 'propose' | 'approve' | 'decline' | 'sync'
const terms = { first: 'First semester', second: 'Second semester', summer: 'Summer' }
const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })
const money = (cents: number) => currency.format(cents / 100)
const label = (p: Period) => `${terms[p.term]} · ${p.year_start}–${p.year_start + 1}`
const date = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-PH', {dateStyle:'medium'})
const total = (entries: Charge[]) => sumCentavos(entries.map(c => c.kind === 'voluntary' ? 0 : c.cents))

async function load(org: number) {
  const {data,error} = await supabase.rpc('finance_assessments', {p_org: org,p_action:'summary',p_data:{}}).returns<Summary>()
  if (error || !data || !('periods' in data)) { throw new Error('Unable to load finance. Check your connection and organization access, then refresh.') }
  return data
}

export default function FinancePage() {
  const {profile} = useAuth()
  return profile ? <Finance key={`${profile.org_id}:${profile.id}`} org={profile.org_id} /> : null
}

function Finance({org}: {org:number}) {
  const [data,setData] = useState<Summary>()
  const [selected,setSelected] = useState('')
  const [busy,setBusy] = useState(true)
  const [message,setMessage] = useState('')
  const [error,setError] = useState('')
  useEffect(() => {
    let active = true
    load(org).then(result => { if (active) { setData(result) } })
      .catch((error_: unknown) => { if (active) { setError(error_ instanceof Error ? error_.message : 'Refresh to try again.') } })
      .finally(() => { if (active) { setBusy(false) } })
    return () => { active = false }
  }, [org])

  const period = data?.periods.find(p => p.id === selected)
    ?? data?.periods.find(p => p.starts <= data.today && p.ends >= data.today)
    ?? data?.periods[0]
  const mine = data?.mine.filter(c => c.period_id === period?.id) ?? []
  const campaigns = data?.campaigns.filter(c => c.period_id === period?.id) ?? []
  const events = data?.events.filter(e => period && e.date >= period.starts && e.date <= period.ends) ?? []

  async function submit(action: Action, campaign?: Campaign, form?: HTMLFormElement) {
    if (!period || busy) { return }
    setError('')
    setMessage('')
    const payload: Record<string,string | number | undefined> = {period:period.id,campaign:campaign?.id}
    if (form) {
      const fields = new FormData(form)
      for (const key of ['event','kind','audience','deadline']) { payload[key] = String(fields.get(key)) }
      const amount = String(fields.get('amount'))
      if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(amount) || centavos(amount) < 1 || centavos(amount) > 2_147_483_647) {
        setError('Enter ₱0.01 to ₱21,474,836.47 with at most two decimal places.')
        return
      }
      payload.cents = centavos(amount)
    }
    if (action === 'open' && !window.confirm(`Open clearance for ${label(period)}? Each eligible student will be charged ₱50 once.`)) { return }
    if (campaign && !window.confirm(`${action === 'sync' ? 'Check for newly eligible students for' : action === 'approve' ? 'Approve' : 'Decline'} ${campaign.title} (${money(campaign.cents)}, ${campaign.kind})?`)) { return }
    setBusy(true)
    let saved = false
    try {
      const result = await supabase.rpc('finance_assessments',{p_org:org,p_action:action,p_data:payload}).returns<{issued:number}>()
      if (result.error || !result.data || !('issued' in result.data)) {
        if (result.error?.code === '23505') { throw new Error('This collection already exists. Refresh to see it.') }
        throw new Error(result.error?.code === 'P0001' ? result.error.message : 'Could not confirm the change. Refresh before trying again.')
      }
      saved = true
      form?.reset()
      setData(await load(org))
      setMessage(action === 'propose' ? 'Proposal submitted for finance approval.' : action === 'decline' ? 'Proposal declined.' :
        campaign?.kind === 'voluntary' ? 'Voluntary contribution approved. No charges issued.' : `New charges issued: ${result.data.issued}.`)
    } catch (error_) {
      setError(saved ? 'Saved. Refresh to see the latest charges.' : error_ instanceof Error ? error_.message : 'Refresh to check the latest changes.')
    } finally { setBusy(false) }
  }

  return <div className="dashboard-container">
    <section className="dashboard-header">
      <div><h1>Finance</h1><p>Membership fees and event contributions</p></div>
      <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => window.location.reload()}>Refresh</button>
    </section>
    <div role="status">{busy ? 'Updating finance…' : message}</div>
    {error && <p role="alert">{error}</p>}
    {data && !period && <p>No semesters available. Ask your administrator to check enrollment.</p>}
    {data && period && <>
      <section className="admin-section">
        <div className="section-header"><h2>My charges</h2>
          <label>Semester <select disabled={busy} value={period.id} onChange={e => { setSelected(e.target.value); setMessage(''); setError('') }}>
            {data.periods.map(p => <option key={p.id} value={p.id}>{label(p)}</option>)}
          </select></label>
        </div>
        <p className="small muted">{date(period.starts)} – {date(period.ends)}</p>
        <div className="flex flex-wrap items-baseline justify-between gap-2"><strong>Required this semester</strong><strong className="text-2xl tabular-nums">{money(total(mine))}</strong></div>
        {mine.filter(c => c.kind !== 'voluntary').map(c => <p key={c.id} className="flex flex-wrap justify-between gap-2"><span>{c.title} {c.deadline && <small>· Due {date(c.deadline)}</small>}</span><span>{money(c.cents)}</span></p>)}
        {period.enrolled && period.regular && !period.opened && <p>Upcoming: ₱50 membership fee at clearance.</p>}
        {mine.filter(c => c.kind === 'voluntary').map(c => <p key={c.id}>{c.title} · {money(c.cents)} suggested · Voluntary, excluded from charges</p>)}
        {data.periods.length > 1 && <p>Required across all semesters: <strong>{money(total(data.mine))}</strong></p>}
        <p className="small muted">Charges only. Payments are not yet recorded here. <Link to="/sanctions">View sanctions separately</Link>.</p>
      </section>
      {data.finance && period.regular && <section className="admin-section">
        <h2>Semester clearance</h2>
        {period.opened ? <p>Membership collection is open.</p> : <>
          <p>Open at semester end to issue the ₱50 membership fee to eligible students.</p>
          <button type="button" className="btn btn-primary" disabled={busy || period.starts > data.today} onClick={() => void submit('open')}>Open clearance</button>
        </>}
      </section>}
      {data.organizer && <section className="admin-section">
        <h2>Propose an event contribution</h2>
        <p className="small muted">Events are free by default. A finance officer must approve each proposal.</p>
        {!events.length ? <p>No available events for this semester. <Link to="/events">Manage events</Link></p> :
          <form key={period.id} onSubmit={e => { e.preventDefault(); void submit('propose',undefined,e.currentTarget) }}>
            <fieldset className="m-0 grid min-w-0 gap-3 border-none p-0" disabled={busy}>
              <label>Event<select className={input} required name="event" defaultValue=""><option value="">Choose an event</option>{events.map(e => <option key={e.id} value={e.id}>{e.title} · {date(e.date)}</option>)}</select></label>
              <div className={grid2}>
                <label>Contribution<select className={input} name="kind"><option value="required">Required</option><option value="voluntary">Voluntary</option></select></label>
                <label>Applies to<select className={input} name="audience"><option value="everyone">All enrolled on event date</option><option value="participants">Participants with attendance scans</option></select></label>
                <label>Amount (₱)<input className={input} name="amount" required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" maxLength={11} title="Use pesos with up to two decimal places" /></label>
                <label>Deadline<input className={input} name="deadline" required type="date" min={data.today} /></label>
              </div>
              <button type="submit" className="btn btn-primary">Submit for approval</button>
            </fieldset>
          </form>}
      </section>}
      {(data.finance || data.organizer) && <section className="admin-section">
        <h2>Semester collections</h2>
        {!campaigns.length && <p>No collections proposed yet.</p>}
        {campaigns.map(c => <article key={c.id} className="border-x-0 border-t-0 border-b border-solid border-line py-3">
          <div className="flex flex-wrap justify-between gap-2"><strong>{c.title} · {money(c.cents)}</strong><span className="capitalize">{c.state}</span></div>
          <p>{c.kind === 'voluntary' ? 'Voluntary' : 'Required'} · {c.audience === 'everyone' ? 'All enrolled' : 'Participants only'} · {date(c.effective_on)}{c.deadline && ` · Due ${date(c.deadline)}`}</p>
          {data.finance && c.state === 'pending' && <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submit('approve',c)}>Approve</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void submit('decline',c)}>Decline</button>
          </div>}
          {c.state === 'approved' && c.kind !== 'voluntary' && <>
            <p>{c.issued} charges issued</p>
            {data.finance && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void submit('sync',c)}>Check new enrollments and scans</button>}
          </>}
        </article>)}
      </section>}
    </>}
  </div>
}
