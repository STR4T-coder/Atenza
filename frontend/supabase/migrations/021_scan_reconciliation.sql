-- Apply after 019. Replaces the withdrawn 020 draft. No attendance backfill.
begin;
drop function if exists public.resolve_late_scan_review(bigint[],text);
drop function if exists public.submit_late_scan_review(text,text,text,text,text,text,text,text,text,int,text,int,text);
drop function if exists public.record_late_scan(text,text,text,text,int,int);
do $$ begin
  if to_regclass('public.late_scan_reviews') is not null then
    revoke all on public.late_scan_reviews from public, anon, authenticated;
  end if;
end $$;

alter table public.attendance_sync_attempts
  add column if not exists capture_uid uuid,
  add column if not exists reviewed_by integer,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text;
create index if not exists sync_review_org on public.attendance_sync_attempts(org_id,status,created_at);
revoke all on public.attendance_sync_attempts, public.duplicate_scan_reviews from public, anon, authenticated;
grant select on public.attendance_sync_attempts, public.duplicate_scan_reviews to authenticated;
drop policy if exists sync_attempts_select_own on public.attendance_sync_attempts;
create policy sync_attempts_select_own on public.attendance_sync_attempts for select to authenticated using (
  org_id = public.current_org_id() and public.is_member_of_org(public.current_profile_id(), org_id)
  and (public.current_is_admin() or (public.current_is_officer() and scanned_by=public.current_profile_id()
    and capture_uid=auth.uid()))
);

-- Replace the old signature, retaining its arguments/defaults for live callers.
-- A decision must reference an existing upload; all capture fields come from the ledger.
drop function if exists public.record_scan(text,text,text,text);
create or replace function public.record_scan(
  p_student_id text, p_event_id text, p_session_type text, p_scan_time text default null,
  p_client_scan_id uuid default null, p_org_id integer default null, p_scanned_by integer default null,
  p_decision text default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  actor int := public.current_profile_id();
  tenant int := public.current_org_id();
  scanner int := actor;
  sid text := p_client_scan_id::text;
  prior public.attendance_sync_attempts%rowtype;
  ev public.events%rowtype;
  student public.users%rowtype;
  captured timestamptz;
  local_time timestamp;
  day_key date;
  enabled int;
  starts text;
  cutoff text;
  mark text;
  outcome text;
  reason text;
begin
  if actor is null or tenant is null or not public.is_member_of_org(actor,tenant)
     or not (public.current_is_officer() or public.current_is_admin())
     or not exists(select from public.organizations where id=tenant and is_active) then
    raise exception 'Active officer membership required';
  end if;
  if sid is null then
    if p_decision is not null or p_scanned_by is not null or p_org_id is not null then
      raise exception 'Missing scan ID';
    end if;
  else
    if p_org_id is distinct from tenant then raise exception 'Organization changed'; end if;
    -- Serialize even the first submission, before a ledger row exists.
    perform pg_advisory_xact_lock(hashtextextended(sid, 0));
    select * into prior from public.attendance_sync_attempts where client_scan_id=sid for update;
    if p_decision is not null then
      if not public.current_is_admin() or prior.org_id is distinct from tenant
         or prior.capture_uid is null or prior.scanned_by=actor or prior.capture_uid=auth.uid()
         or p_decision not in ('approve','dismiss') or coalesce(length(btrim(p_note)),0) not between 3 and 500 then
        raise exception 'Independent administrator and review note required';
      end if;
      if prior.status <> 'needs_review' then
        return jsonb_build_object('client_scan_id',sid,'status',prior.status);
      end if;
      scanner := prior.scanned_by;
      p_student_id := prior.student_id;
      p_event_id := prior.event_id;
      p_session_type := prior.session_type;
      p_scan_time := prior.scan_time;
    else
      if p_scanned_by is distinct from actor or p_scan_time is null then raise exception 'Capture owner or time missing'; end if;
      if prior.attempt_id is not null then
        if (prior.org_id,prior.scanned_by,prior.capture_uid,prior.student_id,prior.event_id,prior.session_type,prior.scan_time)
           is distinct from (tenant,actor,auth.uid(),p_student_id,p_event_id,p_session_type,p_scan_time) then
          raise exception 'Scan ID conflict';
        end if;
        return jsonb_build_object('client_scan_id',sid,'status',prior.status);
      end if;
    end if;
  end if;

  if p_decision='dismiss' then
    outcome := 'dismissed';
  else
    select * into ev from public.events where event_id=p_event_id and org_id=tenant for share;
    if not found then raise exception 'Event not found'; end if;
    if ev.status='cancelled' then raise exception 'Event cancelled'; end if;
    if sid is null and ev.status='completed' then raise exception 'Event closed'; end if;
    if p_decision='approve' and not exists (
      select from public.users u join public.memberships m on m.user_id=u.id and m.org_id=tenant
      where u.id=scanner and u.auth_user_id=prior.capture_uid::text and u.is_active=1 and m.status='active'
        and (m.is_admin or u.is_super_admin or exists(select from public.officer_roles r
          where r.org_id=tenant and r.user_id=scanner and r.is_active=1))
    ) then raise exception 'Capturing officer no longer authorized'; end if;
    select * into student from public.users where student_id=p_student_id and is_active=1;
    if not found or not public.is_member_of_org(student.id,tenant) then raise exception 'Student not found'; end if;
    if sid is not null and p_scan_time !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$' then
      raise exception 'Capture time must include timezone';
    end if;
    captured := coalesce(p_scan_time::timestamptz,now());
    if captured > coalesce(prior.created_at,now()) then raise exception 'Future capture time'; end if;
    local_time := captured at time zone 'Asia/Manila';
    day_key := local_time::date;
    if ev.event_date is distinct from day_key::text then raise exception 'Attendance only recorded on the event date'; end if;
    case p_session_type
      when 'am_in' then enabled:=ev.has_am_session; starts:=ev.am_timein_start; cutoff:=ev.am_timein_cutoff;
      when 'am_out' then enabled:=ev.has_am_session; starts:=ev.am_timeout_start; cutoff:=ev.am_timeout_cutoff;
      when 'pm_in' then enabled:=ev.has_pm_session; starts:=ev.pm_timein_start; cutoff:=ev.pm_timein_cutoff;
      when 'pm_out' then enabled:=ev.has_pm_session; starts:=ev.pm_timeout_start; cutoff:=ev.pm_timeout_cutoff;
      else raise exception 'Invalid session type';
    end case;
    if enabled is distinct from 1 then raise exception 'Session disabled'; end if;
    if to_char(local_time,'HH24:MI') < starts then raise exception 'Session has not started yet'; end if;
    mark := case when to_char(local_time,'HH24:MI') > cutoff then 'Late' else 'Present' end;

    -- Serialize different devices and sessions for the same student/event summary.
    perform pg_advisory_xact_lock(hashtextextended(p_event_id || ':' || p_student_id, 1));
    if exists(select from public.attendance where org_id=tenant and student_id=p_student_id
      and event_id=p_event_id and session_type=p_session_type and attendance_date=day_key) then
      outcome := 'duplicate';
    elsif ev.status='completed' and p_decision is null then
      outcome := 'needs_review';
      reason := 'Completed event: independently verify capture time and officer.';
    else
      insert into public.attendance(record_id,student_id,student_name,section,event_id,session_type,
        scan_time,attendance_date,scanned_by,status,org_id)
      values ('ATT-'||to_char(now(),'YYYYMMDDHH24MISS')||'-'||p_student_id||'-'||upper(left(gen_random_uuid()::text,2)),
        p_student_id,student.first_name||' '||student.last_name,student.section,p_event_id,p_session_type,
        captured::text,day_key,scanner,mark,tenant)
      on conflict(student_id,event_id,session_type,attendance_date) do nothing;
      if found then
        perform public.update_attendance_summary(p_student_id,p_event_id);
        outcome := 'synced';
      else
        outcome := 'duplicate';
      end if;
    end if;
    if sid is null and outcome='duplicate' then raise exception 'Already scanned for %',p_session_type; end if;
    if outcome='duplicate' then
      reason := 'Attendance already recorded';
      insert into public.duplicate_scan_reviews(client_scan_id,student_id,student_name,section,event_id,event_name,
        session_type,scan_time,attendance_date,org_id)
      values(sid,p_student_id,student.first_name||' '||student.last_name,student.section,p_event_id,ev.event_name,
        p_session_type,p_scan_time,day_key::text,tenant);
    end if;
  end if;

  if p_decision is not null then
    update public.attendance_sync_attempts set status=outcome,reviewed_by=actor,reviewed_at=now(),
      review_note=btrim(p_note),message=coalesce(reason,'Administrator decision: '||p_decision)
      where attempt_id=prior.attempt_id;
  elsif sid is not null then
    insert into public.attendance_sync_attempts(client_scan_id,student_id,student_name,section,event_id,event_name,
      session_type,scan_time,attendance_date,scanned_by,org_id,capture_uid,status,message)
    values(sid,p_student_id,student.first_name||' '||student.last_name,student.section,p_event_id,ev.event_name,
      p_session_type,p_scan_time,day_key::text,scanner,tenant,auth.uid(),outcome,reason);
  end if;
  insert into public.audit_logs(user_id,action,details,org_id) values(actor,
    case when sid is null then 'scan_qr' when p_decision is null then 'offline_scan' else 'review_scan' end,
    jsonb_build_object('scan',sid,'event',p_event_id,'student',p_student_id,'session',p_session_type,
      'officer',scanner,'captured',p_scan_time,'decision',p_decision,'outcome',outcome)::text,tenant);
  return jsonb_build_object('client_scan_id',sid,'status',case when sid is null then 'ok' else outcome end,
    'student_name',student.first_name||' '||student.last_name,'section',student.section,
    'session_type',p_session_type,'attendance_status',mark);
end $$;
revoke all on function public.record_scan(text,text,text,text,uuid,int,int,text,text) from public,anon;
grant execute on function public.record_scan(text,text,text,text,uuid,int,int,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
