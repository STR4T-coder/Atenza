import { supabase } from './supabase'
import type { UserProfile } from './types'

// Only display data. Scanner eligibility and management screens always query live.
const columns = 'id,event_id,event_name,event_date,status,description,venue,has_am_session,has_pm_session,am_timein_start,am_timein_cutoff,pm_timein_start,pm_timein_cutoff'
async function fetchEvents(profile: UserProfile) {
  return await supabase.from('events').select(columns, { count: 'exact' })
    .eq('org_id', profile.org_id).order('event_date', { ascending: false }).order('id', { ascending: false }).limit(200)
}

// Each login, organization change and profile refresh gets a new profile object.
// A pending promise is shared, but a failed request must never mask a retry.
let cache = new WeakMap<UserProfile, { expires: number; request: ReturnType<typeof fetchEvents> }>()
export function invalidateStudentEvents() {
  cache = new WeakMap()
}

export function studentEvents(profile: UserProfile) {
  const cached = cache.get(profile)
  if (cached && cached.expires > Date.now()) return cached.request
  const request = fetchEvents(profile)
  cache.set(profile, { expires: Date.now() + 60_000, request })
  const discard = () => {
    if (cache.get(profile)?.request === request) cache.delete(profile)
  }
  void request.then(result => { if (result.error) discard() }, discard)
  return request
}

export type StudentEvent = NonNullable<Awaited<ReturnType<typeof fetchEvents>>['data']>[number]

export async function eventForQr(profile: UserProfile, id: string) {
  const { data, error } = await studentEvents(profile)
  const event = data?.find(row => row.event_id === id)
  if (error || event) return { data: event, error }
  // The link may refer to an older event or one created since the last fetch.
  return await supabase.from('events').select(columns).eq('org_id', profile.org_id).eq('event_id', id).maybeSingle()
}
