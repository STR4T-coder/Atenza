-- Run once from SQL Editor after creating and confirming your own Auth user.
-- Replace only the UUID below with the User UID from Authentication > Users.
do $$
declare
  owner_uid uuid := 'REPLACE-OWNER-UID';
  owner_email text;
begin
  lock table public.users in exclusive mode;
  if exists(select from public.users) then raise exception 'Expected an empty profile table'; end if;
  select email into strict owner_email from auth.users
    where id=owner_uid and email_confirmed_at is not null and email is not null;
  insert into public.users(student_id,first_name,last_name,section,year_level,gender,email,
    auth_user_id,is_verified,is_active,is_admin,is_super_admin)
  values ('ADMIN001','System','Admin','ADMIN','N/A','N/A',owner_email,owner_uid::text,1,1,1,true);
end $$;
select u.student_id,u.is_super_admin,o.name,m.is_admin,m.status
from public.users u join public.memberships m on m.user_id=u.id and m.org_id=u.org_id
join public.organizations o on o.id=m.org_id where u.student_id='ADMIN001';
