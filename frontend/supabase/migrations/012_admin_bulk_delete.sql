-- ============================================================================
-- 012_admin_bulk_delete.sql
--
-- Admin-only delete paths for the SPA Admin page, mirroring the Flask
-- /api/admin/delete-user, /api/admin/delete-users, /api/admin/delete-all-members
-- and /api/admin/delete-all-roles endpoints:
--
--   * delete_user_local(p_user_id) -> bool   (re-created here; 001's version
--       failed with a FK violation for any member with audit/scanned history)
--   * delete_all_members() -> int
--       Hard-deletes every MEMBER account (users where is_admin = 0). Admin
--       accounts, ADMIN001 and the caller's own profile are preserved.
--   * delete_all_roles() -> int
--       Removes every officer_roles row. Member accounts are untouched.
--
-- WHY THE EXTRA UPDATES: the canonical DB has FKs users <- attendance.scanned_by,
-- events.created_by, announcements.created_by, officer_roles.assigned_by,
-- report_exports.generated_by, audit_logs.user_id. A plain DELETE from users
-- therefore fails for anyone who scanned attendance / created content. We
-- re-point those ownership columns at the ACTING ADMIN (content that other
-- students depend on survives) and delete only the member's own rows. This is
-- the same behaviour as Flask's _purge_user_row().
--
-- Both are SECURITY DEFINER and gated by current_is_admin() (007); RLS is
-- unchanged. Idempotent: CREATE OR REPLACE. Apply with:
--   psql -f frontend/supabase/migrations/012_admin_bulk_delete.sql
-- ============================================================================
BEGIN;

-- purge_member_row: shared internal helper (one row per member) ---------------
CREATE OR REPLACE FUNCTION public.purge_member_row(p_user_id int, p_reassign_to int)
  RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_student_id text;
BEGIN
  SELECT student_id INTO v_student_id FROM public.users WHERE id = p_user_id;
  IF v_student_id IS NULL THEN RETURN; END IF;

  -- re-point content that other members depend on to the acting admin
  UPDATE public.attendance         SET scanned_by   = p_reassign_to WHERE scanned_by   = p_user_id;
  UPDATE public.events             SET created_by   = p_reassign_to WHERE created_by   = p_user_id;
  UPDATE public.announcements      SET created_by   = p_reassign_to WHERE created_by   = p_user_id;
  UPDATE public.officer_roles      SET assigned_by  = p_reassign_to WHERE assigned_by  = p_user_id;
  UPDATE public.report_exports     SET generated_by = p_reassign_to WHERE generated_by = p_user_id;

  -- delete the member's own rows, then the account
  DELETE FROM public.officer_roles      WHERE user_id    = p_user_id;
  DELETE FROM public.attendance         WHERE student_id = v_student_id;
  DELETE FROM public.attendance_summary WHERE student_id = v_student_id;
  DELETE FROM public.notifications      WHERE user_id    = p_user_id;
  DELETE FROM public.audit_logs         WHERE user_id    = p_user_id;
  DELETE FROM public.users              WHERE id         = p_user_id;
END; $$;

-- delete_user_local (re-created with FK-safe purge) ---------------------------
CREATE OR REPLACE FUNCTION public.delete_user_local(p_user_id int)
  RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_student_id text;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  SELECT student_id INTO v_student_id FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;

  IF v_student_id = 'ADMIN001'
     AND (SELECT count(*) FROM public.users WHERE is_admin = 1 AND is_active = 1) <= 1 THEN
    RAISE EXCEPTION 'Cannot delete the last admin';
  END IF;

  PERFORM public.purge_member_row(p_user_id, v_profile_id);

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'delete_user', 'Deleted ' || v_student_id || ' (id ' || p_user_id || ')');
  RETURN true;
END; $$;

-- delete_all_members (set-based: one statement per table, not per user) ------
CREATE OR REPLACE FUNCTION public.delete_all_members()
  RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_ids        int[];
  v_sids       text[];
  v_deleted    int := 0;
  v_skipped    int := 0;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  SELECT array_agg(id), array_agg(student_id)
    INTO v_ids, v_sids
    FROM public.users
   WHERE COALESCE(is_admin, 0) = 0
     AND id <> v_profile_id
     AND student_id <> 'ADMIN001';

  SELECT count(*) INTO v_skipped
    FROM public.users
   WHERE COALESCE(is_admin, 0) = 0
     AND (id = v_profile_id OR student_id = 'ADMIN001');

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

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'delete_all_members',
          'Deleted ' || v_deleted || ' member account(s); ' || v_skipped || ' preserved');

  RETURN v_deleted;
END; $$;

-- delete_all_roles -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_all_roles()
  RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_removed    int := 0;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  DELETE FROM public.officer_roles;
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'delete_all_roles',
          'Deleted ' || v_removed || ' officer role assignment(s)');

  RETURN v_removed;
END; $$;

COMMIT;
