-- Apply after 026. No charges are created by this migration.
begin;
create table if not exists atenza_finance.campaigns (
  id uuid primary key default gen_random_uuid(),
  org_id integer not null,
  period_id uuid not null,
  event_id text references public.events(event_id),
  title text not null,
  effective_on date not null,
  deadline date,
  kind text not null check(kind in ('membership','required','voluntary')),
  audience text not null check(audience in ('everyone','participants')),
  cents integer not null check(cents>0),
  state text not null check(state in ('pending','approved','declined')),
  proposed_by integer not null references public.users(id),
  proposed_at timestamptz not null default now(),
  reviewed_by integer references public.users(id),
  reviewed_at timestamptz,
  foreign key(org_id,period_id) references atenza_finance.periods(org_id,id),
  unique(org_id,period_id,id),
  check ((kind='membership' and event_id is null and cents=5000 and audience='everyone' and state='approved')
    or (kind<>'membership' and event_id is not null and deadline is not null)),
  check ((state='pending')=(reviewed_by is null))
);
create unique index if not exists one_membership on atenza_finance.campaigns(org_id,period_id) where kind='membership';
create unique index if not exists one_live_proposal on atenza_finance.campaigns(org_id,event_id) where state<>'declined';
create table if not exists atenza_finance.assessments (
  org_id integer not null, period_id uuid not null, campaign uuid not null, student integer not null,
  assessed_at timestamptz not null default now(),
  primary key(campaign,student),
  foreign key(org_id,period_id,campaign) references atenza_finance.campaigns(org_id,period_id,id),
  foreign key(org_id,period_id,student) references atenza_finance.enrollments(org_id,period_id,student)
);
create index if not exists student_assessments on atenza_finance.assessments(org_id,student,period_id);
alter table atenza_finance.campaigns enable row level security;
alter table atenza_finance.assessments enable row level security;
revoke all on atenza_finance.campaigns,atenza_finance.assessments from public,anon,authenticated;

-- Shared by issuance, late-scan reconciliation and voluntary suggestions.
create or replace view atenza_finance.eligible with (security_invoker=true) as
select c.org_id,c.period_id,c.id as campaign,n.student,c.kind
from atenza_finance.campaigns c
join atenza_finance.enrollments n on n.org_id=c.org_id and n.period_id=c.period_id
join public.users u on u.id=n.student
join public.memberships m on m.org_id=c.org_id and m.user_id=u.id
left join public.events e on e.org_id=c.org_id and e.event_id=c.event_id
where c.state='approved' and c.effective_on between n.enrolled and n.last_day
  and u.student_id ~ '^[0-9]{7}$'
  and (c.kind='membership' or (e.status<>'cancelled' and e.event_date=c.effective_on::text))
  and (c.audience='everyone' or exists (
    select from public.attendance a where a.org_id=c.org_id and a.event_id=c.event_id
      and a.student_id=u.student_id and a.attendance_date=c.effective_on and a.status in ('Present','Late')
  ));
revoke all on atenza_finance.eligible from public,anon,authenticated;

create or replace function atenza_finance.assess(p_org int,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor int;
  finance boolean;
  organizer boolean;
  digits boolean;
  today date := (now() at time zone 'Asia/Manila')::date;
  term atenza_finance.periods;
  item atenza_finance.campaigns;
  ev public.events;
  issued int := 0;
begin
  select u.id,o.slug='digits' into actor,digits from public.users u
  join public.organizations o on o.id=u.org_id and o.is_active
  join public.memberships m on m.user_id=u.id and m.org_id=o.id and m.status='active'
  where u.auth_user_id=auth.uid()::text and u.is_active=1 and o.id=p_org;
  if actor is null then raise exception 'Active membership required.' using errcode='42501'; end if;
  finance := exists(select from public.officer_roles where org_id=p_org and user_id=actor and is_active=1
    and role in ('Treasurer','Deputy Treasurer','Auditor','Deputy Auditor'));
  organizer := coalesce(public.can_create_events(),false);

  if p_action='summary' then
    return jsonb_build_object('finance',finance,'organizer',organizer,'today',today,
      'periods',coalesce((select jsonb_agg(to_jsonb(s) order by s.starts desc) from (
        select p.id,p.term,p.year_start,p.starts,p.ends,
          digits and p.term<>'summer' as regular,
          exists(select from atenza_finance.campaigns c where c.period_id=p.id and c.kind='membership') as opened,
          exists(select from atenza_finance.enrollments n where n.period_id=p.id and n.student=actor
            and least(greatest(today,p.starts),p.ends) between n.enrolled and n.last_day) as enrolled
        from atenza_finance.periods p where p.org_id=p_org and (finance or organizer or exists(
          select from atenza_finance.enrollments n where n.period_id=p.id and n.student=actor))
      ) s),'[]'::jsonb),
      'mine',coalesce((select jsonb_agg(to_jsonb(s) order by s.effective_on desc) from (
        select c.id,c.period_id,c.title,c.kind,c.cents,c.deadline,c.effective_on
        from atenza_finance.campaigns c left join public.events e on e.event_id=c.event_id and e.org_id=c.org_id
        where c.org_id=p_org and c.state='approved' and (c.event_id is null or e.status<>'cancelled') and (
          exists(select from atenza_finance.assessments a where a.campaign=c.id and a.student=actor)
          or (c.kind='voluntary' and exists(select from atenza_finance.eligible v where v.campaign=c.id and v.student=actor)))
      ) s),'[]'::jsonb),
      'campaigns',coalesce((select jsonb_agg(to_jsonb(s) order by s.proposed_at desc) from (
        select c.id,c.period_id,c.title,c.kind,c.cents,c.deadline,c.audience,c.proposed_at,c.effective_on,
          case when e.status='cancelled' then 'cancelled' else c.state end as state,
          (select count(*) from atenza_finance.assessments a where a.campaign=c.id) as issued
        from atenza_finance.campaigns c left join public.events e on e.event_id=c.event_id and e.org_id=c.org_id
        where c.org_id=p_org and (finance or organizer)
      ) s),'[]'::jsonb),
      'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.event_id,'title',e.event_name,'date',e.event_date) order by e.event_date desc)
        from public.events e where organizer and e.org_id=p_org and e.status<>'cancelled'
          and not exists(select from atenza_finance.campaigns c where c.event_id=e.event_id and c.state<>'declined')),'[]'::jsonb));
  end if;

  if p_action='propose' then
    if not organizer then raise exception 'Event organizer required.'; end if;
  elsif not finance then raise exception 'Finance officer required.'; end if;
  select * into term from atenza_finance.periods where org_id=p_org and id=(p_data->>'period')::uuid for update;
  if not found then raise exception 'Semester not found.'; end if;
  if p_action='open' then
    if not digits or term.term='summer' or today<term.starts then raise exception 'Select a regular DIGITS semester that has started.'; end if;
    insert into atenza_finance.campaigns(org_id,period_id,title,effective_on,kind,audience,cents,state,proposed_by,reviewed_by,reviewed_at)
      values(p_org,term.id,'Membership fee',least(term.ends,today),'membership','everyone',5000,'approved',actor,actor,now()) returning * into item;
  elsif p_action='propose' then
    select * into ev from public.events where org_id=p_org and event_id=p_data->>'event' and status<>'cancelled' for share;
    if not found or ev.event_date::date not between term.starts and term.ends then raise exception 'Choose an event in this semester.'; end if;
    if p_data->>'kind' not in ('required','voluntary') or (p_data->>'deadline')::date<today then raise exception 'Check the contribution type and deadline.'; end if;
    insert into atenza_finance.campaigns(org_id,period_id,event_id,title,effective_on,deadline,kind,audience,cents,state,proposed_by)
      values(p_org,term.id,ev.event_id,ev.event_name,ev.event_date::date,(p_data->>'deadline')::date,p_data->>'kind',p_data->>'audience',(p_data->>'cents')::int,'pending',actor) returning * into item;
  elsif p_action in ('approve','decline','sync') then
    select * into item from atenza_finance.campaigns where org_id=p_org and period_id=term.id and id=(p_data->>'campaign')::uuid for update;
    if not found or item.state<>(case when p_action='sync' then 'approved' else 'pending' end) then raise exception 'Campaign changed. Refresh and try again.'; end if;
    if p_action<>'decline' and item.event_id is not null then
      perform 1 from public.events where org_id=p_org and event_id=item.event_id and status<>'cancelled' and event_date=item.effective_on::text for share;
      if not found then raise exception 'Event cancelled or rescheduled. Review the proposal.'; end if;
    end if;
    if p_action<>'sync' then
      update atenza_finance.campaigns set state=case when p_action='approve' then 'approved' else 'declined' end,
        reviewed_by=actor,reviewed_at=now() where id=item.id returning * into item;
    end if;
  else raise exception 'Unknown finance action.'; end if;

  if item.state='approved' and item.kind<>'voluntary' then
    insert into atenza_finance.assessments(org_id,period_id,campaign,student)
      select org_id,period_id,campaign,student from atenza_finance.eligible where campaign=item.id
      on conflict do nothing;
    get diagnostics issued = row_count;
  end if;
  insert into atenza_finance.history(org_id,period_id,actor,entry) values(p_org,term.id,actor,
    jsonb_build_object('action',p_action,'campaign',item.id,'issued',issued));
  return jsonb_build_object('issued',issued);
end $$;
create or replace function public.finance_assessments(p_org int,p_action text,p_data jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select atenza_finance.assess(p_org,p_action,p_data);
$$;
revoke all on function atenza_finance.assess(int,text,jsonb),public.finance_assessments(int,text,jsonb) from public,anon;
grant execute on function atenza_finance.assess(int,text,jsonb),public.finance_assessments(int,text,jsonb) to authenticated;
commit;
