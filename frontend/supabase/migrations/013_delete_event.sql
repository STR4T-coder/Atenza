-- ============================================================================
-- 013_delete_event.sql
--
-- Event deletion for the SPA EventDetailPage, mirroring the Flask
-- POST /api/events/<event_id>/delete endpoint.
--
--   * delete_event(p_event_id text) -> boolean
--       Hard-deletes an event together with the rows that reference it.
--
-- WHY THE EXTRA DELETES: the canonical DB has FKs events <- attendance.event_id
-- (ON DELETE CASCADE), attendance_summary.event_id (NO ACTION),
-- announcements.event_id (NO ACTION) and report_exports.event_id (NO ACTION).
-- A plain DELETE FROM events therefore fails once the event has a summary or an
-- announcement. attendance_summary / announcements are NOT NULL so they must be
-- deleted; report_exports.event_id is nullable, so its ledger rows survive with
-- a NULL reference.
--
-- Gated by can_create_events() (002), matching the pre-existing events_delete
-- RLS policy from 001. SECURITY DEFINER + audit entry, like the 012 RPCs.
-- Idempotent: CREATE OR REPLACE. Apply with:
--   psql -f frontend/supabase/migrations/013_delete_event.sql
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.delete_event(p_event_id text)
  RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_event_name text;
BEGIN
  IF NOT public.can_create_events() THEN
    RAISE EXCEPTION 'Not authorized to delete events';
  END IF;

  SELECT event_name INTO v_event_name FROM public.events WHERE event_id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found';
  END IF;

  -- attendance cascades, but delete explicitly for clarity and parity with Flask
  DELETE FROM public.attendance          WHERE event_id = p_event_id;
  DELETE FROM public.attendance_summary  WHERE event_id = p_event_id;
  DELETE FROM public.announcements       WHERE event_id = p_event_id;
  UPDATE public.report_exports SET event_id = NULL WHERE event_id = p_event_id;
  DELETE FROM public.events              WHERE event_id = p_event_id;

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'delete_event', 'Deleted ' || p_event_id || ' (' || v_event_name || ')');

  RETURN true;
END; $$;

COMMIT;
