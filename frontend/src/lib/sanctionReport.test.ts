import { expect, it } from 'vitest'
import { sanctionReport } from './sanctionReport'

it('reconciles centavos and counts across distinct events with the same name', () => {
  const events = { event_name: 'Assembly', event_date: '2026-09-01' }
  const report = sanctionReport([
    { id: 1, event_id: 'a', amount: '50.10', status: 'paid', events },
    { id: 2, event_id: 'a', amount: 50, status: 'unpaid', events },
    { id: 3, event_id: 'b', amount: '50.20', status: 'paid', events: { ...events, event_date: '2026-10-01' } },
  ])
  expect(report).toMatchObject({ paid: 2, unpaid: 1, collected: 10030, outstanding: 5000 })
  expect(report.events).toMatchObject([
    { id: 'b', paid: 1, unpaid: 0, collected: 5020, outstanding: 0 },
    { id: 'a', paid: 1, unpaid: 1, collected: 5010, outstanding: 5000 },
  ])
})

it('does not classify unknown payment states as debt', () => {
  expect(() => sanctionReport([{ id: 1, event_id: 'a', amount: 50, status: 'unknown', events: null }])).toThrow()
})
