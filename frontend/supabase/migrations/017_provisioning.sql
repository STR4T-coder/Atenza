-- ============================================================================
-- 017_provisioning.sql
--
-- PHASE 3 — super-admin provisioning of organizations and their members/admins.
--
-- These are the DB-side (JWT/PostgREST) provisioning surface. The Flask
-- super-admin console performs the SAME operations via its owner connection
-- (Flask has no auth.uid(), so it cannot call these RPCs), gated by the Flask
-- session's is_super_admin flag.
--
-- Authorization:
--   * create_organization / set_organization_active / list_organizations(all)
--     -> super admin only;
--   * add_org_member / remove_org_member / set_membership_admin
--     -> super admin, OR an admin of the target org.
--   * list_my_organizations -> any authenticated user.
--
-- Idempotent (CREATE OR REPLACE). Apply with:
--   psql -f frontend/supabase/migrations/017_provisioning.sql
-- ============================================================================
BEGIN;

-- ======================== list_my_organizations =============================

CREATE OR REPLACE FUNCTION public.list_my_organizations()
 RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', o.id, 'name', o.name, 'slug', o.slug, 'is_active', o.is_active,
           'is_admin', m.is_admin, 'current', (o.id = public.current_org_id())
         ) ORDER BY o.name), '[]'::jsonb)
  FROM public.memberships m
  JOIN public.organizations o ON o.id = m.org_id
  WHERE m.user_id = public.current_profile_id() AND m.status = 'active';
$$;

-- ======================== list_organizations ================================

CREATE OR REPLACE FUNCTION public.list_organizations()
 RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'name'), '[]'::jsonb)
  FROM (
    SELECT jsonb_build_object(
             'id', o.id, 'name', o.name, 'slug', o.slug, 'is_active', o.is_active,
             'members', (SELECT count(*) FROM public.memberships m
                          WHERE m.org_id = o.id AND m.status = 'active'),
             'events',  (SELECT count(*) FROM public.events e WHERE e.org_id = o.id)
           ) AS x
    FROM public.organizations o
    WHERE public.current_is_super_admin()
       OR EXISTS (SELECT 1 FROM public.memberships m
                   WHERE m.user_id = public.current_profile_id() AND m.org_id = o.id)
  ) q;
$$;

-- ======================== create_organization ===============================

CREATE OR REPLACE FUNCTION public.create_organization(p_name text, p_slug text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row  public.organizations%ROWTYPE;
  v_slug text;
BEGIN
  IF NOT public.current_is_super_admin() THEN RAISE EXCEPTION 'Super admin only'; END IF;
  IF COALESCE(trim(p_name), '') = '' THEN RAISE EXCEPTION 'Organization name is required'; END IF;

  v_slug := lower(regexp_replace(COALESCE(NULLIF(trim(p_slug), ''), p_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF v_slug = '' THEN RAISE EXCEPTION 'Invalid slug'; END IF;
  IF EXISTS (SELECT 1 FROM public.organizations WHERE slug = v_slug) THEN
    RAISE EXCEPTION 'Organization slug already exists';
  END IF;

  INSERT INTO public.organizations (name, slug) VALUES (trim(p_name), v_slug)
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (public.current_profile_id(), 'create_organization', v_row.id || ' ' || v_row.name, v_row.id);

  RETURN jsonb_build_object('id', v_row.id, 'name', v_row.name, 'slug', v_row.slug, 'is_active', v_row.is_active);
END; $$;

-- ======================== set_organization_active ===========================

CREATE OR REPLACE FUNCTION public.set_organization_active(p_org_id integer, p_active boolean)
 RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.current_is_super_admin() THEN RAISE EXCEPTION 'Super admin only'; END IF;

  UPDATE public.organizations SET is_active = p_active WHERE id = p_org_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization not found'; END IF;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (public.current_profile_id(), 'set_organization_active',
          'org ' || p_org_id || ' active=' || p_active, p_org_id);
  RETURN true;
END; $$;

-- ======================== add_org_member ====================================

CREATE OR REPLACE FUNCTION public.add_org_member(p_org_id integer, p_student_id text, p_is_admin boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id int;
  v_org     public.organizations%ROWTYPE;
BEGIN
  IF NOT (public.current_is_super_admin()
          OR (public.current_is_admin() AND p_org_id = public.current_org_id())) THEN
    RAISE EXCEPTION 'Not authorized for this organization';
  END IF;

  SELECT * INTO v_org FROM public.organizations WHERE id = p_org_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization not found'; END IF;

  SELECT id INTO v_user_id FROM public.users WHERE student_id = p_student_id AND is_active = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Student not found'; END IF;

  INSERT INTO public.memberships (user_id, org_id, is_admin, status)
  VALUES (v_user_id, p_org_id, p_is_admin, 'active')
  ON CONFLICT (user_id, org_id) DO UPDATE SET is_admin = EXCLUDED.is_admin, status = 'active';

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (public.current_profile_id(), 'add_org_member',
          'user ' || p_student_id || ' -> org ' || p_org_id || ' admin=' || p_is_admin, p_org_id);

  RETURN jsonb_build_object('ok', true, 'user_id', v_user_id, 'org_id', p_org_id, 'is_admin', p_is_admin);
END; $$;

-- ======================== remove_org_member =================================

CREATE OR REPLACE FUNCTION public.remove_org_member(p_org_id integer, p_user_id integer)
 RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_admin  boolean;
  v_admins    int;
BEGIN
  IF NOT (public.current_is_super_admin()
          OR (public.current_is_admin() AND p_org_id = public.current_org_id())) THEN
    RAISE EXCEPTION 'Not authorized for this organization';
  END IF;

  SELECT is_admin INTO v_is_admin FROM public.memberships
    WHERE user_id = p_user_id AND org_id = p_org_id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found'; END IF;

  IF v_is_admin THEN
    SELECT count(*) INTO v_admins FROM public.memberships
      WHERE org_id = p_org_id AND is_admin AND status = 'active';
    IF v_admins <= 1 THEN RAISE EXCEPTION 'Cannot remove the last admin of this organization'; END IF;
  END IF;

  DELETE FROM public.memberships WHERE user_id = p_user_id AND org_id = p_org_id;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (public.current_profile_id(), 'remove_org_member',
          'user_id=' || p_user_id || ' from org ' || p_org_id, p_org_id);
  RETURN true;
END; $$;

-- ======================== set_membership_admin ==============================

CREATE OR REPLACE FUNCTION public.set_membership_admin(p_org_id integer, p_user_id integer, p_is_admin boolean)
 RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admins int;
BEGIN
  IF NOT (public.current_is_super_admin()
          OR (public.current_is_admin() AND p_org_id = public.current_org_id())) THEN
    RAISE EXCEPTION 'Not authorized for this organization';
  END IF;

  IF NOT p_is_admin THEN
    IF EXISTS (SELECT 1 FROM public.memberships
                WHERE user_id = p_user_id AND org_id = p_org_id AND is_admin AND status = 'active') THEN
      SELECT count(*) INTO v_admins FROM public.memberships
        WHERE org_id = p_org_id AND is_admin AND status = 'active';
      IF v_admins <= 1 THEN RAISE EXCEPTION 'Cannot demote the last admin of this organization'; END IF;
    END IF;
  END IF;

  UPDATE public.memberships SET is_admin = p_is_admin
    WHERE user_id = p_user_id AND org_id = p_org_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found'; END IF;

  INSERT INTO public.audit_logs (user_id, action, details, org_id)
  VALUES (public.current_profile_id(), 'set_membership_admin',
          'user_id=' || p_user_id || ' org=' || p_org_id || ' admin=' || p_is_admin, p_org_id);
  RETURN true;
END; $$;

COMMIT;
