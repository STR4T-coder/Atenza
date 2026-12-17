-- Do not rely on project-specific Data API default grants. Scope changes to
-- objects created in this transaction, leaving extension objects alone.
do $$ declare r record; begin
  for r in select oid::regclass as obj, relkind from pg_class
    where relnamespace='public'::regnamespace and relkind in ('r','S') and xmin=pg_current_xact_id()::xid
  loop
    execute format('revoke all on %s from public, anon, authenticated',r.obj);
    execute format('grant all on %s to service_role',r.obj);
    if r.relkind='r' then execute format('grant select on %s to authenticated',r.obj); end if;
  end loop;
  for r in select oid::regprocedure as fn, proname from pg_proc
    where pronamespace='public'::regnamespace and xmin=pg_current_xact_id()::xid
  loop
    execute format('revoke execute on function %s from public, anon, authenticated',r.fn);
    if r.proname not in ('purge_member_row','update_attendance_summary','ensure_user_membership') then
      execute format('grant execute on function %s to authenticated',r.fn);
    end if;
  end loop;
end $$;
grant usage on sequence users_id_seq to authenticated;
grant insert(student_id,last_name,first_name,middle_initial,section,year_level,gender,email,contact,
  password_hash,is_verified,is_active,is_admin,auth_user_id,created_at) on users to authenticated;
alter policy users_insert on users with check (
  auth_user_id=auth.uid()::text and student_id ~ '^[0-9]{7}$' and is_admin=0 and not is_super_admin
  and password_hash is null and org_id=default_org_id()
);
grant update(email,contact,photo) on users to authenticated;
grant update(status) on events,sanctions to authenticated;
grant update(is_read) on notifications to authenticated;
