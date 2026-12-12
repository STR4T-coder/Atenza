// The database validates attendance against the calendar day in Asia/Manila.
const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function manilaDate(instant = new Date()) {
  return calendar.format(instant)
}
