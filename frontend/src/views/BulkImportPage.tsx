import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { canAccessAdminPanel } from '../lib/types'
import { supabase } from '../lib/supabase'
import { card, cardTitle, btnPrimary, flash, flashError, flashSuccess, muted, pageTitle, textarea, fieldLabel, formRow } from '../lib/ui'

export default function BulkImportPage() {
  const { profile, roles } = useAuth()
  const allowed = canAccessAdminPanel(profile, roles)
  const [jsonText, setJsonText] = useState('[]')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (!allowed) {
    return <div className={card}><h2 className={cardTitle}>Admin only</h2><p className={muted}>Bulk import is restricted to admins.</p></div>
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null); setNotice(null)
    let rows: unknown
    try { rows = JSON.parse(jsonText) } catch { setError('Invalid JSON'); return }
    if (!Array.isArray(rows)) { setError('JSON must be an array of rows'); return }
    setLoading(true)
    const { data, error: err } = await supabase.rpc('bulk_import_profiles', { p_rows: rows })
    setLoading(false)
    if (err) setError(err.message)
    else setNotice(`Imported. ${JSON.stringify(data)}`)
  }

  return (
    <>
      <h1 className={pageTitle}>Bulk import profiles</h1>
      {error && <div className={`${flash} ${flashError}`} role="alert">{error}</div>}
      {notice && <div className={`${flash} ${flashSuccess}`} role="status" aria-live="polite">{notice}</div>}
      <div className={card}>
        <h2 className={cardTitle}>Paste profile rows as JSON</h2>
        <form onSubmit={submit}>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="bulk-json">Rows (JSON array)</label>
            <textarea id="bulk-json" className={textarea} rows={12} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
          </div>
          <button className={btnPrimary} type="submit" disabled={loading}>{loading ? 'Importing…' : 'Import'}</button>
        </form>
        <p className={muted}>Each row needs student_id, last_name, first_name, section, year_level (and optional fields).</p>
      </div>
    </>
  )
}
