import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canUseOfficerTools } from '../lib/types'
import { card, cardCentered, flash, flashError, muted, pageTitle, table, tableRow, tableWrap, thMuted } from '../lib/ui'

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

/** `.card` with an inline `margin-bottom: 1rem` override (top stays 2rem). */
const cardStacked = `${card} mx-auto mt-8 mb-4`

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
      <div className={cardCentered}>
        <p className={muted}>Class Representatives only have scanner access.</p>
      </div>
    )

  const pred = data?.daily ? predict(data.daily) : null
  const maxDaily = Math.max(1, ...(data?.daily ?? []).map((d) => d.cnt))
  const totalScans = (data?.events ?? []).reduce((a, e) => a + e.scans, 0)
  const totalPresent = (data?.events ?? []).reduce((a, e) => a + e.present, 0)

  return (
    <div>
      <h2 className={`${pageTitle} mb-4`}>Analytics</h2>
      {error && <div role="alert" className={`${flash} ${flashError}`}>{error}</div>}
      {!data ? (
        <span className="spinner" />
      ) : (
        <>
          {!officer && data.personal && (
            <div className={cardStacked}>
              <h3>My attendance</h3>
              <p>
                {data.personal.present} / {data.personal.total} events present
              </p>
            </div>
          )}

          {officer && pred && (
            <div className={cardStacked}>
              <h3>Trend prediction (next 3 days)</h3>
              <p className={muted}>{pred.method}</p>
              <p>
                Trend: <strong>{pred.trend}</strong> (slope {pred.slope}) · forecast {pred.next_3.join(', ')}{' '}
                scans
              </p>
            </div>
          )}

          {officer && data.sections.length > 0 && (
            <div className={cardStacked}>
              <h3>Section breakdown</h3>
              {data.sections.map((s) => (
                <div key={s.section} className="mb-1 flex gap-4">
                  <span className="min-w-32">{s.section}</span>
                  <span className={muted}>{s.cnt} scans · {s.present} present</span>
                </div>
              ))}
            </div>
          )}

          {officer && (
            <>
              <div className={cardStacked}>
                <h3>Scans last 14 days</h3>
                {data.daily.length === 0 ? (
                  <p className={muted}>No scans in the last 14 days.</p>
                ) : (
                  <div className="flex h-[140px] items-end gap-[4px]">
                    {data.daily.map((d) => (
                      <div key={d.d} title={`${d.d}: ${d.cnt}`} className="flex-1">
                        <div
                          className="bg-[#800020]"
                          style={{
                            height: `${Math.max(2, (d.cnt / maxDaily) * 120)}px`,
                          }}
                        />
                        <small className="text-[.6rem] text-muted">{d.d.slice(5)}</small>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={cardStacked}>
                <h3>Attendance by event</h3>
                {data.events.length === 0 ? (
                  <p className={muted}>No events yet.</p>
                ) : (
                  <div className={tableWrap}>
                    <table className={table}>
                      <thead>
                        <tr>
                          <th scope="col" className={thMuted}>Event</th>
                          <th scope="col" className={thMuted}>Date</th>
                          <th scope="col" className={thMuted}>Scans</th>
                          <th scope="col" className={thMuted}>Present</th>
                          <th scope="col" className={thMuted}>Late</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.events.map((e) => (
                          <tr key={e.event_id} className={tableRow}>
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
                  </div>
                )}
              </div>

              {data.sessions.length > 0 && (
                <div className={cardCentered}>
                  <h3>By session</h3>
                  {data.sessions.map((s) => (
                    <div key={s.session_type} className="mb-1 flex gap-4">
                      <span className="min-w-32">{s.session_type}</span>
                      <span className={muted}>{s.cnt} scans · {s.present} present · {s.late} late</span>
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
