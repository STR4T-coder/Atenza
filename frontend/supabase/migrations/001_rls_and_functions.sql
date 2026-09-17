-- ============================================================================
-- 001_rls_and_functions.sql
-- Adds RLS, helper functions, and core RPCs (events, scan, summary) on top of
-- the existing public schema (created by init_db).  Apply via psql against the
-- Supabase pooler.
-- ============================================================================
BEGIN;

-- ======================== SECURITY DEFINER HELPERS ==========================
-- All run as owner (postgres), call auth.uid() for the caller's JWT claims.

CREATE OR REPLACE FUNCTION public.current_profile_id()
  RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT id FROM public.users WHERE auth_user_id = auth.uid()::text AND is_active = 1 LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_student_id()
  RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT student_id FROM public.users WHERE auth_user_id = auth.uid()::text AND is_active = 1 LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_is_admin()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE(
      (SELECT is_admin = 1 FROM public.users WHERE auth_user_id = auth.uid()::text LIMIT 1),
      false
    );
$$;

CREATE OR REPLACE FUNCTION public.current_is_officer()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
      SELECT 1 FROM public.officer_roles
      WHERE user_id = public.current_profile_id() AND is_active = 1
    );
$$;

-- Full-access officers (President .. PIO) can create events.
CREATE OR REPLACE FUNCTION public.can_create_events()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.current_is_admin() OR EXISTS (
      SELECT 1 FROM public.officer_roles
      WHERE user_id = public.current_profile_id()
        AND is_active = 1
        AND role IN (
          'President','Vice President','Secretary','Deputy Secretary',
          'Treasurer','Deputy Treasurer','Auditor','Deputy Auditor','PIO'
        )
    );
$$;

-- ======================== RLS ENABLE =======================================

ALTER TABLE public.users               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.officer_roles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_summary   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_exports       ENABLE ROW LEVEL SECURITY;

-- ======================== POLICIES =========================================

-- users ----------------------------------------------------------------
-- SELECT: own row OR admin
CREATE POLICY users_select ON public.users
  FOR SELECT USING (auth.uid()::text = auth_user_id OR public.current_is_admin());

-- INSERT: self (profile completion after signUp)
CREATE POLICY users_insert ON public.users
  FOR INSERT WITH CHECK (auth.uid()::text = auth_user_id);

-- UPDATE: own row OR admin (settings, password hash nullify, etc.)
CREATE POLICY users_update ON public.users
  FOR UPDATE USING (auth.uid()::text = auth_user_id OR public.current_is_admin());

-- DELETE: admin only
CREATE POLICY users_delete ON public.users
  FOR DELETE USING (public.current_is_admin());

-- officer_roles --------------------------------------------------------
-- admin only (all operations)
CREATE POLICY officer_roles_all ON public.officer_roles
  FOR ALL USING (public.current_is_admin());

-- events ---------------------------------------------------------------
-- SELECT: any logged-in user
CREATE POLICY events_select ON public.events
  FOR SELECT USING (auth.uid() IS NOT NULL);

-- INSERT/UPDATE/DELETE: officers with create-event permission
CREATE POLICY events_insert ON public.events
  FOR INSERT WITH CHECK (public.can_create_events());

CREATE POLICY events_update ON public.events
  FOR UPDATE USING (public.can_create_events());

CREATE POLICY events_delete ON public.events
  FOR DELETE USING (public.can_create_events());

-- attendance -----------------------------------------------------------
-- SELECT: own student row, or officer/admin
CREATE POLICY attendance_select ON public.attendance
  FOR SELECT USING (
    student_id = public.current_student_id()
    OR public.current_is_officer()
    OR public.current_is_admin()
  );
-- INSERT/UPDATE/DELETE handled by record_scan() RPC (SECURITY DEFINER)

-- attendance_summary ---------------------------------------------------
CREATE POLICY summary_select ON public.attendance_summary
  FOR SELECT USING (
    student_id = public.current_student_id()
    OR public.current_is_officer()
    OR public.current_is_admin()
  );

-- announcements --------------------------------------------------------
CREATE POLICY announcements_select ON public.announcements
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY announcements_officer ON public.announcements
  FOR ALL USING (public.can_create_events());

-- notifications --------------------------------------------------------
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT USING (user_id = public.current_profile_id());

CREATE POLICY notifications_update ON public.notifications
  FOR UPDATE USING (user_id = public.current_profile_id());

-- audit_logs -----------------------------------------------------------
-- SELECT: admin only; INSERT via SECURITY DEFINER RPCs only
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT USING (public.current_is_admin());

-- report_exports -------------------------------------------------------
CREATE POLICY exports_select ON public.report_exports
  FOR SELECT USING (public.current_is_officer() OR public.current_is_admin());

-- ======================== BUSINESS RPCs ====================================

-- update_attendance_summary ---------------------------------------------
CREATE OR REPLACE FUNCTION public.update_attendance_summary(
  p_student_id text, p_event_id text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rec record;
  v_am_in text := NULL; v_am_out text := NULL; v_pm_in text := NULL; v_pm_out text := NULL;
  v_am_status text := 'Absent'; v_pm_status text := 'Absent';
  v_has_am int; v_has_pm int;
  v_overall text;
BEGIN
  SELECT has_am_session, has_pm_session INTO v_has_am, v_has_pm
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

  -- AM final
  IF v_am_in IS NOT NULL AND v_am_out IS NOT NULL THEN
    -- v_am_status stays as captured (Present/Late)
    NULL;
  ELSIF v_am_in IS NOT NULL OR v_am_out IS NOT NULL THEN
    v_am_status := 'Incomplete';
  END IF;

  -- PM final
  IF v_pm_in IS NOT NULL AND v_pm_out IS NOT NULL THEN
    NULL;
  ELSIF v_pm_in IS NOT NULL OR v_pm_out IS NOT NULL THEN
    v_pm_status := 'Incomplete';
  END IF;

  -- Overall — sessions not configured for the event don't count as Absent.
  -- (The legacy Flask rule marked AM-only events "Absent" for everyone.)
  IF v_am_status = 'Present' AND v_pm_status = 'Present' THEN
    v_overall := 'Present';
  ELSIF v_am_status = 'Late' OR v_pm_status = 'Late' THEN
    v_overall := 'Late';
  ELSIF v_am_status = 'Incomplete' OR v_pm_status = 'Incomplete' THEN
    v_overall := 'Incomplete';
  ELSIF v_has_pm = 0 AND v_has_am = 1 THEN
    v_overall := v_am_status;      -- AM-only event: overall = AM status
  ELSIF v_has_am = 0 AND v_has_pm = 1 THEN
    v_overall := v_pm_status;      -- PM-only event: overall = PM status
  ELSE
    v_overall := 'Absent';
  END IF;

  INSERT INTO public.attendance_summary (
    student_id, event_id, am_status, pm_status, overall_status,
    am_time_in, am_time_out, pm_time_in, pm_time_out
  ) VALUES (
    p_student_id, p_event_id, v_am_status, v_pm_status, v_overall,
    v_am_in, v_am_out, v_pm_in, v_pm_out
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
END; $$;

-- create_event ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_event(
  p_event_name  text,
  p_description text,
  p_event_date  text,
  p_venue        text,
  p_has_am      boolean,
  p_am_timein_start   text,
  p_am_timein_cutoff  text,
  p_am_timeout_start  text,
  p_am_timeout_cutoff text,
  p_has_pm      boolean,
  p_pm_timein_start   text,
  p_pm_timein_cutoff  text,
  p_pm_timeout_start  text,
  p_pm_timeout_cutoff text,
  p_status       text DEFAULT 'upcoming'
) RETURNS public.events LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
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
    created_by, status
  ) VALUES (
    v_event_id, p_event_name, p_description, p_event_date, p_venue,
    p_has_am::int, p_am_timein_start, p_am_timein_cutoff, p_am_timeout_start, p_am_timeout_cutoff,
    p_has_pm::int, p_pm_timein_start, p_pm_timein_cutoff, p_pm_timeout_start, p_pm_timeout_cutoff,
    v_profile_id, p_status
  )
  RETURNING * INTO v_row;

  -- Fan out a notification to all active users (parity with the Flask route).
  INSERT INTO public.notifications (user_id, type, title, message, link)
  SELECT u.id, 'event', p_event_name,
         p_event_date || ' • ' || COALESCE(NULLIF(p_venue, ''), 'TBA'),
         '/events/' || v_event_id
  FROM public.users u
  WHERE u.is_active = 1 AND u.id <> v_profile_id;

  GET DIAGNOSTICS v_notified = ROW_COUNT;

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'create_event', 'Created ' || v_event_id || ' (notified ' || v_notified || ')');

  RETURN v_row;
END; $$;

-- record_scan ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_scan(
  p_student_id    text,
  p_event_id      text,
  p_session_type  text,
  p_scan_time     text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_student    record;
  v_event      record;
  v_scanned_at timestamptz;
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

  SELECT * INTO v_event FROM public.events WHERE event_id = p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event not found'; END IF;
  IF v_event.status IN ('cancelled','completed') THEN RAISE EXCEPTION 'Event closed'; END IF;

  v_scanned_at := CASE WHEN p_scan_time IS NOT NULL THEN p_scan_time::timestamptz ELSE now() END;
  v_date       := v_scanned_at::date;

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
  IF v_start IS NOT NULL AND to_char(v_scanned_at,'HH24:MI') < v_start THEN
    RAISE EXCEPTION '% has not started yet', p_session_type;
  END IF;

  v_status := CASE WHEN v_cutoff IS NOT NULL AND to_char(v_scanned_at,'HH24:MI') > v_cutoff THEN 'Late' ELSE 'Present' END;

  -- dedup check (unique index would throw anyway; friendlier message)
  SELECT count(*) INTO v_cnt FROM public.attendance
    WHERE student_id = p_student_id AND event_id = p_event_id
      AND session_type = p_session_type AND attendance_date = v_date;
  IF v_cnt > 0 THEN RAISE EXCEPTION 'Already scanned for %', p_session_type; END IF;

  INSERT INTO public.attendance (
    record_id, student_id, student_name, section, event_id, session_type,
    scan_time, attendance_date, scanned_by, status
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
    v_status
  );

  PERFORM public.update_attendance_summary(p_student_id, p_event_id);

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'scan_qr',
          'Scanned ' || v_student.first_name || ' ' || v_student.last_name || ' for ' || p_session_type);

  RETURN jsonb_build_object(
    'status',   'ok',
    'student_name', v_student.first_name || ' ' || v_student.last_name,
    'section',  v_student.section,
    'session_type',   p_session_type,
    'attendance_status', v_status
  );
END; $$;

-- assign_officer -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_officer(
  p_student_id text, p_role text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_target_id int; v_profile_id int := public.current_profile_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  SELECT id INTO v_target_id FROM public.users WHERE student_id = p_student_id AND is_active = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Student not found'; END IF;

  -- A profile can have only one active role; assigning replaces the previous role.
  UPDATE public.officer_roles
    SET is_active = 0
    WHERE user_id = v_target_id AND is_active = 1;

  INSERT INTO public.officer_roles (user_id, role, assigned_by, is_active)
  VALUES (v_target_id, p_role, v_profile_id, 1)
  ON CONFLICT (user_id, role) DO UPDATE SET is_active = 1, assigned_by = EXCLUDED.assigned_by;

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'assign_officer', p_student_id || ' -> ' || p_role);

  RETURN true;
END; $$;

-- remove_officer -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_officer(
  p_user_id int, p_role text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_profile_id int := public.current_profile_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  UPDATE public.officer_roles SET is_active = 0 WHERE user_id = p_user_id AND is_active = 1;
  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'remove_officer', 'user_id=' || p_user_id || ' role=' || p_role);
  RETURN true;
END; $$;

-- verify_user ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_user(p_user_id int)
  RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_profile_id int := public.current_profile_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  UPDATE public.users SET is_verified = 1, email_verification_token = NULL, email_verified_at = now()::text
    WHERE id = p_user_id AND is_active = 1;
  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'verify_manual', 'Manually verified user id=' || p_user_id);
  RETURN true;
END; $$;

-- delete_user_local ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_user_local(p_user_id int)
  RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_student_id text;
  v_target_admin boolean;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  SELECT student_id, is_admin = 1 INTO v_student_id, v_target_admin
    FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;

  IF v_student_id = 'ADMIN001' THEN
    IF (SELECT count(*) FROM public.users WHERE is_admin = 1 AND is_active = 1) <= 1 THEN
      RAISE EXCEPTION 'Cannot delete the last admin';
    END IF;
  END IF;

  -- cascade cleanup (skip audit_logs FK)
  DELETE FROM public.officer_roles      WHERE user_id = p_user_id;
  DELETE FROM public.attendance         WHERE student_id = v_student_id;
  DELETE FROM public.attendance_summary WHERE student_id = v_student_id;
  DELETE FROM public.notifications      WHERE user_id = p_user_id;
  DELETE FROM public.users              WHERE id = p_user_id;
  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'delete_user', 'Deleted ' || v_student_id || ' (id ' || p_user_id || ')');
  RETURN true;
END; $$;

COMMIT;