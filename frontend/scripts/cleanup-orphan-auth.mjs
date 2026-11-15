// Lists Supabase Auth users that have no matching public.users profile and
// deletes them (dry-run by default). Run with the service-role key:
//   DRY_RUN=0 node frontend/scripts/cleanup-orphan-auth.mjs
import { createClient } from '@supabase/supabase-js'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}
const dryRun = process.env.DRY_RUN !== '0'
const sb = createClient(url, key, { auth: { persistSession: false } })

async function listAuthUsers() {
  const out = []
  let page = 1
  while (true) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const users = data?.users ?? []
    out.push(...users)
    if (users.length < 1000) break
    page += 1
  }
  return out
}

const authUsers = await listAuthUsers()
const { data: profiles, error: pErr } = await sb.from('users').select('auth_user_id')
if (pErr) throw pErr
const claimed = new Set((profiles ?? []).map((r) => r.auth_user_id).filter(Boolean))

const orphans = authUsers.filter((u) => !claimed.has(u.id))
console.log(`Auth users: ${authUsers.length}, profiles: ${claimed.size}, orphans: ${orphans.length}`)
for (const u of orphans) {
  console.log((dryRun ? '[dry-run] ' : '') + u.id, u.email)
  if (!dryRun) {
    const { error } = await sb.auth.admin.deleteUser(u.id)
    if (error) console.error('  failed:', error.message)
  }
}
if (dryRun) console.log('Set DRY_RUN=0 to actually delete.')