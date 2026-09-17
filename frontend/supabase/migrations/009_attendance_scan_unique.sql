-- Enforce one attendance row per (student, event, session, date).
-- Mirrors the index the Flask app creates ad hoc in init_db()
-- (app.py: attendance_scan_unique). Migrations are the source of truth, so
-- fresh/migration-only environments need this explicitly. It also backs the
-- record_scan RPC and /api/scan-qr dedupe (returns 409 / already_scanned).
BEGIN;

-- Keep the earliest scan when legacy data already contains duplicates for the
-- same (student, event, session, date); otherwise CREATE UNIQUE INDEX fails.
WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY student_id, event_id, session_type, attendance_date
           ORDER BY scan_time ASC NULLS LAST, id ASC
         ) AS scan_rank
  FROM public.attendance
)
DELETE FROM public.attendance AS a
USING ranked
WHERE a.id = ranked.id
  AND ranked.scan_rank > 1;

CREATE UNIQUE INDEX IF NOT EXISTS attendance_scan_unique
  ON public.attendance (student_id, event_id, session_type, attendance_date);

COMMIT;
