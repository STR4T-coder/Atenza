-- ============================================================================
-- 006_google_link.sql
-- Adds link_google_identity(): attaches the current Supabase Auth identity
-- (typically from a Google/OAuth sign-in) to an existing public.users profile.
--
-- Security model (mirrors claim_profile in 002, hardened for OAuth):
--   * caller must be authenticated and carry a CONFIRMED email in the JWT
--     (Google identities always have email_confirmed_at; anything else refused)
--   * the JWT email must equal the email the caller passes in
--   * the profile must be unclaimed (auth_user_id IS NULL) or already theirs
--   * the profile's stored email, if any, must equal the OAuth email OR share
--     its domain (e.g. student@gmail.com vs student@school.edu.ph is refused)
--   * the UPDATE is conditional on auth_user_id IS NULL to survive races
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.link_google_identity(p_student_id text, p_email text)
  RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid          uuid := auth.uid();
  v_email        text;
  v_domain       text;
  v_confirmed_at timestamptz;
  v_profile_id   int;
  v_updated      int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Authoritative confirmation state comes from auth.users (SECURITY DEFINER
  -- can read it), NOT the JWT: GoTrue omits email_confirmed_at from tokens for
  -- admin-created users and only records it in user_metadata.
  SELECT lower(email), lower(split_part(email, '@', 2)), email_confirmed_at
    INTO v_email, v_domain, v_confirmed_at
    FROM auth.users WHERE id = v_uid;

  IF v_email IS NULL OR v_email = '' OR v_email <> lower(p_email) THEN
    RAISE EXCEPTION 'E-mail does not match your account';
  END IF;
  IF v_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'E-mail is not confirmed on your account';
  END IF;

  SELECT id INTO v_profile_id FROM public.users
    WHERE student_id = p_student_id
      AND is_active = 1
      AND (auth_user_id IS NULL OR auth_user_id = v_uid::text)
      AND (
        email IS NULL
        OR lower(email) = v_email
        OR lower(split_part(email, '@', 2)) = v_domain
      )
    LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'No unclaimed profile matches this student ID';
  END IF;

  -- unique index idx_users_auth_user_id = one identity owns at most one profile.
  IF EXISTS (SELECT 1 FROM public.users WHERE auth_user_id = v_uid::text AND id <> v_profile_id) THEN
    RAISE EXCEPTION 'This account is already linked to another profile';
  END IF;

  UPDATE public.users SET
    auth_user_id      = v_uid,
    email             = COALESCE(email, v_email),
    is_verified       = 1,
    email_verified_at = v_confirmed_at::text,
    updated_at        = now()::text
    WHERE id = v_profile_id
      AND (auth_user_id IS NULL OR auth_user_id = v_uid::text);

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Profile was already claimed by another account';
  END IF;

  RETURN jsonb_build_object('linked', true, 'user_id', v_profile_id);
END; $$;

COMMIT;