-- AuthContext reads the signed-in officer's role to show Scan and guard /scan.
begin;
drop policy if exists officer_roles_read_self on public.officer_roles;
create policy officer_roles_read_self on public.officer_roles
  for select to authenticated using (
    user_id = public.current_profile_id()
    and org_id = public.current_org_id()
    and is_active = 1
    and public.is_member_of_org(user_id, org_id)
  );
commit;
