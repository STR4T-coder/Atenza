import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { canAccessAdminPanel } from '../lib/types'
import { supabase } from '../lib/supabase'
import { parseCsv } from '../lib/csv'

const TEMPLATE_ROWS = [
  'student_id,last_name,first_name,middle_initial,section,year_level,gender,date_of_birth,email,contact',
  '2402417,Marasigan,Juan,M,AI34,3rd Year,Male,2004-01-15,juan@example.com,09123456789',
  '2402418,Doe,Jane,A,AI34,3rd Year,Female,2004-03-22,jane@example.com,09987654321',
].join('\n')

export default function BulkImportPage() {
  const { profile, roles } = useAuth()
  const allowed = canAccessAdminPanel(profile, roles)
  const [rows, setRows] = useState<Record<string, string>[]>([])
  const [fileName, setFileName] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (!allowed) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">🔒</div>
        <p><strong>Admin only</strong><br />Bulk import is restricted to admins.</p>
      </div>
    )
  }

  function downloadTemplate() {
    const blob = new Blob([TEMPLATE_ROWS], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'DIGITS_Bulk_Template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null)
    setNotice(null)
    setRows([])
    const file = e.target.files?.[0]
    if (!file) {
      setFileName(null)
      return
    }
    setFileName(file.name)
    if (/\.xlsx?$/i.test(file.name)) {
      setError('Excel files must be exported to CSV first (File → Save As → CSV).')
      return
    }
    const text = await file.text()
    const parsed = parseCsv(text)
    if (parsed.length === 0) {
      setError('No rows found. Check the header row matches the template.')
      return
    }
    setRows(parsed)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (rows.length === 0) {
      setError('Choose a CSV file with at least one student row.')
      return
    }
    const missing = rows.findIndex((r) => !r.student_id || !r.last_name || !r.first_name || !r.section || !r.year_level || !r.gender)
    if (missing >= 0) {
      setError(`Row ${missing + 2} is missing a required column (student_id, last_name, first_name, section, year_level, gender).`)
      return
    }
    setLoading(true)
    const { data, error: err } = await supabase.rpc('bulk_import_profiles', { p_rows: rows })
    setLoading(false)
    if (err) {
      setError(err.message)
      return
    }
    setNotice(`Import complete. ${JSON.stringify(data)}`)
  }

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">Admin Tool</div>
          <h1>📥 Bulk Student Registration</h1>
          <p className="welcome-sub">Upload a CSV roster — duplicate-safe import</p>
        </div>
        <Link to="/admin" className="btn btn-ghost">← Admin</Link>
      </section>

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}
      {notice && <div className="flash-message flash-success" role="status">{notice}</div>}

      <section className="events-section">
        <h3 style={{ color: 'var(--maroon)', fontSize: 14, fontWeight: 800, marginBottom: 10 }}>Template &amp; Rules</h3>
        <p className="small muted" style={{ marginBottom: 10 }}>
          Columns required: <code>student_id</code> (7 digits), <code>last_name</code>, <code>first_name</code>,{' '}
          <code>section</code>, <code>year_level</code>, <code>gender</code>. Optional: <code>middle_initial</code>,{' '}
          <code>date_of_birth</code>, <code>email</code>, <code>contact</code>. Existing Student IDs are skipped.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <button type="button" className="btn btn-sm btn-primary" onClick={downloadTemplate}>
            ⬇ Download Template (.csv)
          </button>
          <Link to="/archive" className="btn btn-sm btn-ghost">Check Current Roster via Reports</Link>
        </div>
        <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', overflow: 'auto' }}>
          <table className="admin-table" style={{ minWidth: 520, fontSize: 12 }}>
            <thead>
              <tr>
                <th>student_id</th>
                <th>last_name</th>
                <th>first_name</th>
                <th>section</th>
                <th>year_level</th>
                <th>gender</th>
                <th>email</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>2402417</td><td>Marasigan</td><td>Juan</td><td>AI34</td><td>3rd Year</td><td>Male</td><td>juan@example.com</td></tr>
              <tr><td>2402418</td><td>Doe</td><td>Jane</td><td>AI34</td><td>3rd Year</td><td>Female</td><td>jane@example.com</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="events-section">
        <div className="section-header">
          <h2>Upload File</h2>
          <span className="badge badge-muted">{rows.length} rows</span>
        </div>
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-group">
            <label htmlFor="bulk-file">CSV File *</label>
            <input
              type="file"
              id="bulk-file"
              accept=".csv,text/csv"
              required
              onChange={(e) => void pickFile(e)}
              style={{ padding: 10, border: '1.5px dashed var(--border-2)', borderRadius: 10, background: 'var(--surface-2)', width: '100%' }}
            />
            <small>
              {fileName ? `Selected: ${fileName}` : 'Max ~2k rows per upload. Existing Student IDs are skipped.'}
            </small>
          </div>
          <button type="submit" className="btn btn-primary" disabled={loading || rows.length === 0}>
            {loading ? 'Importing…' : '📤 Import Students'}
          </button>
          <p className="small muted">
            Default password is the last name (lowercase); it is upgraded to the full-security hash the first time each
            student logs in.
          </p>
        </form>

        {rows.length > 0 && (
          <div className="table-responsive" style={{ marginTop: 14 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Student ID</th>
                  <th>Name</th>
                  <th>Section</th>
                  <th>Year</th>
                  <th>Email</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 25).map((r, i) => (
                  <tr key={`${r.student_id}-${i}`}>
                    <td>{i + 1}</td>
                    <td>{r.student_id}</td>
                    <td>{r.last_name}, {r.first_name}</td>
                    <td>{r.section}</td>
                    <td>{r.year_level}</td>
                    <td className="small muted">{r.email || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 25 && <p className="small muted" style={{ marginTop: 8 }}>Showing first 25 of {rows.length} rows.</p>}
          </div>
        )}
      </section>

      <section className="events-section">
        <h3 style={{ fontSize: 14, fontWeight: 800, color: 'var(--maroon)' }}>Email Notifications</h3>
        <p className="small muted">
          If a student row has an email, the system queues a welcome email (logged to <code>audit_logs</code> as{' '}
          <code>email_queued</code>). Configure SMTP to send for real — otherwise it logs for offline audit.
        </p>
      </section>
    </div>
  )
}
