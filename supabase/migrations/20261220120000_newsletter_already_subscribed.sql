-- Newsletter: tell the visitor when the address is already on the list.
-- subscribe_newsletter() now returns 'subscribed' or 'already_subscribed'.
-- The return type changes, so the function is dropped and recreated (same arguments and grants).
begin;

drop function if exists public.subscribe_newsletter(text, text, text);

create function public.subscribe_newsletter(p_email text, p_locale text, p_source text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  clean_email text := btrim(coalesce(p_email, ''));
  inserted_id uuid;
begin
  if char_length(clean_email) not between 3 and 254
    or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Invalid email address' using errcode = '22023';
  end if;
  if p_locale is null or p_locale not in ('en', 'ar') then
    raise exception 'Invalid locale' using errcode = '22023';
  end if;
  if p_source is null or p_source not in ('home', 'footer') then
    raise exception 'Invalid source' using errcode = '22023';
  end if;
  insert into public.newsletter_subscribers (email, locale, source)
  values (clean_email, p_locale, p_source)
  on conflict (email_key) do nothing
  returning id into inserted_id;
  return case when inserted_id is null then 'already_subscribed' else 'subscribed' end;
end;
$$;

revoke all on function public.subscribe_newsletter(text, text, text) from public, anon, authenticated;
grant execute on function public.subscribe_newsletter(text, text, text) to anon, authenticated;

commit;
