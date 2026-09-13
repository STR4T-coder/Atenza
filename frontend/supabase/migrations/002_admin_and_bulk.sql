-- ============================================================================
-- 002_admin_and_bulk.sql
-- Phase 4: admin helpers (officer permissions fix, user active toggle,
-- bulk profile import, profile claiming on self-register).
-- ============================================================================
BEGIN;

-- can_create_events(): add Deputy PIO (matches app.py FULL_ACCESS_ROLES)
CREATE OR REPLACE FUNCTION public.can_create_events()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.current_is_admin() OR EXISTS (
      SELECT 1 FROM public.officer_roles
      WHERE user_id = public.current_profile_id()
        AND is_active = 1
        AND role IN (
          'President','Vice President','Secretary','Deputy Secretary',
          'Treasurer','Deputy Treasurer','Auditor','Deputy Auditor',
          'PIO','Deputy PIO'
        )
    );
$$;

-- set_user_active -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_user_active(p_user_id int, p_active boolean)
  RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_profile_id int := public.current_profile_id();
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  IF NOT p_active AND EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id AND is_admin = 1) THEN
    IF (SELECT count(*) FROM public.users WHERE is_admin = 1 AND is_active = 1) <= 1 THEN
      RAISE EXCEPTION 'Cannot deactivate the last admin';
    END IF;
  END IF;

  UPDATE public.users
    SET is_active = CASE WHEN p_active THEN 1 ELSE 0 END,
        updated_at = now()::text
    WHERE id = p_user_id;

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'set_user_active', 'user_id=' || p_user_id || ' active=' || p_active);
  RETURN true;
END; $$;

-- bulk_import_profiles --------------------------------------------------
-- Inserts profile rows without auth identities. Students later claim their
-- profile via claim_profile() when they self-register with the same
-- student_id (and matching email, if one was provided on import).
CREATE OR REPLACE FUNCTION public.bulk_import_profiles(p_rows jsonb)
  RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile_id int := public.current_profile_id();
  v_row jsonb;
  v_sid text; v_last text; v_first text; v_sec text; v_year text;
  v_gender text; v_email text; v_contact text; v_dob text;
  v_inserted int := 0; v_skipped int := 0; v_errors text[] := '{}';
  v_existing boolean;
BEGIN
  IF NOT public.current_is_admin() THEN RAISE EXCEPTION 'Admin only'; END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows)
  LOOP
    v_sid := COALESCE(v_row->>'student_id', '');
    IF v_sid !~ '^\d{7}$' THEN
      v_skipped := v_skipped + 1;
      v_errors := v_errors || ('Row: bad student_id ''' || v_sid || '''');
      CONTINUE;
    END IF;

    v_last  := COALESCE(v_row->>'last_name', '');
    v_first := COALESCE(v_row->>'first_name', '');
    IF v_last = '' OR v_first = '' THEN
      v_skipped := v_skipped + 1;
      v_errors := v_errors || ('Row ' || v_sid || ': missing name');
      CONTINUE;
    END IF;

    v_sec    := upper(COALESCE(v_row->>'section', ''));  IF v_sec    = '' THEN v_sec    := 'UNKNOWN'; END IF;
    v_year   := COALESCE(v_row->>'year_level', '');      IF v_year   = '' THEN v_year   := 'N/A'; END IF;
    v_gender := COALESCE(v_row->>'gender', '');          IF v_gender = '' THEN v_gender := 'N/A'; END IF;
    v_email   := COALESCE(v_row->>'email', '');
    v_contact := COALESCE(v_row->>'contact', '');
    v_dob     := COALESCE(v_row->>'date_of_birth', '');

    SELECT EXISTS (SELECT 1 FROM public.users WHERE student_id = v_sid) INTO v_existing;
    IF v_existing THEN
      v_skipped := v_skipped + 1;
      v_errors := v_errors || ('Row ' || v_sid || ': duplicate student_id');
      CONTINUE;
    END IF;

    INSERT INTO public.users (
      student_id, last_name, first_name, section, year_level, gender,
      date_of_birth, email, contact, password_hash, is_verified, is_active,
      is_admin, auth_user_id
    ) VALUES (
      v_sid, v_last, v_first, v_sec, v_year, v_gender,
      NULLIF(v_dob, ''), NULLIF(v_email, ''), NULLIF(v_contact, ''),
      NULL, 1, 1, 0, NULL
    );
    v_inserted := v_inserted + 1;
  END LOOP;

  INSERT INTO public.audit_logs (user_id, action, details)
  VALUES (v_profile_id, 'bulk_import',
          'Inserted ' || v_inserted || ' profiles, skipped ' || v_skipped);

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'skipped',  v_skipped,
    'errors',   to_jsonb(v_errors)
  );
END; $$;

-- claim_profile ---------------------------------------------------------
-- Links the current Supabase Auth identity to an unclaimed pre-imported
-- profile (auth_user_id IS NULL). Requires the signed-in JWT email to match
-- p_email, and the existing profile either has no email or the same one.
CREATE OR REPLACE FUNCTION public.claim_profile(p_student_id text, p_email text)
  RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid       text := auth.uid()::text;
  v_jwt_email text := lower(auth.jwt() ->> 'email');
  v_profile_id int;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF v_jwt_email <> lower(p_email) THEN RAISE EXCEPTION 'E-mail does not match your account'; END IF;

  SELECT id INTO v_profile_id FROM public.users
    WHERE student_id = p_student_id
      AND auth_user_id IS NULL
      AND is_active = 1
      AND (email IS NULL OR lower(email) = lower(p_email))
    LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'No unclaimed profile matches this student ID';
  END IF;

  UPDATE public.users SET
    auth_user_id      = v_uid,
    email             = COALESCE(email, p_email),
    is_verified       = CASE WHEN (auth.jwt() ->> 'email_confirmed_at') IS NOT NULL THEN 1 ELSE 0 END,
    email_verified_at = auth.jwt() ->> 'email_confirmed_at',
    updated_at        = now()::text
    WHERE id = v_profile_id;

  RETURN jsonb_build_object('claimed', true, 'user_id', v_profile_id);
END; $$;

COMMIT;