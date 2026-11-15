-- ============================================================================
-- 018_event_gate_admin_tier.sql
--
-- Aligns can_create_events() with the app tiers: only platform/org admins and
-- admin-tier officer roles (President, VP, PIO, Deputy PIO) may create, edit or
-- delete events. DIGITS officers and representatives keep scan/analytics access
-- but cannot manage events (matches Flask access_level() and the SPA).
-- ============================================================================
BEGIN;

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
         AND r.role IN ('President', 'Vice President', 'PIO', 'Deputy PIO')
    );
$$;

COMMIT;
