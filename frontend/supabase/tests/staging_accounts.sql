-- Run once in the staging project's SQL Editor after creating two confirmed
-- test logins. Replace the two UID placeholders, never paste passwords here.
do $$
declare
  officer_uid uuid := 'REPLACE-OFFICER-UID';
  student_uid uuid := 'REPLACE-STUDENT-UID';
  tenant integer := public.default_org_id();
  officer_id integer;
  student_profile integer;
begin
  if officer_uid = student_uid then
    raise exception 'Same Auth UID entered twice. Copy the UID from each separate test login.';
  end if;
  if tenant is null then
    raise exception 'Default DIGITS organization not found. Check the staging project and organization slug.';
  end if;
  if to_regprocedure('public.record_scan(text,text,text,text,uuid,integer,integer,text,text)') is null then
    raise exception 'Expected staging migration 021';
  end if;

  -- INSERT only: collisions on student ID or linked Auth identity roll back
  -- both profiles. No existing account is promoted or overwritten.
  insert into public.users(student_id, first_name, last_name, section, year_level, gender,
                           email, auth_user_id, org_id, is_verified, is_active, is_admin, is_super_admin)
    select '9999002', 'Test', 'Officer', 'TEST', '1st Year', 'N/A',
           email, id::text, tenant, 1, 1, 0, false
    from auth.users where id=officer_uid and email is not null and email_confirmed_at is not null
    returning id into officer_id;
  if officer_id is null then raise exception 'Officer login missing or unconfirmed'; end if;

  insert into public.users(student_id, first_name, last_name, section, year_level, gender,
                           email, auth_user_id, org_id, is_verified, is_active, is_admin, is_super_admin)
    select '9999001', 'Test', 'Student', 'TEST', '1st Year', 'N/A',
           email, id::text, tenant, 1, 1, 0, false
    from auth.users where id=student_uid and email is not null and email_confirmed_at is not null
    returning id into student_profile;
  if student_profile is null then raise exception 'Student login missing or unconfirmed'; end if;

  if not public.is_member_of_org(officer_id,tenant) or not public.is_member_of_org(student_profile,tenant) then
    raise exception 'Automatic membership creation failed';
  end if;
  insert into public.officer_roles(user_id, org_id, role, is_active)
    values (officer_id, tenant, 'Secretary', 1);
  insert into public.audit_logs(action,details,org_id)
    values ('staging_profiles','Created synthetic Secretary 9999002 and student 9999001',tenant);
end $$;
select 'Test profiles created' as result;
