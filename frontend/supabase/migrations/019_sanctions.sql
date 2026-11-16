-- ============================================================================
-- 019_sanctions.sql
--
-- Sanctions: 50-peso penalty for a missed/incomplete event attendance.
-- Only President, Treasurer, Auditor and their deputies (plus admins) may
-- generate/manage sanctions; every student can read their own.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.sanctions (
  id          serial PRIMARY KEY,
  sanction_id text UNIQUE NOT NULL,
  user_id     int NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  student_id  text NOT NULL,
  event_id    text NOT NULL REFERENCES public.events(event_id) ON DELETE CASCADE,
  amount      numeric(10,2) NOT NULL DEFAULT 50.00,
  reason      text NOT NULL DEFAULT 'Incomplete or absent attendance',
  status      text NOT NULL DEFAULT 'unpaid',
  org_id      int NOT NULL REFERENCES public.organizations(id),
  created_by  int REFERENCES public.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, event_id)
);

ALTER TABLE public.sanctions ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_manage_sanctions()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.current_is_super_admin() OR public.current_is_admin() OR EXISTS (
      SELECT 1
        FROM public.officer_roles r
        JOIN public.users u ON u.id = r.user_id
       WHERE u.auth_user_id = auth.uid()::text
         AND u.is_active = 1
         AND r.is_active = 1
         AND r.org_id = u.org_id
         AND r.role IN ('President', 'Treasurer', 'Deputy Treasurer', 'Auditor', 'Deputy Auditor')
    );
$$;

DROP POLICY IF EXISTS sanctions_select ON public.sanctions;
CREATE POLICY sanctions_select ON public.sanctions FOR SELECT
  USING (org_id = public.current_org_id()
         AND (public.current_is_super_admin() OR public.can_manage_sanctions()
              OR user_id = public.current_profile_id()));

DROP POLICY IF EXISTS sanctions_insert ON public.sanctions;
CREATE POLICY sanctions_insert ON public.sanctions FOR INSERT
  WITH CHECK (org_id = public.current_org_id() AND public.can_manage_sanctions());

DROP POLICY IF EXISTS sanctions_update ON public.sanctions;
CREATE POLICY sanctions_update ON public.sanctions FOR UPDATE
  USING (org_id = public.current_org_id() AND public.can_manage_sanctions())
  WITH CHECK (org_id = public.current_org_id() AND public.can_manage_sanctions());

CREATE OR REPLACE FUNCTION public.generate_sanctions(p_event_id text)
  RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org     int := public.current_org_id();
  v_profile int := public.current_profile_id();
  v_count   int := 0;
  v_user    record;
BEGIN
  IF NOT public.can_manage_sanctions() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE event_id = p_event_id AND org_id = v_org) THEN
    RAISE EXCEPTION 'Event not found';
  END IF;

  FOR v_user IN
    SELECT u.id, u.student_id
      FROM public.users u
     WHERE u.org_id = v_org
       AND u.is_active = 1
       AND COALESCE(u.is_admin, 0) = 0
       AND NOT EXISTS (SELECT 1 FROM public.officer_roles r
                        WHERE r.user_id = u.id AND r.is_active = 1)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.attendance_summary s
       WHERE s.student_id = v_user.student_id
         AND s.event_id = p_event_id
         AND s.overall_status = 'Present'
    ) THEN
      INSERT INTO public.sanctions (sanction_id, user_id, student_id, event_id, amount, org_id, created_by)
      VALUES ('SAN-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substr(md5(random()::text), 1, 2)),
              v_user.id, v_user.student_id, p_event_id, 50.00, v_org, v_profile)
      ON CONFLICT (user_id, event_id) DO NOTHING;
      IF FOUND THEN v_count := v_count + 1; END IF;
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (v_profile, 'generate_sanctions', v_count || ' sanctions for ' || p_event_id, v_org);
  RETURN v_count;
END; $$;

COMMIT;
