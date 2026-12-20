-- Newsletter subscriptions from the storefront (home page section and footer).
-- Visitors never read the table: they subscribe through public.subscribe_newsletter(),
-- which validates the address and stays silent about whether it was already subscribed.
-- Managers can read the list for exports.
begin;

create table public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email text not null
    check (char_length(email) between 3 and 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  email_key text generated always as (lower(email)) stored,
  locale text not null default 'en' check (locale in ('en', 'ar')),
  source text not null default 'home' check (source in ('home', 'footer')),
  constraint newsletter_subscribers_email_key_unique unique (email_key)
);

alter table public.newsletter_subscribers enable row level security;

revoke all on table public.newsletter_subscribers from public, anon, authenticated;
grant select on table public.newsletter_subscribers to authenticated;

create policy "Managers can read newsletter subscribers"
  on public.newsletter_subscribers
  for select
  to authenticated
  using (tawakkul_private.is_product_manager());

create function public.subscribe_newsletter(p_email text, p_locale text, p_source text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  clean_email text := btrim(coalesce(p_email, ''));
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
  on conflict (email_key) do nothing;
end;
$$;

revoke all on function public.subscribe_newsletter(text, text, text) from public, anon, authenticated;
grant execute on function public.subscribe_newsletter(text, text, text) to anon, authenticated;

-- Home "Sport" button: drop "Chic" from the label, only where the original seed text is still in place
-- (a label already changed in the Manager is left alone).
update public.home_sections
set primary_label = jsonb_build_object(
  'en', case when primary_label->>'en' = 'Explore Sport Chic' then 'Explore Sport' else primary_label->>'en' end,
  'ar', case when primary_label->>'ar' = 'اكتشفي سبورت شيك' then 'اكتشفي سبورت' else primary_label->>'ar' end
)
where section_key = 'sport'
  and (primary_label->>'en' = 'Explore Sport Chic' or primary_label->>'ar' = 'اكتشفي سبورت شيك');

-- Our Story: remove the placeholder founder note from "The vision" (only the original seed text).
update public.story_sections
set note = null
where section_key = 'vision'
  and note in (
    'The founder’s personal story and brand history will be added in the brand’s own words. No biographical details are assumed here.',
    'ستُضاف قصة المؤسّس وتاريخ العلامة بكلمات العلامة نفسها. لا نفترض هنا أي تفاصيل عن السيرة الشخصية.'
  );

commit;
