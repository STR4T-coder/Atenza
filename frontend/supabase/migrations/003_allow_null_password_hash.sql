-- ============================================================================
-- 003_allow_null_password_hash.sql
-- Supabase Auth owns login now; local users have no password hash.
-- ============================================================================
BEGIN;
ALTER TABLE public.users ALTER COLUMN password_hash DROP NOT NULL;
COMMIT;