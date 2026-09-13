-- ============================================================================
-- 004_announcements.sql
-- Phase 5: announcements — post gate for non-representative officers +
-- create_announcement RPC (fan-out notifications to all active users).
-- ============================================================================
BEGIN;

-- Officers that hold at least one non-Class-Representative role can post
-- (matches the Flask gate: is_officer && !is_class_rep_only). Admins always can.
CREATE OR REPLACE FUNCTION public.can_post_announcements()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.current_is_admin()
        OR EXISTS (
          SELECT 1 FROM public.officer_roles
          WHERE user_id = public.current_profile_id()
            AND is_active = 1
            AND role <> 'Class Representative'
        );
$$;

CREATE OR REPLACE FUNCTION public.create_announcement(
  p_event_id text, p_title text, p_message text DEFAULT NULL, p_priority text DEFAULT 'normal'
) RETURNS public.announcements LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_ann_id     text;
  v_row        public.announcements%ROWTYPE;
BEGIN
  IF NOT public.can_post_announcements() THEN
    RAISE EXCEPTION 'Officer access required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE event_id = p_event_id) THEN
    RAISE EXCEPTION 'Event not found';
  END IF;

  v_ann_id := 'ANN-' || to_char(now(),'YYYYMMDDHH24MISS') || '-' || upper(substr(md5(random()::text),1,2));

  INSERT INTO public.announcements (announcement_id, event_id, title, message, priority, created_by)
  VALUES (v_ann_id, p_event_id, p_title, p_message, p_priority, v_profile_id)
  RETURNING * INTO v_row;

  INSERT INTO public.notifications (user_id, type, title, message, link)
  SELECT u.id, 'announcement', p_title, COALESCE(p_message, ''), '/announcements'
  FROM public.users u
  WHERE u.is_active = 1 AND u.id <> v_profile_id;

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'create_announcement', v_ann_id || ' for ' || p_event_id);

  RETURN v_row;
END; $$;

COMMIT;