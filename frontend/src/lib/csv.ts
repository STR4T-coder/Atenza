// Minimal CSV parser that handles quoted fields containing commas/newlines.
export function parseCsv(text: string): Record<string, string>[] {
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let inQuotes = false

  for (let i = 0; i <= src.length; i++) {
    const ch = i < src.length ? src[i] : ','
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(cur)
      cur = ''
    } else if (ch === '\n') {
      row.push(cur)
      cur = ''
      rows.push(row)
      row = []
    }
  }
  if (row.length > 0 && (row.length > 1 || row[0] !== '')) rows.push(row)

  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase())
  const out: Record<string, string>[] = []
  for (const r of rows.slice(1)) {
    const obj: Record<string, string> = {}
    header.forEach((h, i) => {
      obj[h] = (r[i] ?? '').trim()
    })
    if (Object.values(obj).some((v) => v !== '')) out.push(obj)
  }
  return out
}