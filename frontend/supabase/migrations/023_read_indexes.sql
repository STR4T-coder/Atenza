-- Additive indexes for the most frequent first-page queries. Run off-peak.
-- Abort quickly rather than queuing behind a busy attendance writer.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';
create index if not exists idx_events_org_date_id
  on public.events (org_id, event_date desc, id desc);
create index if not exists idx_attendance_student_recent
  on public.attendance (org_id, student_id, scan_time desc);
create index if not exists idx_attendance_event_recent
  on public.attendance (event_id, scan_time desc);
create index if not exists idx_notifications_unread_recent
  on public.notifications (org_id, user_id, created_at desc) where is_read = 0;
commit;
