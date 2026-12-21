-- Phase 1. Private records; the only client entry point is the authenticated RPC below.
begin;
create schema if not exists atenza_finance;
revoke all on schema atenza_finance from public, anon, authenticated;

create table if not exists atenza_finance.periods (
  id uuid primary key default gen_random_uuid(),
  org_id integer not null references public.organizations(id),
  year_start integer not null check (year_start between 1900 and 9998),
  term text not null check (term in ('first','second','summer')),
  starts date not null,
  ends date not null,
  created_by integer not null references public.users(id),
  created_at timestamptz not null default now(),
  check (starts <= ends and starts >= make_date(year_start,1,1) and ends <= make_date(year_start+1,12,31)),
  unique(org_id,year_start,term), unique(org_id,id)
);
create table if not exists atenza_finance.enrollments (
  org_id integer not null,
  period_id uuid not null,
  student integer not null references public.users(id),
  enrolled date not null,
  last_day date not null check (last_day >= enrolled),
  primary key(org_id,period_id,student),
  foreign key(org_id,period_id) references atenza_finance.periods(org_id,id)
);
create index if not exists finance_student_periods on atenza_finance.enrollments(student,org_id);
create table if not exists atenza_finance.history (
  org_id integer not null,
  period_id uuid not null,
  actor integer not null references public.users(id),
  recorded_at timestamptz not null default clock_timestamp(),
  entry jsonb not null,
  foreign key(org_id,period_id) references atenza_finance.periods(org_id,id)
);
alter table atenza_finance.periods enable row level security;
alter table atenza_finance.enrollments enable row level security;
alter table atenza_finance.history enable row level security;

-- Internal guard for future posting operations. Never use the broader sanction manager role.
create or replace function atenza_finance.can_confirm(p_org integer, p_student integer)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.users u
    join public.organizations o on o.id=u.org_id and o.is_active
    join public.memberships m on m.user_id=u.id and m.org_id=o.id
    join public.officer_roles r on r.user_id=u.id and r.org_id=o.id
    where u.auth_user_id=auth.uid()::text and u.is_active=1 and o.id=p_org
      and u.id<>p_student and r.is_active=1
      and r.role in ('Treasurer','Deputy Treasurer','Auditor','Deputy Auditor')
      and exists (select from public.memberships where org_id=o.id and user_id=p_student)
  );
$$;

create or replace function atenza_finance.manage(p_org integer, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor_id integer;
  period atenza_finance.periods;
  enrollment atenza_finance.enrollments;
  d1 date;
  d2 date;
  target integer;
begin
  select u.id into actor_id from public.users u
    join public.memberships m on m.user_id=u.id and m.org_id=u.org_id
    join public.organizations o on o.id=m.org_id
    where u.auth_user_id=auth.uid()::text and u.is_active=1 and u.org_id=p_org
      and o.is_active and m.is_admin;
  if actor_id is null then raise exception 'Organization administrator required.' using errcode='42501'; end if;

  if p_action='list' then
    return coalesce((select jsonb_agg(to_jsonb(s) order by s.starts desc) from (
      select p.id,p.year_start,p.term,p.starts,p.ends,count(e.student)::int as enrolled
      from atenza_finance.periods p left join atenza_finance.enrollments e
        on e.period_id=p.id and e.org_id=p.org_id where p.org_id=p_org group by p.id
    ) s),'[]'::jsonb);
  end if;

  d1 := (p_data->>'starts')::date;
  d2 := (p_data->>'ends')::date;
  if p_action='create' then
    perform pg_advisory_xact_lock(26001,p_org);
    if d1 is null or d2 is null or d1>d2 then raise exception 'Check the semester dates.'; end if;
    if exists (select from atenza_finance.periods where org_id=p_org and starts<=d2 and ends>=d1)
      then raise exception 'These dates overlap another semester.'; end if;
    insert into atenza_finance.periods(org_id,year_start,term,starts,ends,created_by)
      values(p_org,(p_data->>'year_start')::integer,p_data->>'term',d1,d2,actor_id) returning * into period;
    insert into atenza_finance.history values(p_org,period.id,actor_id,default,to_jsonb(period));
    return to_jsonb(period.id);
  end if;

  select * into period from atenza_finance.periods where org_id=p_org and id=(p_data->>'period')::uuid;
  if not found then raise exception 'Semester not found.'; end if;
  if p_action='roster' then
    return coalesce((select jsonb_agg(jsonb_build_object('student',student,'enrolled',enrolled,'last_day',last_day))
      from atenza_finance.enrollments where org_id=p_org and period_id=period.id),'[]'::jsonb);
  end if;
  if p_action is distinct from 'enroll' then raise exception 'Unknown semester action.'; end if;
  target := (p_data->>'student')::integer;
  if not exists (select from public.memberships where org_id=p_org and user_id=target)
    then raise exception 'Student is not a member of this organization.'; end if;
  if d1 is null or d2 is null or d1<period.starts or d2>period.ends or d1>d2
    then raise exception 'Enrollment must fall within the semester.'; end if;
  insert into atenza_finance.enrollments values(p_org,period.id,target,d1,d2)
    on conflict(org_id,period_id,student) do update set enrolled=excluded.enrolled,last_day=excluded.last_day
    where (atenza_finance.enrollments.enrolled,atenza_finance.enrollments.last_day) is distinct from (excluded.enrolled,excluded.last_day)
    returning * into enrollment;
  if found then
    insert into atenza_finance.history values(p_org,period.id,actor_id,default,to_jsonb(enrollment));
  end if;
  return to_jsonb(target);
end;
$$;
revoke all on all functions in schema atenza_finance from public,anon,authenticated;
grant usage on schema atenza_finance to authenticated;
grant execute on function atenza_finance.manage(integer,text,jsonb) to authenticated;
create or replace function public.finance_semesters(p_org integer,p_action text,p_data jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select atenza_finance.manage(p_org,p_action,p_data);
$$;
revoke all on function public.finance_semesters(integer,text,jsonb) from public,anon;
grant execute on function public.finance_semesters(integer,text,jsonb) to authenticated;
commit;
