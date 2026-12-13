// The database validates attendance against the calendar day in Asia/Manila.
const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function manilaDate(instant = new Date()) {
  return calendar.format(instant)
}

const clock = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true,
})

export function manilaTimestamp(value?: string | null) {
  if (!value) return ''
  // PostgreSQL text can end in +00 with microseconds. Normalize for mobile
  // browsers, leaving legacy wall-clock strings without an offset unchanged.
  if (!/[T ]\d\d:\d\d.*(?:Z|[+-]\d\d(?::?\d\d)?)$/i.test(value)) return value
  const iso = value.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d\d)$/, '$1:00')
  const instant = new Date(iso)
  if (!Number.isFinite(instant.valueOf())) return value
  return `${manilaDate(instant)} ${clock.format(instant)} PHT`
}
