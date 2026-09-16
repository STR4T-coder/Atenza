-- ============================================================================
-- 007_role_access.sql
-- Give the designated senior officer roles admin-panel access while keeping
-- unassigned users limited to event browsing and their own QR code.
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.current_is_admin()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE(
      (SELECT is_admin = 1
       FROM public.users
       WHERE auth_user_id = auth.uid()::text
       LIMIT 1),
      false
    ) OR EXISTS (
      SELECT 1
      FROM public.officer_roles r
      JOIN public.users u ON u.id = r.user_id
      WHERE u.auth_user_id = auth.uid()::text
        AND u.is_active = 1
        AND r.is_active = 1
        AND r.role IN ('President', 'Vice President', 'PIO', 'Deputy PIO')
    );
$$;

COMMIT;