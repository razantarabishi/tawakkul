-- Run this complete migration in Supabase SQL Editor.
-- Reuses profiles and trusted customer role assignments created by registration.
-- Read-only endpoint. No new tables, data changes, or broader table grants.
begin;

do $preflight$
begin
  if exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('roles', 'user_roles')
      and not c.relrowsecurity
  ) then
    raise exception 'Review and enable RLS on trusted role tables first.';
  end if;
  if has_table_privilege('authenticated', 'public.roles', 'INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated', 'public.user_roles', 'INSERT,UPDATE,DELETE')
    or has_table_privilege('anon', 'public.roles', 'INSERT,UPDATE,DELETE')
    or has_table_privilege('anon', 'public.user_roles', 'INSERT,UPDATE,DELETE')
    or has_any_column_privilege('authenticated', 'public.roles', 'INSERT,UPDATE')
    or has_any_column_privilege('authenticated', 'public.user_roles', 'INSERT,UPDATE')
    or has_any_column_privilege('anon', 'public.roles', 'INSERT,UPDATE')
    or has_any_column_privilege('anon', 'public.user_roles', 'INSERT,UPDATE') then
    raise exception 'Browser role writes are enabled. Review role authorization first.';
  end if;
end;
$preflight$;

create function public.get_admin_customers(
  p_search text default '', p_status text default 'all',
  p_page integer default 1, p_size integer default 10
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
  search_text text := left(btrim(coalesce(p_search, '')), 120);
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = auth.uid() and r.name = 'manager'
  ) then
    raise exception 'Manager access required' using errcode = '42501';
  end if;

  if p_page is null or p_page < 1 or p_size is null or p_size not in (10, 20, 50)
    or p_status is null or p_status not in ('all', 'confirmed', 'pending') then
    raise exception 'Invalid customer list parameters' using errcode = '22023';
  end if;

  with customers as (
    select u.id,
      btrim(concat_ws(' ', p.first_name, p.last_name)) as name,
      coalesce(u.email, '') as email,
      coalesce(p.phone, '') as phone,
      u.created_at as registered,
      u.last_sign_in_at as last_sign_in,
      (u.email_confirmed_at is not null) as confirmed
    from public.profiles p
    join auth.users u on u.id = p.id
    where u.deleted_at is null
      and exists (
        select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.name = 'customer'
      )
      and not exists (
        select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.name in ('manager', 'admin')
      )
  ), filtered as (
    select * from customers c
    where (search_text = ''
      or strpos(lower(c.name), lower(search_text)) > 0
      or strpos(lower(c.email), lower(search_text)) > 0
      or strpos(c.phone, search_text) > 0)
      and (p_status = 'all'
        or (p_status = 'confirmed' and c.confirmed)
        or (p_status = 'pending' and not c.confirmed))
  ), page_rows as (
    select * from filtered order by registered desc, id
    limit p_size offset ((p_page::bigint - 1) * p_size)
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(c) order by c.registered desc, c.id) from page_rows c), '[]'::jsonb),
    'total', (select count(*) from filtered)
  ) into result;
  return result;
end;
$$;

revoke all on function public.get_admin_customers(text, text, integer, integer) from public, anon;
grant execute on function public.get_admin_customers(text, text, integer, integer) to authenticated;

commit;

-- Permission checks after applying:
-- As an anonymous user, calling the endpoint must fail.
-- As a signed-in customer, calling the endpoint must raise 42501.
-- As a manager, all/confirmed/pending filters and pagination should succeed.
-- New registrations appear on refresh through the existing signup trigger.
