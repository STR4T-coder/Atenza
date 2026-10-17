-- ============================================================================
-- 016_org_scoped_rls.sql
--
-- PHASE 2a — the multi-tenant ISOLATION BOUNDARY.
--
-- Makes "admin/officer" mean *of the active org* (users.org_id) and scopes every
-- RLS policy to org_id = current_org_id(), with a global super-admin bypass.
-- After this migration no org can read or write another org's rows through the
-- SPA/PostgREST. Flask talks to Postgres as the table owner and is unaffected.
--
-- Verified by: frontend/scripts/verify-tenant-isolation.mjs
--
-- NOT in this file (016b): stamping org_id inside RPC bodies (create_event,
-- record_scan, update_attendance_summary, assign_officer, bulk_import, reviews)
-- so writes land in the caller's org. Until then those inserts fall back to the
-- DIGITS default — a correctness gap, not a cross-tenant read leak.
--
-- Idempotent (CREATE OR REPLACE / DROP POLICY IF EXISTS + CREATE).
-- Apply with: psql -f frontend/supabase/migrations/016_org_scoped_rls.sql
-- ============================================================================
BEGIN;

-- ======================== ORG-SCOPED HELPERS ================================

-- Admin of the ACTIVE org, or the platform super admin.
CREATE OR REPLACE FUNCTION public.current_is_admin()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.current_is_super_admin() OR COALESCE(
      (SELECT m.is_admin
         FROM public.users u
         JOIN public.memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        WHERE u.auth_user_id = auth.uid()::text
          AND u.is_active = 1
          AND m.status = 'active'
        LIMIT 1),
      false
    ) OR EXISTS (
      SELECT 1
        FROM public.officer_roles r
        JOIN public.users u ON u.id = r.user_id
       WHERE u.auth_user_id = auth.uid()::text
         AND u.is_active = 1
         AND r.is_active = 1
         AND r.org_id = u.org_id
         AND r.role IN ('President', 'Vice President', 'PIO', 'Deputy PIO')
    );
$$;

-- Officer in the ACTIVE org (an actual officer_roles row). Super admin is NOT
-- folded in here — it is granted explicitly where broader access is intended.
CREATE OR REPLACE FUNCTION public.current_is_officer()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
      SELECT 1
        FROM public.officer_roles r
        JOIN public.users u ON u.id = r.user_id
       WHERE u.auth_user_id = auth.uid()::text
         AND u.is_active = 1
         AND r.is_active = 1
         AND r.org_id = u.org_id
    );
$$;

-- Event management: super admin, active-org admin, or active-org senior role.
CREATE OR REPLACE FUNCTION public.can_create_events()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.current_is_super_admin() OR COALESCE(
      (SELECT m.is_admin
         FROM public.users u
         JOIN public.memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        WHERE u.auth_user_id = auth.uid()::text
          AND u.is_active = 1
          AND m.status = 'active'
        LIMIT 1),
      false
    ) OR EXISTS (
      SELECT 1
        FROM public.officer_roles r
        JOIN public.users u ON u.id = r.user_id
       WHERE u.auth_user_id = auth.uid()::text
         AND u.is_active = 1
         AND r.is_active = 1
         AND r.org_id = u.org_id
         AND r.role IN (
           'President', 'Vice President', 'Secretary', 'Deputy Secretary',
           'Treasurer', 'Deputy Treasurer', 'Auditor', 'Deputy Auditor',
           'PIO', 'Deputy PIO'
         )
    );
$$;

-- Is p_user_id an active member of p_org_id? SECURITY DEFINER so policies that
-- call it don't hit memberships RLS mid-expression.
CREATE OR REPLACE FUNCTION public.is_member_of_org(p_user_id int, p_org_id int)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
      SELECT 1 FROM public.memberships
       WHERE user_id = p_user_id AND org_id = p_org_id AND status = 'active'
    );
$$;

-- ======================== POLICIES: users ===================================

DROP POLICY IF EXISTS users_select ON public.users;
CREATE POLICY users_select ON public.users
  FOR SELECT USING (
    auth.uid()::text = auth_user_id
    OR public.current_is_super_admin()
    OR (public.current_is_admin() AND public.is_member_of_org(public.users.id, public.current_org_id()))
  );

DROP POLICY IF EXISTS users_update ON public.users;
CREATE POLICY users_update ON public.users
  FOR UPDATE USING (
    auth.uid()::text = auth_user_id
    OR public.current_is_super_admin()
    OR (public.current_is_admin() AND public.is_member_of_org(public.users.id, public.current_org_id()))
  );

DROP POLICY IF EXISTS users_delete ON public.users;
CREATE POLICY users_delete ON public.users
  FOR DELETE USING (
    public.current_is_super_admin()
    OR (public.current_is_admin() AND public.is_member_of_org(public.users.id, public.current_org_id()))
  );

-- ======================== POLICIES: officer_roles ===========================

DROP POLICY IF EXISTS officer_roles_all ON public.officer_roles;
CREATE POLICY officer_roles_all ON public.officer_roles
  FOR ALL
  USING     (public.current_is_super_admin() OR (public.current_is_admin() AND org_id = public.current_org_id()))
  WITH CHECK (public.current_is_super_admin() OR (public.current_is_admin() AND org_id = public.current_org_id()));

-- ======================== POLICIES: events ==================================

DROP POLICY IF EXISTS events_select ON public.events;
CREATE POLICY events_select ON public.events
  FOR SELECT USING (
    public.current_is_super_admin() OR org_id = public.current_org_id()
  );

DROP POLICY IF EXISTS events_insert ON public.events;
CREATE POLICY events_insert ON public.events
  FOR INSERT WITH CHECK (
    public.current_is_super_admin()
    OR (public.can_create_events() AND org_id = public.current_org_id())
  );

DROP POLICY IF EXISTS events_update ON public.events;
CREATE POLICY events_update ON public.events
  FOR UPDATE
  USING     (public.current_is_super_admin() OR (public.can_create_events() AND org_id = public.current_org_id()))
  WITH CHECK (public.current_is_super_admin() OR (public.can_create_events() AND org_id = public.current_org_id()));

DROP POLICY IF EXISTS events_delete ON public.events;
CREATE POLICY events_delete ON public.events
  FOR DELETE USING (
    public.current_is_super_admin()
    OR (public.can_create_events() AND org_id = public.current_org_id())
  );

-- ======================== POLICIES: attendance ==============================

DROP POLICY IF EXISTS attendance_select ON public.attendance;
CREATE POLICY attendance_select ON public.attendance
  FOR SELECT USING (
    student_id = public.current_student_id()
    OR public.current_is_super_admin()
    OR ((public.current_is_officer() OR public.current_is_admin()) AND org_id = public.current_org_id())
  );

-- ======================== POLICIES: attendance_summary ======================

DROP POLICY IF EXISTS summary_select ON public.attendance_summary;
CREATE POLICY summary_select ON public.attendance_summary
  FOR SELECT USING (
    student_id = public.current_student_id()
    OR public.current_is_super_admin()
    OR ((public.current_is_officer() OR public.current_is_admin()) AND org_id = public.current_org_id())
  );

-- ======================== POLICIES: announcements ===========================

DROP POLICY IF EXISTS announcements_select ON public.announcements;
CREATE POLICY announcements_select ON public.announcements
  FOR SELECT USING (
    public.current_is_super_admin() OR org_id = public.current_org_id()
  );

DROP POLICY IF EXISTS announcements_officer ON public.announcements;
CREATE POLICY announcements_officer ON public.announcements
  FOR ALL
  USING     (public.current_is_super_admin() OR (public.can_create_events() AND org_id = public.current_org_id()))
  WITH CHECK (public.current_is_super_admin() OR (public.can_create_events() AND org_id = public.current_org_id()));

-- ======================== POLICIES: audit_logs ==============================

DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT USING (
    public.current_is_super_admin()
    OR (public.current_is_admin() AND (org_id = public.current_org_id() OR org_id IS NULL))
  );

-- ======================== POLICIES: report_exports ==========================

DROP POLICY IF EXISTS exports_select ON public.report_exports;
CREATE POLICY exports_select ON public.report_exports
  FOR SELECT USING (
    public.current_is_super_admin()
    OR ((public.current_is_officer() OR public.current_is_admin())
        AND (org_id = public.current_org_id() OR org_id IS NULL))
  );

-- ======================== POLICIES: offline queue (010) =====================

DROP POLICY IF EXISTS sync_attempts_select_own ON public.attendance_sync_attempts;
CREATE POLICY sync_attempts_select_own ON public.attendance_sync_attempts
  FOR SELECT USING (
    student_id = public.current_student_id()
    OR public.current_is_super_admin()
    OR ((public.current_is_officer() OR public.current_is_admin()) AND org_id = public.current_org_id())
  );

DROP POLICY IF EXISTS reviews_select_officer ON public.duplicate_scan_reviews;
CREATE POLICY reviews_select_officer ON public.duplicate_scan_reviews
  FOR SELECT USING (
    public.current_is_super_admin()
    OR ((public.current_is_officer() OR public.current_is_admin()) AND org_id = public.current_org_id())
  );

DROP POLICY IF EXISTS reviews_resolve_officer ON public.duplicate_scan_reviews;
CREATE POLICY reviews_resolve_officer ON public.duplicate_scan_reviews
  FOR UPDATE USING (
    public.current_is_super_admin()
    OR ((public.current_is_officer() OR public.current_is_admin()) AND org_id = public.current_org_id())
  );

-- ======================== POLICIES: memberships =============================
-- Re-scope the 015 policies: an org admin manages memberships of the active org.

DROP POLICY IF EXISTS memberships_select ON public.memberships;
CREATE POLICY memberships_select ON public.memberships
  FOR SELECT USING (
    user_id = public.current_profile_id()
    OR public.current_is_super_admin()
    OR (public.current_is_admin() AND org_id = public.current_org_id())
  );

DROP POLICY IF EXISTS memberships_write ON public.memberships;
CREATE POLICY memberships_write ON public.memberships
  FOR ALL
  USING     (public.current_is_super_admin() OR (public.current_is_admin() AND org_id = public.current_org_id()))
  WITH CHECK (public.current_is_super_admin() OR (public.current_is_admin() AND org_id = public.current_org_id()));

COMMIT;
