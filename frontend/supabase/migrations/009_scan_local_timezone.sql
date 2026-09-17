-- ============================================================================
-- 009_scan_local_timezone.sql
-- Treat event dates and scan windows as Philippine local calendar/time values.
-- The database stores scan timestamps as timestamptz, whose default date/time
-- rendering can be UTC and incorrectly reject local event-day scans.
-- ============================================================================
BEGIN;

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

  SELECT * INTO v_event FROM public.events WHERE event_id = p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event not found'; END IF;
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
    'status', 'ok',
    'student_name', v_student.first_name || ' ' || v_student.last_name,
    'section', v_student.section,
    'session_type', p_session_type,
    'attendance_status', v_status
  );
END; $$;

COMMIT;
