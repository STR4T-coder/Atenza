export interface SanctionRow {
  id: number
  event_id: string
  amount: number | string
  status: string
  events: { event_name: string; event_date: string } | null
}

function totals() {
  return { paid: 0, unpaid: 0, collected: 0, outstanding: 0 }
}

// Sum centavos so event balances reconcile exactly with the report total.
export function sanctionReport(rows: SanctionRow[]) {
  const summary = totals()
  const events = new Map<string, ReturnType<typeof totals> & { id: string; name: string; date: string }>()
  for (const row of rows) {
    const cents = Math.round(Number(row.amount) * 100)
    if (!Number.isSafeInteger(cents) || cents < 0 || !['paid', 'unpaid'].includes(row.status)) {
      throw new Error('A sanction has an invalid amount or payment status. Review the sanctions list.')
    }
    const event = events.get(row.event_id) ?? {
      ...totals(), id: row.event_id, name: row.events?.event_name ?? row.event_id, date: row.events?.event_date ?? '',
    }
    for (const item of [summary, event]) {
      if (row.status === 'paid') {
        item.paid++
        item.collected += cents
      } else {
        item.unpaid++
        item.outstanding += cents
      }
    }
    events.set(row.event_id, event)
  }
  return { ...summary, events: [...events.values()].sort((a, b) => b.date.localeCompare(a.date)) }
}
