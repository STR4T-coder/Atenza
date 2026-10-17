-- ============================================================================
-- 016b_org_scope_rpcs.sql
--
-- PHASE 2b — stamp / validate org_id inside SECURITY DEFINER RPC bodies.
--
-- 016a closed the per-table hole (RLS). RPCs bypass RLS (SECURITY DEFINER), so
-- they are a second door: without this file a caller could still create/scan/
-- delete rows in another org through a function. Here every write path derives
-- the org from the caller (current_org_id()) and refuses cross-org targets, and
-- every audit_logs / notifications / role insert carries the caller's org.
--
-- Rule of thumb applied throughout:
--   * inserts into an org-scoped table set org_id = current_org_id();
--   * reads/updates/deletes first assert the target row's org = current_org_id()
--     (we raise the SAME 'not found' message so cross-org ids aren't revealed);
--   * super admin always passes (current_is_super_admin()).
--
-- Idempotent (CREATE OR REPLACE). Apply with:
--   psql -f frontend/supabase/migrations/016b_org_scope_rpcs.sql
-- ============================================================================
BEGIN;

-- ======================== HELPERS (org-scope the lookups) ===================

CREATE OR REPLACE FUNCTION public.can_post_announcements()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.current_is_admin()
        OR EXISTS (
          SELECT 1 FROM public.officer_roles
          WHERE user_id = public.current_profile_id()
            AND is_active = 1
            AND org_id = public.current_org_id()
            AND role <> 'Class Representative'
        );
$$;

CREATE OR REPLACE FUNCTION public.is_class_rep_only()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.officer_roles
                   WHERE user_id = public.current_profile_id() AND is_active = 1
                     AND org_id = public.current_org_id() AND role = 'Class Representative')
       AND NOT EXISTS (SELECT 1 FROM public.officer_roles
                       WHERE user_id = public.current_profile_id() AND is_active = 1
                         AND org_id = public.current_org_id() AND role <> 'Class Representative');
$$;

-- ======================== create_event ======================================

CREATE OR REPLACE FUNCTION public.create_event(p_event_name text, p_description text, p_event_date text, p_venue text, p_has_am boolean, p_am_timein_start text, p_am_timein_cutoff text, p_am_timeout_start text, p_am_timeout_cutoff text, p_has_pm boolean, p_pm_timein_start text, p_pm_timein_cutoff text, p_pm_timeout_start text, p_pm_timeout_cutoff text, p_status text DEFAULT 'upcoming'::text)
 RETURNS events
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_event_id   text;
  v_row        public.events%ROWTYPE;
  v_notified   int;
BEGIN
  IF NOT public.can_create_events() THEN
    RAISE EXCEPTION 'Not authorized to create events';
  END IF;

  v_event_id := 'EVT-' || to_char(now(),'YYYYMMDD') || '-' || upper(substr(md5(random()::text),1,6));

  INSERT INTO public.events (
    event_id, event_name, description, event_date, venue,
    has_am_session, am_timein_start, am_timein_cutoff, am_timeout_start, am_timeout_cutoff,
    has_pm_session, pm_timein_start, pm_timein_cutoff, pm_timeout_start, pm_timeout_cutoff,
    created_by, status, org_id
  ) VALUES (
    v_event_id, p_event_name, p_description, p_event_date, p_venue,
    p_has_am::int, p_am_timein_start, p_am_timein_cutoff, p_am_timeout_start, p_am_timeout_cutoff,
    p_has_pm::int, p_pm_timein_start, p_pm_timein_cutoff, p_pm_timeout_start, p_pm_timeout_cutoff,
    v_profile_id, p_status, v_org
  )
  RETURNING * INTO v_row;

  -- Fan out a notification to active members OF THIS ORG (parity with Flask).
  INSERT INTO public.notifications (user_id, type, title, message, link, org_id)
  SELECT u.id, 'event', p_event_name,
         p_event_date || ' • ' || COALESCE(NULLIF(p_venue, ''), 'TBA'),
         '/events/' || v_event_id, v_org
  FROM public.users u
  WHERE u.is_active = 1 AND u.id <> v_profile_id
    AND EXISTS (SELECT 1 FROM public.memberships m
                 WHERE m.user_id = u.id AND m.org_id = v_org AND m.status = 'active');

  GET DIAGNOSTICS v_notified = ROW_COUNT;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'create_event', 'Created ' || v_event_id || ' (notified ' || v_notified || ')', v_org);

  RETURN v_row;
END; $function$;

-- ======================== record_scan =======================================

CREATE OR REPLACE FUNCTION public.record_scan(p_student_id text, p_event_id text, p_session_type text, p_scan_time text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_student    record;
  v_event      record;
  v_scanned_at timestamptz;
  v_local_scan timestamp;
  v_date       date;
  v_enabled    boolean;
  v_start      text;
  v_cutoff     text;
  v_status     text;
  v_cnt        int;
  v_rand       text := upper(substr(md5(random()::text),1,2));
  v_now        timestamptz := now();
BEGIN
  IF v_profile_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.current_is_officer() OR public.current_is_admin()) THEN
    RAISE EXCEPTION 'Only officers can scan';
  END IF;

  SELECT * INTO v_student FROM public.users WHERE student_id = p_student_id AND is_active = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Student not found'; END IF;
  IF NOT public.is_member_of_org(v_student.id, v_org) THEN RAISE EXCEPTION 'Student not found'; END IF;

  SELECT * INTO v_event FROM public.events WHERE event_id = p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event not found'; END IF;
  IF v_event.org_id <> v_org THEN RAISE EXCEPTION 'Event not found'; END IF;
  IF v_event.status IN ('cancelled','completed') THEN RAISE EXCEPTION 'Event closed'; END IF;

  v_scanned_at := CASE WHEN p_scan_time IS NOT NULL THEN p_scan_time::timestamptz ELSE now() END;
  v_local_scan := v_scanned_at AT TIME ZONE 'Asia/Manila';
  v_date       := v_local_scan::date;

  IF v_event.event_date <> v_date::text THEN
    RAISE EXCEPTION 'Attendance only recorded on the event date';
  END IF;

  CASE p_session_type
    WHEN 'am_in'  THEN v_enabled := v_event.has_am_session; v_start := v_event.am_timein_start;  v_cutoff := v_event.am_timein_cutoff;
    WHEN 'am_out' THEN v_enabled := v_event.has_am_session; v_start := v_event.am_timeout_start; v_cutoff := v_event.am_timeout_cutoff;
    WHEN 'pm_in'  THEN v_enabled := v_event.has_pm_session; v_start := v_event.pm_timein_start;  v_cutoff := v_event.pm_timein_cutoff;
    WHEN 'pm_out' THEN v_enabled := v_event.has_pm_session; v_start := v_event.pm_timeout_start; v_cutoff := v_event.pm_timeout_cutoff;
    ELSE RAISE EXCEPTION 'Invalid session type %', p_session_type;
  END CASE;

  IF NOT v_enabled THEN RAISE EXCEPTION '% is not enabled for this event', p_session_type; END IF;
  IF v_start IS NOT NULL AND to_char(v_local_scan,'HH24:MI') < v_start THEN
    RAISE EXCEPTION '% has not started yet', p_session_type;
  END IF;

  v_status := CASE WHEN v_cutoff IS NOT NULL AND to_char(v_local_scan,'HH24:MI') > v_cutoff THEN 'Late' ELSE 'Present' END;

  SELECT count(*) INTO v_cnt FROM public.attendance
    WHERE student_id = p_student_id AND event_id = p_event_id
      AND session_type = p_session_type AND attendance_date = v_date;
  IF v_cnt > 0 THEN RAISE EXCEPTION 'Already scanned for %', p_session_type; END IF;

  INSERT INTO public.attendance (
    record_id, student_id, student_name, section, event_id, session_type,
    scan_time, attendance_date, scanned_by, status, org_id
  ) VALUES (
    'ATT-' || to_char(v_now,'YYYYMMDDHH24MISS') || '-' || p_student_id || '-' || v_rand,
    p_student_id,
    v_student.first_name || ' ' || v_student.last_name,
    v_student.section,
    p_event_id,
    p_session_type,
    v_scanned_at::text,
    v_date,
    v_profile_id,
    v_status,
    v_org
  );

  PERFORM public.update_attendance_summary(p_student_id, p_event_id);

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'scan_qr',
          'Scanned ' || v_student.first_name || ' ' || v_student.last_name || ' for ' || p_session_type, v_org);

  RETURN jsonb_build_object(
    'status', 'ok',
    'student_name', v_student.first_name || ' ' || v_student.last_name,
    'section', v_student.section,
    'session_type', p_session_type,
    'attendance_status', v_status
  );
END; $function$;

-- ======================== update_attendance_summary =========================

CREATE OR REPLACE FUNCTION public.update_attendance_summary(p_student_id text, p_event_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rec record;
  v_am_in text := NULL; v_am_out text := NULL; v_pm_in text := NULL; v_pm_out text := NULL;
  v_am_status text := 'Absent'; v_pm_status text := 'Absent';
  v_has_am int; v_has_pm int; v_org int;
  v_overall text;
BEGIN
  SELECT has_am_session, has_pm_session, org_id INTO v_has_am, v_has_pm, v_org
    FROM public.events WHERE event_id = p_event_id;

  FOR v_rec IN
    SELECT session_type, scan_time, status FROM public.attendance
    WHERE student_id = p_student_id AND event_id = p_event_id
  LOOP
    CASE v_rec.session_type
      WHEN 'am_in'  THEN v_am_in    := v_rec.scan_time; v_am_status := v_rec.status;
      WHEN 'am_out' THEN v_am_out   := v_rec.scan_time;
      WHEN 'pm_in'  THEN v_pm_in    := v_rec.scan_time; v_pm_status := v_rec.status;
      WHEN 'pm_out' THEN v_pm_out   := v_rec.scan_time;
    END CASE;
  END LOOP;

  IF v_am_in IS NOT NULL AND v_am_out IS NOT NULL THEN
    NULL;
  ELSIF v_am_in IS NOT NULL OR v_am_out IS NOT NULL THEN
    v_am_status := 'Incomplete';
  END IF;

  IF v_pm_in IS NOT NULL AND v_pm_out IS NOT NULL THEN
    NULL;
  ELSIF v_pm_in IS NOT NULL OR v_pm_out IS NOT NULL THEN
    v_pm_status := 'Incomplete';
  END IF;

  IF v_am_status = 'Present' AND v_pm_status = 'Present' THEN
    v_overall := 'Present';
  ELSIF v_am_status = 'Late' OR v_pm_status = 'Late' THEN
    v_overall := 'Late';
  ELSIF v_am_status = 'Incomplete' OR v_pm_status = 'Incomplete' THEN
    v_overall := 'Incomplete';
  ELSIF v_has_pm = 0 AND v_has_am = 1 THEN
    v_overall := v_am_status;
  ELSIF v_has_am = 0 AND v_has_pm = 1 THEN
    v_overall := v_pm_status;
  ELSE
    v_overall := 'Absent';
  END IF;

  INSERT INTO public.attendance_summary (
    student_id, event_id, am_status, pm_status, overall_status,
    am_time_in, am_time_out, pm_time_in, pm_time_out, org_id
  ) VALUES (
    p_student_id, p_event_id, v_am_status, v_pm_status, v_overall,
    v_am_in, v_am_out, v_pm_in, v_pm_out, v_org
  )
  ON CONFLICT (student_id, event_id) DO UPDATE SET
    am_status        = EXCLUDED.am_status,
    pm_status        = EXCLUDED.pm_status,
    overall_status   = EXCLUDED.overall_status,
    am_time_in       = EXCLUDED.am_time_in,
    am_time_out      = EXCLUDED.am_time_out,
    pm_time_in       = EXCLUDED.pm_time_in,
    pm_time_out      = EXCLUDED.pm_time_out,
    updated_at       = now()::text;
END; $function$;

-- ======================== assign_officer / remove_officer ===================

CREATE OR REPLACE FUNCTION public.assign_officer(p_student_id text, p_role text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_target_id  int;
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  SELECT id INTO v_target_id
  FROM public.users
  WHERE student_id = p_student_id AND is_active = 1;

  IF NOT FOUND THEN RAISE EXCEPTION 'Student not found'; END IF;
  IF NOT public.is_member_of_org(v_target_id, v_org) THEN RAISE EXCEPTION 'Student not found'; END IF;

  UPDATE public.officer_roles
  SET is_active = 0
  WHERE user_id = v_target_id AND is_active = 1 AND org_id = v_org;

  INSERT INTO public.officer_roles (user_id, role, assigned_by, is_active, org_id)
  VALUES (v_target_id, p_role, v_profile_id, 1, v_org)
  ON CONFLICT (user_id, role) DO UPDATE
    SET is_active = 1, assigned_by = EXCLUDED.assigned_by,
        assigned_at = CURRENT_TIMESTAMP::text;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'assign_officer', p_student_id || ' -> ' || p_role, v_org);
  RETURN true;
END; $function$;

CREATE OR REPLACE FUNCTION public.remove_officer(p_user_id integer, p_role text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  UPDATE public.officer_roles
  SET is_active = 0
  WHERE user_id = p_user_id AND is_active = 1 AND org_id = v_org;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'remove_officer', 'user_id=' || p_user_id || ' role=' || p_role, v_org);
  RETURN true;
END; $function$;

-- ======================== verify_user / set_user_active =====================

CREATE OR REPLACE FUNCTION public.verify_user(p_user_id integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  IF NOT public.is_member_of_org(p_user_id, v_org) THEN RAISE EXCEPTION 'User not found'; END IF;

  UPDATE public.users SET is_verified = 1, email_verification_token = NULL, email_verified_at = now()::text
    WHERE id = p_user_id AND is_active = 1;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'verify_manual', 'Manually verified user id=' || p_user_id, v_org);
  RETURN true;
END; $function$;

CREATE OR REPLACE FUNCTION public.set_user_active(p_user_id integer, p_active boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  IF NOT public.is_member_of_org(p_user_id, v_org) THEN RAISE EXCEPTION 'User not found'; END IF;

  IF NOT p_active AND EXISTS (
       SELECT 1 FROM public.memberships
        WHERE user_id = p_user_id AND org_id = v_org AND is_admin AND status = 'active') THEN
    IF (SELECT count(*) FROM public.memberships
         WHERE org_id = v_org AND is_admin AND status = 'active') <= 1 THEN
      RAISE EXCEPTION 'Cannot deactivate the last admin';
    END IF;
  END IF;

  UPDATE public.users
    SET is_active = CASE WHEN p_active THEN 1 ELSE 0 END,
        updated_at = now()::text
    WHERE id = p_user_id;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'set_user_active', 'user_id=' || p_user_id || ' active=' || p_active, v_org);
  RETURN true;
END; $function$;

-- ======================== create_announcement ===============================

CREATE OR REPLACE FUNCTION public.create_announcement(p_event_id text, p_title text, p_message text DEFAULT NULL::text, p_priority text DEFAULT 'normal'::text)
 RETURNS announcements
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_ann_id     text;
  v_row        public.announcements%ROWTYPE;
BEGIN
  IF NOT public.can_post_announcements() THEN
    RAISE EXCEPTION 'Officer access required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE event_id = p_event_id AND org_id = v_org) THEN
    RAISE EXCEPTION 'Event not found';
  END IF;

  v_ann_id := 'ANN-' || to_char(now(),'YYYYMMDDHH24MISS') || '-' || upper(substr(md5(random()::text),1,2));

  INSERT INTO public.announcements (announcement_id, event_id, title, message, priority, created_by, org_id)
  VALUES (v_ann_id, p_event_id, p_title, p_message, p_priority, v_profile_id, v_org)
  RETURNING * INTO v_row;

  INSERT INTO public.notifications (user_id, type, title, message, link, org_id)
  SELECT u.id, 'announcement', p_title, COALESCE(p_message, ''), '/announcements', v_org
  FROM public.users u
  WHERE u.is_active = 1 AND u.id <> v_profile_id
    AND EXISTS (SELECT 1 FROM public.memberships m
                 WHERE m.user_id = u.id AND m.org_id = v_org AND m.status = 'active');

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'create_announcement', v_ann_id || ' for ' || p_event_id, v_org);

  RETURN v_row;
END; $function$;

-- ======================== delete_event ======================================

CREATE OR REPLACE FUNCTION public.delete_event(p_event_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_event_name text;
BEGIN
  IF NOT public.can_create_events() THEN
    RAISE EXCEPTION 'Not authorized to delete events';
  END IF;

  SELECT event_name INTO v_event_name FROM public.events WHERE event_id = p_event_id AND org_id = v_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found';
  END IF;

  -- attendance cascades, but delete explicitly for clarity and parity with Flask
  DELETE FROM public.attendance          WHERE event_id = p_event_id;
  DELETE FROM public.attendance_summary  WHERE event_id = p_event_id;
  DELETE FROM public.announcements       WHERE event_id = p_event_id;
  UPDATE public.report_exports SET event_id = NULL WHERE event_id = p_event_id;
  DELETE FROM public.events              WHERE event_id = p_event_id;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'delete_event', 'Deleted ' || p_event_id || ' (' || v_event_name || ')', v_org);

  RETURN true;
END; $function$;

-- ======================== delete_all_roles / delete_all_members =============

CREATE OR REPLACE FUNCTION public.delete_all_roles()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_removed    int := 0;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  DELETE FROM public.officer_roles WHERE org_id = v_org;
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'delete_all_roles',
          'Deleted ' || v_removed || ' officer role assignment(s)', v_org);

  RETURN v_removed;
END; $function$;

CREATE OR REPLACE FUNCTION public.delete_all_members()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_ids        int[];
  v_sids       text[];
  v_deleted    int := 0;
  v_skipped    int := 0;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  -- members of THIS org only, and only those not shared with another org
  SELECT array_agg(id), array_agg(student_id)
    INTO v_ids, v_sids
    FROM public.users u
   WHERE COALESCE(u.is_admin, 0) = 0
     AND u.id <> v_profile_id
     AND u.student_id <> 'ADMIN001'
     AND public.is_member_of_org(u.id, v_org)
     AND NOT EXISTS (SELECT 1 FROM public.memberships m2
                      WHERE m2.user_id = u.id AND m2.org_id <> v_org AND m2.status = 'active');

  SELECT count(*) INTO v_skipped
    FROM public.users u
   WHERE COALESCE(u.is_admin, 0) = 0
     AND (u.id = v_profile_id OR u.student_id = 'ADMIN001');

  IF v_ids IS NOT NULL THEN
    -- re-point content other members depend on to the acting admin
    UPDATE public.attendance     SET scanned_by   = v_profile_id WHERE scanned_by   = ANY(v_ids);
    UPDATE public.events         SET created_by   = v_profile_id WHERE created_by   = ANY(v_ids);
    UPDATE public.announcements  SET created_by   = v_profile_id WHERE created_by   = ANY(v_ids);
    UPDATE public.officer_roles  SET assigned_by  = v_profile_id WHERE assigned_by  = ANY(v_ids);
    UPDATE public.report_exports SET generated_by = v_profile_id WHERE generated_by = ANY(v_ids);

    -- delete member-owned rows, then the accounts
    DELETE FROM public.officer_roles      WHERE user_id    = ANY(v_ids);
    DELETE FROM public.attendance         WHERE student_id = ANY(v_sids);
    DELETE FROM public.attendance_summary WHERE student_id = ANY(v_sids);
    DELETE FROM public.notifications      WHERE user_id    = ANY(v_ids);
    DELETE FROM public.audit_logs         WHERE user_id    = ANY(v_ids);
    DELETE FROM public.users              WHERE id         = ANY(v_ids);

    v_deleted := array_length(v_ids, 1);
  END IF;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'delete_all_members',
          'Deleted ' || v_deleted || ' member account(s); ' || v_skipped || ' preserved', v_org);

  RETURN v_deleted;
END; $function$;

-- ======================== delete_user_local =================================

CREATE OR REPLACE FUNCTION public.delete_user_local(p_user_id integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_student_id text;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  SELECT student_id INTO v_student_id FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;

  -- caller may only touch members of their own org, and not shared accounts
  IF NOT public.is_member_of_org(p_user_id, v_org) THEN RAISE EXCEPTION 'User not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.memberships m
              WHERE m.user_id = p_user_id AND m.org_id <> v_org AND m.status = 'active') THEN
    RAISE EXCEPTION 'User also belongs to another organization';
  END IF;

  IF v_student_id = 'ADMIN001'
     AND (SELECT count(*) FROM public.users WHERE is_admin = 1 AND is_active = 1) <= 1 THEN
    RAISE EXCEPTION 'Cannot delete the last admin';
  END IF;

  PERFORM public.purge_member_row(p_user_id, v_profile_id);

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'delete_user', 'Deleted ' || v_student_id || ' (id ' || p_user_id || ')', v_org);
  RETURN true;
END; $function$;

-- ======================== bulk_import_profiles ==============================

CREATE OR REPLACE FUNCTION public.bulk_import_profiles(p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_row jsonb;
  v_sid text; v_last text; v_first text; v_sec text; v_year text;
  v_gender text; v_email text; v_contact text; v_dob text;
  v_inserted int := 0; v_skipped int := 0; v_errors text[] := '{}';
  v_existing boolean;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows)
  LOOP
    v_sid := COALESCE(v_row->>'student_id', '');
    IF v_sid !~ '^\d{7}$' THEN
      v_skipped := v_skipped + 1;
      v_errors := v_errors || ('Row: bad student_id ''' || v_sid || '''');
      CONTINUE;
    END IF;

    v_last  := COALESCE(v_row->>'last_name', '');
    v_first := COALESCE(v_row->>'first_name', '');
    IF v_last = '' OR v_first = '' THEN
      v_skipped := v_skipped + 1;
      v_errors := v_errors || ('Row ' || v_sid || ': missing name');
      CONTINUE;
    END IF;

    v_sec    := upper(COALESCE(v_row->>'section', ''));  IF v_sec    = '' THEN v_sec    := 'UNKNOWN'; END IF;
    v_year   := COALESCE(v_row->>'year_level', '');      IF v_year   = '' THEN v_year   := 'N/A'; END IF;
    v_gender := COALESCE(v_row->>'gender', '');          IF v_gender = '' THEN v_gender := 'N/A'; END IF;
    v_email   := COALESCE(v_row->>'email', '');
    v_contact := COALESCE(v_row->>'contact', '');
    v_dob     := COALESCE(v_row->>'date_of_birth', '');

    SELECT EXISTS (SELECT 1 FROM public.users WHERE student_id = v_sid) INTO v_existing;
    IF v_existing THEN
      v_skipped := v_skipped + 1;
      v_errors := v_errors || ('Row ' || v_sid || ': duplicate student_id');
      CONTINUE;
    END IF;

    INSERT INTO public.users (
      student_id, last_name, first_name, section, year_level, gender,
      date_of_birth, email, contact, password_hash, is_verified, is_active,
      is_admin, auth_user_id, org_id
    ) VALUES (
      v_sid, v_last, v_first, v_sec, v_year, v_gender,
      NULLIF(v_dob, ''), NULLIF(v_email, ''), NULLIF(v_contact, ''),
      NULL, 1, 1, 0, NULL, v_org
    );
    v_inserted := v_inserted + 1;
  END LOOP;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile_id, 'bulk_import',
          'Inserted ' || v_inserted || ' profiles, skipped ' || v_skipped, v_org);

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'skipped',  v_skipped,
    'errors',   to_jsonb(v_errors)
  );
END; $function$;

-- ======================== duplicate-review queue ============================

CREATE OR REPLACE FUNCTION public.list_duplicate_reviews(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rows jsonb;
  v_org  int := public.current_org_id();
BEGIN
  IF NOT (public.current_is_officer() OR public.current_is_admin()) THEN
    RAISE EXCEPTION 'Officer or admin only';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
      SELECT review_id, client_scan_id, student_id, student_name, section,
             event_id, event_name, session_type, scan_time, attendance_date,
             reason, status, created_at
      FROM public.duplicate_scan_reviews
      WHERE status = 'open'
        AND (public.current_is_super_admin() OR org_id = v_org)
      ORDER BY created_at DESC
      LIMIT p_limit
    ) r;
  RETURN v_rows;
END; $function$;

CREATE OR REPLACE FUNCTION public.resolve_duplicate_reviews(p_review_ids bigint[], p_resolution text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_org        int := public.current_org_id();
  v_done       int;
BEGIN
  IF NOT (public.current_is_officer() OR public.current_is_admin()) THEN
    RAISE EXCEPTION 'Officer or admin only';
  END IF;
  IF p_resolution NOT IN ('resolved', 'dismissed') THEN
    RAISE EXCEPTION 'Invalid resolution';
  END IF;
  UPDATE public.duplicate_scan_reviews
    SET status = p_resolution, resolution = p_resolution,
        reviewed_by = v_profile_id, reviewed_at = now()
    WHERE status = 'open' AND review_id = ANY(p_review_ids)
      AND (public.current_is_super_admin() OR org_id = v_org);
  GET DIAGNOSTICS v_done = ROW_COUNT;
  RETURN v_done;
END; $function$;

-- ======================== analytics_data (read) =============================

CREATE OR REPLACE FUNCTION public.analytics_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_org        int := public.current_org_id();
  v_super      boolean := public.current_is_super_admin();
  v_is_rep     boolean := public.is_class_rep_only();
  v_officer    boolean := public.current_is_officer() OR public.current_is_admin();
  v_events     jsonb := '[]'::jsonb;
  v_sections   jsonb := '[]'::jsonb;
  v_daily      jsonb := '[]'::jsonb;
  v_sessions   jsonb := '[]'::jsonb;
  v_personal   jsonb;
BEGIN
  IF v_is_rep THEN
    RAISE EXCEPTION 'Class Representatives only have scanner access';
  END IF;

  SELECT COALESCE(jsonb_agg(x ORDER BY x.event_date ASC), '[]'::jsonb) INTO v_events
  FROM (
    SELECT e.event_id, e.event_name, e.event_date,
           COUNT(a.id)                    AS scans,
           COALESCE(SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END), 0) AS present,
           COALESCE(SUM(CASE WHEN a.status = 'Late' THEN 1 ELSE 0 END), 0)    AS late
    FROM public.events e
    LEFT JOIN public.attendance a ON a.event_id = e.event_id
    WHERE (v_super OR e.org_id = v_org)
    GROUP BY e.event_id, e.event_name, e.event_date
  ) x;

  SELECT COALESCE(jsonb_agg(x ORDER BY x.cnt DESC), '[]'::jsonb) INTO v_sections
  FROM (
    SELECT section, COUNT(*) AS cnt,
           COALESCE(SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END), 0) AS present
    FROM public.attendance
    WHERE section IS NOT NULL AND (v_super OR org_id = v_org)
    GROUP BY section
    LIMIT 10
  ) x;

  SELECT COALESCE(jsonb_agg(x ORDER BY x.d ASC), '[]'::jsonb) INTO v_daily
  FROM (
    SELECT to_char(scan_time::timestamp::date, 'YYYY-MM-DD') AS d, COUNT(*)::int AS cnt
    FROM public.attendance
    WHERE scan_time::timestamp::date >= (CURRENT_DATE - INTERVAL '14 days')
      AND (v_super OR org_id = v_org)
    GROUP BY d
  ) x;

  SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) INTO v_sessions
  FROM (
    SELECT session_type, COUNT(*) AS cnt,
           COALESCE(SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END), 0) AS present,
           COALESCE(SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END), 0)    AS late
    FROM public.attendance
    WHERE (v_super OR org_id = v_org)
    GROUP BY session_type
  ) x;

  IF NOT v_officer THEN
    SELECT jsonb_build_object('total', COUNT(*),
                              'present', COALESCE(SUM(CASE WHEN overall_status = 'Present' THEN 1 ELSE 0 END), 0))
    INTO v_personal
    FROM public.attendance_summary
    WHERE student_id = public.current_student_id();
  END IF;

  RETURN jsonb_build_object(
    'events',    v_events,
    'sections',  v_sections,
    'daily',     v_daily,
    'sessions',  v_sessions,
    'personal',  v_personal,
    'is_officer', v_officer
  );
END; $function$;

COMMIT;
