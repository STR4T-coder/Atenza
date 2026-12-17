-- Fresh projects only. Do not run against the existing installation.
set local search_path = public, pg_catalog;
do $$ begin
  if exists (select from auth.users) or exists (
    select from pg_tables where schemaname = 'public'
  ) then raise exception 'Use an empty Supabase project before creating Auth users'; end if;
end $$;

create table users (
  id serial primary key, student_id text unique not null, last_name text not null,
  first_name text not null, middle_initial text, section text not null, year_level text not null,
  gender text not null, date_of_birth text, email text, contact text, photo text, password_hash text,
  is_verified integer not null default 0, is_active integer not null default 1,
  is_admin integer not null default 0, email_verification_token text, email_verified_at text,
  auth_user_id text unique, created_at text default now()::text, updated_at text
);
create table officer_roles (
  id serial primary key, user_id integer not null references users, role text not null,
  assigned_by integer references users, assigned_at text default now()::text,
  is_active integer default 1, unique(user_id,role)
);
create table events (
  id serial primary key, event_id text unique not null, event_name text not null,
  description text, event_date text not null, venue text, has_am_session integer default 1,
  am_timein_start text, am_timein_cutoff text, am_timeout_start text, am_timeout_cutoff text,
  has_pm_session integer default 0, pm_timein_start text, pm_timein_cutoff text,
  pm_timeout_start text, pm_timeout_cutoff text, created_by integer references users,
  status text default 'upcoming', created_at text default now()::text
);
create table attendance (
  id serial primary key, record_id text unique not null, student_id text not null references users(student_id),
  student_name text not null, section text not null, event_id text not null references events(event_id),
  session_type text not null, scan_time text not null, attendance_date date not null,
  scanned_by integer references users, status text default 'Present', is_verified integer default 0,
  created_at text default now()::text
);
create table attendance_summary (
  id serial primary key, student_id text not null references users(student_id),
  event_id text not null references events(event_id), am_status text, pm_status text,
  overall_status text, am_time_in text, am_time_out text, pm_time_in text, pm_time_out text,
  updated_at text default now()::text, unique(student_id,event_id)
);
create table announcements (
  id serial primary key, announcement_id text unique not null, event_id text not null references events(event_id),
  title text not null, message text, priority text default 'normal', created_by integer references users,
  created_at text default now()::text
);
create table notifications (
  id serial primary key, user_id integer not null references users, type text not null,
  title text not null, message text, link text, is_read integer default 0, created_at text default now()::text
);
create table audit_logs (
  id serial primary key, user_id integer references users, action text not null, details text,
  ip_address text, created_at text default now()::text
);
create table report_exports (
  id serial primary key, filename text not null, mime_type text not null, content bytea not null,
  event_id text references events(event_id), section text, generated_by integer not null references users,
  size_bytes integer not null, created_at text default now()::text
);
create index idx_report_exports_created on report_exports(generated_by,created_at desc);
