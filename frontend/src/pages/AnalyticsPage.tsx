import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canUseOfficerTools } from '../lib/types'

interface AnalyticsData {
  events: { event_id: string; event_name: string; event_date: string; scans: number; present: number; late: number }[]
  sections: { section: string; cnt: number; present: number }[]
  daily: { d: string; cnt: number }[]
  sessions: { session_type: string; cnt: number; present: number; late: number }[]
  personal: { total: number; present: number } | null
  is_officer: boolean
}

interface Prediction {
  slope: number
  trend: string
  next_3: number[]
  method: string
}

function predict(daily: { d: string; cnt: number }[]): Prediction {
  if (!daily || daily.length < 3)
    return {
      slope: 0,
      trend: 'insufficient data',
      next_3: [0, 0, 0],
      method: 'moving_average',
    }
  const n = daily.length
  const xs = daily.map((_, i) => i)
  const ys = daily.map((r) => r.cnt)
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  let num = 0
  let den = 0
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my)
    den += (xs[i] - mx) ** 2
  }
  const slope = num / (den || 1)
  const intercept = my - slope * mx
  const next_3 = [1, 2, 3].map((i) => Math.max(0, Math.round(slope * (n - 1 + i) + intercept)))
  const trend = slope > 0.5 ? 'increasing' : slope < -0.5 ? 'decreasing' : 'stable'
  return { slope: Math.round(slope * 100) / 100, trend, next_3, method: 'linear_regression(14d)' }
}

export default function AnalyticsPage() {
  const { profile, roles } = useAuth()
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const officer = canUseOfficerTools(profile, roles)

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.rpc('analytics_data')
      if (error) setError(error.message)
      else setData(data as AnalyticsData)
    })()
  }, [])

  if (error && error.includes('Class Representatives'))
    return (
      <div className="card">
        <p className="muted">Class Representatives only have scanner access.</p>
      </div>
    )

  const pred = data?.daily ? predict(data.daily) : null
  const maxDaily = Math.max(1, ...(data?.daily ?? []).map((d) => d.cnt))
  const totalScans = (data?.events ?? []).reduce((a, e) => a + e.scans, 0)
  const totalPresent = (data?.events ?? []).reduce((a, e) => a + e.present, 0)

  return (
    <div>
      <h2 className="page-title">Analytics</h2>
      {error && <div className="flash flash-error">{error}</div>}
      {!data ? (
        <span className="spinner" />
      ) : (
        <>
          {!officer && data.personal && (
            <div className="card" style={{ marginBottom: '1rem' }}>
              <h3>My attendance</h3>
              <p>
                {data.personal.present} / {data.personal.total} events present
              </p>
            </div>
          )}

          {officer && pred && (
            <div className="card" style={{ marginBottom: '1rem' }}>
              <h3>Trend prediction (next 3 days)</h3>
              <p className="muted">{pred.method}</p>
              <p>
                Trend: <strong>{pred.trend}</strong> (slope {pred.slope}) · forecast {pred.next_3.join(', ')}{' '}
                scans
              </p>
            </div>
          )}

          {officer && data.sections.length > 0 && (
            <div className="card" style={{ marginBottom: '1rem' }}>
              <h3>Section breakdown</h3>
              {data.sections.map((s) => (
                <div key={s.section} style={{ display: 'flex', gap: '1rem', marginBottom: '.25rem' }}>
                  <span style={{ minWidth: '8rem' }}>{s.section}</span>
                  <span className="muted">{s.cnt} scans · {s.present} present</span>
                </div>
              ))}
            </div>
          )}

          {officer && (
            <>
              <div className="card" style={{ marginBottom: '1rem' }}>
                <h3>Scans last 14 days</h3>
                {data.daily.length === 0 ? (
                  <p className="muted">No scans in the last 14 days.</p>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: '140px' }}>
                    {data.daily.map((d) => (
                      <div key={d.d} title={`${d.d}: ${d.cnt}`} style={{ flex: 1 }}>
                        <div
                          style={{
                            background: '#800020',
                            height: `${Math.max(2, (d.cnt / maxDaily) * 120)}px`,
                          }}
                        />
                        <small className="muted" style={{ fontSize: '.6rem' }}>{d.d.slice(5)}</small>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card" style={{ marginBottom: '1rem' }}>
                <h3>Attendance by event</h3>
                {data.events.length === 0 ? (
                  <p className="muted">No events yet.</p>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th className="muted" style={{ textAlign: 'left' }}>Event</th>
                        <th className="muted" style={{ textAlign: 'left' }}>Date</th>
                        <th className="muted" style={{ textAlign: 'left' }}>Scans</th>
                        <th className="muted" style={{ textAlign: 'left' }}>Present</th>
                        <th className="muted" style={{ textAlign: 'left' }}>Late</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.events.map((e) => (
                        <tr key={e.event_id} style={{ borderBottom: '1px solid #333' }}>
                          <td>{e.event_name}</td>
                          <td>{e.event_date}</td>
                          <td>{e.scans}</td>
                          <td>{e.present}</td>
                          <td>{e.late}</td>
                        </tr>
                      ))}
                      <tr>
                        <td><strong>Total</strong></td>
                        <td />
                        <td><strong>{totalScans}</strong></td>
                        <td><strong>{totalPresent}</strong></td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                )}
              </div>

              {data.sessions.length > 0 && (
                <div className="card">
                  <h3>By session</h3>
                  {data.sessions.map((s) => (
                    <div key={s.session_type} style={{ display: 'flex', gap: '1rem', marginBottom: '.25rem' }}>
                      <span style={{ minWidth: '8rem' }}>{s.session_type}</span>
                      <span className="muted">{s.cnt} scans · {s.present} present · {s.late} late</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}