begin;

-- Verification is independent of administrative suspension.
create schema if not exists atenza_private;
revoke all on schema atenza_private from public, anon;
grant usage on schema atenza_private to authenticated;
create or replace function atenza_private.confirm_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.users set is_verified=1, email_verified_at=new.email_confirmed_at::text
  where auth_user_id=new.id::text and is_verified=0 and lower(email)=lower(new.email);
  return new;
end $$;
revoke all on function atenza_private.confirm_profile() from public, anon, authenticated;
drop trigger if exists atenza_confirm_profile on auth.users;
create trigger atenza_confirm_profile after update of email_confirmed_at on auth.users
for each row when (new.email_confirmed_at is not null) execute function atenza_private.confirm_profile();

update public.users u set is_verified=1, email_verified_at=a.email_confirmed_at::text
from auth.users a where u.auth_user_id=a.id::text and a.email_confirmed_at is not null
and lower(u.email)=lower(a.email) and u.is_verified=0;

create or replace function atenza_private.register_student(sid text, details jsonb, expected_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  mail text;
  confirmed timestamptz;
  target integer;
begin
  select lower(email),email_confirmed_at into mail,confirmed from auth.users where id=caller;
  if mail is null or confirmed is null or (expected_email is not null and lower(expected_email) <> mail) then
    raise exception 'Confirm your email and sign in again.';
  end if;
  if sid is null or sid !~ '^[0-9]{7}$' then raise exception 'Enter a seven-digit student ID.'; end if;
  if details is not null then
    if exists(select 1 from unnest(array['first_name','last_name','section','year_level','gender']) as k
              where nullif(btrim(details->>k),'') is null) then raise exception 'Complete all required profile fields.'; end if;
    insert into public.users(student_id,first_name,last_name,middle_initial,section,year_level,gender,contact,
      email,auth_user_id,org_id,is_verified,email_verified_at,is_active,is_admin,is_super_admin)
    values(sid,btrim(details->>'first_name'),btrim(details->>'last_name'),details->>'middle_initial',details->>'section',
      details->>'year_level',details->>'gender',details->>'contact',mail,caller::text,public.default_org_id(),1,confirmed::text,1,0,false)
    on conflict (student_id) do nothing returning id into target;
    if found then return jsonb_build_object('status','created','user_id',target); end if;
  end if;
  -- A missing address must first be verified and assigned by an administrator.
  update public.users set auth_user_id=caller::text,is_verified=1,email_verified_at=confirmed::text,updated_at=now()::text
  where student_id=sid and auth_user_id is null and is_active=1 and lower(email)=mail
    and is_admin=0 and not is_super_admin and org_id=public.default_org_id()
  returning id into target;
  if not found then raise exception 'Profile unavailable. Ask a DIGITS administrator to verify your ID and email.'; end if;
  return jsonb_build_object('status','claimed','claimed',true,'linked',true,'user_id',target);
exception when unique_violation then raise exception 'Account already linked. Sign in again.';
end $$;
revoke all on function atenza_private.register_student(text,jsonb,text) from public,anon;
grant execute on function atenza_private.register_student(text,jsonb,text) to authenticated;

create or replace function public.register_student(p_student_id text,p_details jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select atenza_private.register_student(p_student_id,p_details,null) $$;
create or replace function public.claim_profile(p_student_id text,p_email text) returns jsonb
language sql security invoker set search_path = '' as $$ select atenza_private.register_student(p_student_id,null,p_email) $$;
create or replace function public.link_google_identity(p_student_id text,p_email text) returns jsonb
language sql security invoker set search_path = '' as $$ select public.claim_profile(p_student_id,p_email) $$;
revoke execute on function public.register_student(text,jsonb),public.claim_profile(text,text),public.link_google_identity(text,text) from public,anon;
grant execute on function public.register_student(text,jsonb),public.claim_profile(text,text),public.link_google_identity(text,text) to authenticated;
drop policy if exists users_insert on public.users;
revoke insert on public.users from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
