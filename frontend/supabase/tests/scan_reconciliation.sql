-- Disposable local database only. 021 applied, Supabase auth.uid() or local stub.
begin;
do $$ begin
  if inet_server_addr() is distinct from inet '127.0.0.1' then raise exception 'Loopback only'; end if;
end $$;
insert into public.users(id,student_id,first_name,last_name,section,year_level,gender,auth_user_id,is_admin)
values (80001,'8000001','Demo','Officer','X','1','X','10000000-0000-4000-8000-000000000001',0),
       (80002,'8000002','Demo','Reviewer','X','1','X','10000000-0000-4000-8000-000000000002',1),
       (80003,'8000003','Demo','Student','X','1','X','10000000-0000-4000-8000-000000000003',0);
insert into public.officer_roles(user_id,role) values(80001,'Secretary');
insert into public.events(event_id,event_name,event_date,status,am_timein_start,am_timein_cutoff)
values('demo','Synthetic','2025-05-02','active','07:00','07:30');
set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
select record_scan('8000003','demo','am_out','2025-05-02T02:00:00Z');
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
update events set status='completed' where event_id='demo';
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
do $$
declare
  org int:=current_org_id();
  k uuid:='20000000-0000-4000-8000-000000000001';
  other uuid:=gen_random_uuid();
  t text:='2025-05-01T23:31:00Z';
  r jsonb;
begin
  begin perform record_scan('8000003','demo','am_in',t); raise exception 'Unexpected live scan';
  exception when others then if sqlerrm <> 'Event closed' then raise; end if; end;
  begin perform record_scan('8000003','demo','am_in',t,k,org+1,80001); raise exception 'Wrong tenant';
  exception when others then if sqlerrm <> 'Organization changed' then raise; end if; end;
  begin perform record_scan('8000003','demo','am_in',t,k,org,80002); raise exception 'Wrong owner';
  exception when others then if sqlerrm <> 'Capture owner or time missing' then raise; end if; end;
  begin perform record_scan('8000003','demo','pm_in',t,k,org,80001); raise exception 'Disabled session';
  exception when others then if sqlerrm <> 'Session disabled' then raise; end if; end;
  for i in 1..2 loop
    r:=record_scan('8000003','demo','am_in',t,k,org,80001);
    assert r->>'status'='needs_review';
  end loop;
  assert (select count(*) from attendance_sync_attempts where client_scan_id=k::text)=1;
  assert not exists(select from attendance where event_id='demo' and session_type='am_in');
  begin perform record_scan('8000003','demo','am_in',t,k,org,80001,'approve','self'); raise exception 'Self approval';
  exception when others then if sqlerrm not like 'Independent administrator%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
  for i in 1..2 loop
    r:=record_scan(null,null,null,null,k,org,null,'approve','Verified against paper roster');
    assert r->>'status'='synced';
  end loop;
  assert (select count(*) from attendance where event_id='demo' and session_type='am_in' and scanned_by=80001
    and status='Late' and scan_time::timestamptz=t::timestamptz and attendance_date='2025-05-02')=1;
  assert (select count(*) from audit_logs where action='review_scan' and details like '%'||k::text||'%')=1;
  r:=record_scan('8000003','demo','am_in',t,gen_random_uuid(),org,80002);
  assert r->>'status'='duplicate';
  assert (select count(*) from duplicate_scan_reviews where event_id='demo')=1;
  -- A privileged submitter still cannot approve their own capture.
  r:=record_scan('8000001','demo','am_in',t,other,org,80002);
  assert r->>'status'='needs_review';
  begin perform record_scan(null,null,null,null,other,org,null,'approve','self'); raise exception 'Admin approved own scan';
  exception when others then if sqlerrm not like 'Independent administrator%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
  assert not exists(select from attendance_sync_attempts where client_scan_id=other::text);
  begin perform record_scan('8000002','demo','am_in',t,k,org,80001); raise exception 'Reused scan ID with changed payload';
  exception when others then if sqlerrm <> 'Scan ID conflict' then raise; end if; end;
end $$;
do $$
declare
  org int:=current_org_id();
  k uuid:=gen_random_uuid();
  t text:='2025-05-01T23:31:00Z';
  r jsonb;
begin
  perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
  r:=record_scan('8000002','demo','am_in',t,k,org,80001);
  assert r->>'status'='needs_review';
  perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
  update events set status='cancelled' where event_id='demo';
  begin perform record_scan(null,null,null,null,k,org,null,'approve','Checked paper roster'); raise exception 'Cancelled approval';
  exception when others then if sqlerrm <> 'Event cancelled' then raise; end if; end;
  r:=record_scan(null,null,null,null,k,org,null,'dismiss','Cancellation confirmed');
  assert r->>'status'='dismissed';
  assert not exists(select from attendance where event_id='demo' and session_type='am_in' and student_id='8000002');
  begin perform record_scan('8000003','demo','am_in',t,gen_random_uuid(),org,80002); raise exception 'Cancelled event';
  exception when others then if sqlerrm <> 'Event cancelled' then raise; end if; end;
end $$;
rollback;
