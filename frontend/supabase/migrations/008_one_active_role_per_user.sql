-- Enforce one active officer role per user.
BEGIN;

-- Keep the newest active assignment when legacy data contains duplicates.
WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY user_id
           ORDER BY assigned_at DESC NULLS LAST, id DESC
         ) AS role_rank
  FROM public.officer_roles
  WHERE is_active = 1
)
UPDATE public.officer_roles AS roles
SET is_active = 0
FROM ranked
WHERE roles.id = ranked.id
  AND ranked.role_rank > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_officer_roles_one_active_user
  ON public.officer_roles (user_id)
  WHERE is_active = 1;

CREATE OR REPLACE FUNCTION public.assign_officer(
  p_student_id text, p_role text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_target_id int;
  v_profile_id int := public.current_profile_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  SELECT id INTO v_target_id
  FROM public.users
  WHERE student_id = p_student_id AND is_active = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Student not found'; END IF;

  UPDATE public.officer_roles
  SET is_active = 0
  WHERE user_id = v_target_id AND is_active = 1;

  INSERT INTO public.officer_roles (user_id, role, assigned_by, is_active)
  VALUES (v_target_id, p_role, v_profile_id, 1)
  ON CONFLICT (user_id, role) DO UPDATE
    SET is_active = 1, assigned_by = EXCLUDED.assigned_by,
        assigned_at = CURRENT_TIMESTAMP::text;

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'assign_officer', p_student_id || ' -> ' || p_role);
  RETURN true;
END; $$;

CREATE OR REPLACE FUNCTION public.remove_officer(
  p_user_id int, p_role text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;
  UPDATE public.officer_roles
  SET is_active = 0
  WHERE user_id = p_user_id AND is_active = 1;
  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'remove_officer', 'user_id=' || p_user_id || ' role=' || p_role);
  RETURN true;
END; $$;

COMMIT;
