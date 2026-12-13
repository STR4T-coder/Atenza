import { supabase } from './supabase'
import { invalidateStudentEvents } from './studentEvents'

// An UPDATE can succeed with zero matching rows under row-level security.
// Only acknowledge the requested transition after PostgREST returns that row.
export async function saveEventStatus(eventId: string, status: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from('events').update({ status })
      .eq('event_id', eventId).select('event_id,status').maybeSingle()
    if (error) return error.message
    if (data?.event_id !== eventId || data.status !== status) {
      return `Server did not confirm ${status} for ${eventId}. Refresh and check your permissions.`
    }
    invalidateStudentEvents()
    return null
  } catch {
    return `Unable to confirm ${status} for ${eventId}. Reconnect and refresh to check the event.`
  }
}
