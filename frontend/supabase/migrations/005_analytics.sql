-- ============================================================================
-- 005_analytics.sql
-- Phase 5: analytics_data RPC mirroring the Flask /api/analytics/data queries +
-- is_class_rep_only gate used across officer views.
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.is_class_rep_only()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.officer_roles
                   WHERE user_id = public.current_profile_id() AND is_active = 1 AND role = 'Class Representative')
       AND NOT EXISTS (SELECT 1 FROM public.officer_roles
                       WHERE user_id = public.current_profile_id() AND is_active = 1 AND role <> 'Class Representative');
$$;

CREATE OR REPLACE FUNCTION public.analytics_data()
  RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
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
    GROUP BY e.event_id, e.event_name, e.event_date
  ) x;

  SELECT COALESCE(jsonb_agg(x ORDER BY x.cnt DESC), '[]'::jsonb) INTO v_sections
  FROM (
    SELECT section, COUNT(*) AS cnt,
           COALESCE(SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END), 0) AS present
    FROM public.attendance
    WHERE section IS NOT NULL
    GROUP BY section
    LIMIT 10
  ) x;

  SELECT COALESCE(jsonb_agg(x ORDER BY x.d ASC), '[]'::jsonb) INTO v_daily
  FROM (
    SELECT to_char(scan_time::timestamp::date, 'YYYY-MM-DD') AS d, COUNT(*)::int AS cnt
    FROM public.attendance
    WHERE scan_time::timestamp::date >= (CURRENT_DATE - INTERVAL '14 days')
    GROUP BY d
  ) x;

  SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) INTO v_sessions
  FROM (
    SELECT session_type, COUNT(*) AS cnt,
           COALESCE(SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END), 0) AS present,
           COALESCE(SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END), 0)    AS late
    FROM public.attendance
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
END; $$;

COMMIT;