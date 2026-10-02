-- 011_scan_owner_required.sql
--
-- Hardens attendance.scanned_by so the per-officer scan history (ScanPage
-- loadRecent, which filters .eq('scanned_by', profile.id) for non-admins) can
-- never SILENTLY drop rows.
--
-- Why NOT NULL:
--   Previously the column was nullable. A row written without an owner would
--   store NULL and become invisible in EVERY officer's history while still
--   counting in admin totals -- a silent, hard-to-spot drift. NOT NULL turns
--   that into a loud insert failure instead.
--
-- Safe because both write lanes already supply the owner:
--   - record_scan() RPC        -> v_profile_id := public.current_profile_id()
--   - Flask POST /api/scan-qr  -> session['user_id']
--   attendance has no triggers, so there is no hidden third writer.
--
-- The DO block below refuses to apply if unattributed rows have appeared since,
-- so this is safe to re-run on a live database.

DO $$
DECLARE v_nulls integer;
BEGIN
  SELECT count(*) INTO v_nulls FROM public.attendance WHERE scanned_by IS NULL;
  IF v_nulls > 0 THEN
    RAISE EXCEPTION
      'attendance has % row(s) with NULL scanned_by; attribute them before applying', v_nulls;
  END IF;
END $$;

ALTER TABLE public.attendance ALTER COLUMN scanned_by SET NOT NULL;