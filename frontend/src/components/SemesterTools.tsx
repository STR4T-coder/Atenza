import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { UserProfile } from '../lib/types'

const terms = { first: 'First semester', second: 'Second semester', summer: 'Summer' }
type Semester = { id: string; year_start: number; term: keyof typeof terms; starts: string; ends: string; enrolled: number }
type Entry = { student: number; enrolled: string; last_day: string }

export default function SemesterTools({ users }: { users: UserProfile[] }) {
  const { profile } = useAuth()
  if (!profile?.org_id || profile.is_admin !== 1) { return null }
  return <Manager key={`${profile.org_id}:${profile.id}`} org={profile.org_id} users={users} />
}

function Manager({ org, users }: { org: number; users: UserProfile[] }) {
  const [periods, setPeriods] = useState<Semester[]>()
  const [selected, setSelected] = useState('')
  const [roster, setRoster] = useState<Entry[]>([])
  const [student, setStudent] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const period = periods?.find(item => item.id === selected)
  const entry = roster.find(item => String(item.student) === student)

  type Results = { list: Semester[]; roster: Entry[]; create: string; enroll: number }
  async function request<K extends keyof Results>(action: K, data: object = {}) {
    const result = await supabase.rpc('finance_semesters', { p_org: org, p_action: action, p_data: data }).returns<Results[K]>()
    if (result.error) {
      if (result.error.code === '23505') { throw new Error('This semester already exists.') }
      if (result.error.code === '23514') { throw new Error('Check the academic year and dates.') }
      throw new Error(result.error.code === 'P0001' ? result.error.message : 'Unable to access semesters. Check your connection and admin access.')
    }
    return result.data
  }

  async function run(action: 'list' | 'create' | 'roster' | 'enroll', id = '', form?: HTMLFormElement) {
    if (busy) { return }
    setBusy(true)
    setNotice('')
    let saved = false
    try {
      if (form) {
        const data = Object.fromEntries(new FormData(form))
        const result = await request(action, { ...data, period: id })
        saved = true
        if (typeof result === 'string') { id = result }
      }
      const list = await request('list')
      if (!Array.isArray(list)) { throw new Error('Invalid semester list. Refresh to try again.') }
      const next = id || list[0]?.id || ''
      const rows = next ? await request('roster', { period: next }) : []
      if (!Array.isArray(rows)) { throw new Error('Invalid roster. Refresh to try again.') }
      setPeriods(list)
      setRoster(rows)
      setSelected(next)
      setStudent('')
      if (saved) {
        form?.reset()
        setNotice(action === 'create' ? 'Semester created.' : 'Enrollment saved.')
      }
    } catch (error) {
      setNotice(saved ? 'Saved. Refresh to load the latest roster.' : error instanceof Error ? error.message : 'Unable to load semesters.')
    } finally { setBusy(false) }
  }

  return <details className="admin-section" onToggle={event => {
    if (event.currentTarget.open && !periods) { void run('list') }
  }}>
    <summary className="cursor-pointer font-semibold">Semesters and enrollment</summary>
    <p className="small muted">Use official enrollment dates. Saving a semester or student creates no charges.</p>
    <p role="status">{busy ? 'Updating semesters…' : notice}</p>
    <fieldset disabled={busy} className="m-0 grid min-w-0 gap-4 border-none p-0">
      <div className="flex flex-wrap items-center gap-3">
        {periods?.length ? <label>Academic period <select value={selected} onChange={e => void run('roster', e.target.value)}>
          {periods.map(p => <option key={p.id} value={p.id}>{terms[p.term]} · {p.year_start}–{p.year_start+1}</option>)}
        </select></label> : periods && 'No semesters yet.'}
        <button type="button" className="btn btn-ghost" onClick={() => void run('list',selected)}>Refresh</button>
      </div>
      {period && <>
        <strong>{period.starts} – {period.ends} · {period.enrolled} enrolled</strong>
        <form className="grid items-end gap-3 md:grid-cols-2" onSubmit={e => { e.preventDefault(); void run('enroll', selected, e.currentTarget) }}>
          <label className="grid min-w-0 gap-1">Student
            <select required className="min-w-0" name="student" value={student} onChange={e => setStudent(e.target.value)}>
              <option value="">Choose a student</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.student_id} · {u.last_name}, {u.first_name}{roster.some(r => r.student === u.id) ? ' (enrolled)' : ''}</option>)}
            </select>
          </label>
          <div key={`${selected}:${student}`} className="contents">
            <label className="grid gap-1">Enrolled from<input name="starts" type="date" required min={period.starts} max={period.ends} defaultValue={entry?.enrolled ?? period.starts} /></label>
            <label className="grid gap-1">Last enrolled day<input name="ends" type="date" required min={period.starts} max={period.ends} defaultValue={entry?.last_day ?? period.ends} /></label>
          </div>
          <button type="submit" className="btn btn-primary">{entry ? 'Update enrollment' : 'Enroll student'}</button>
        </form>
      </>}
      {periods && <details open={!periods.length}>
        <summary className="cursor-pointer font-semibold">New semester</summary>
        <form className="mt-3 grid items-end gap-3 md:grid-cols-2" onSubmit={e => { e.preventDefault(); void run('create', '', e.currentTarget) }}>
          <label className="grid gap-1">Academic year starts in<input type="number" name="year_start" required min="1900" max="9998" placeholder="2026" /></label>
          <label className="grid gap-1">Term<select name="term">{Object.entries(terms).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="grid gap-1">Start date<input type="date" name="starts" required /></label>
          <label className="grid gap-1">End date<input type="date" name="ends" required /></label>
          <button type="submit" className="btn btn-primary">Create semester</button>
        </form>
      </details>}
    </fieldset>
  </details>
}
