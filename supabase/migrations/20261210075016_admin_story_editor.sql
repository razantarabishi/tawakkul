-- Uses the existing story tables and trusted manager authorization.
-- No content is seeded or republished by this migration.
begin;

create function tawakkul_private.admin_story_snapshot() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pages jsonb;
begin
  if auth.uid() is null or not tawakkul_private.is_product_manager() then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('story_sections',
    (select coalesce(jsonb_agg(to_jsonb(s) order by s.sort_order, s.section_key), '[]'::jsonb)
     from public.story_sections s where s.locale = p.locale)) order by p.locale), '[]'::jsonb)
  into pages from public.story_pages p;
  return jsonb_build_object('version', md5(pages::text), 'pages', pages);
end;
$$;
revoke all on function tawakkul_private.admin_story_snapshot() from public, anon, authenticated;
grant execute on function tawakkul_private.admin_story_snapshot() to authenticated;

create function public.get_admin_story() returns jsonb
language sql security invoker set search_path = '' as $$
  select tawakkul_private.admin_story_snapshot();
$$;
revoke all on function public.get_admin_story() from public, anon, authenticated;
grant execute on function public.get_admin_story() to authenticated;

create function tawakkul_private.save_story(p_expected text, p_pages jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  page jsonb; section jsonb; image jsonb; field text; line jsonb;
  page_row public.story_pages; section_row public.story_sections;
begin
  if auth.uid() is null or not tawakkul_private.is_product_manager() then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  -- Serialize all saves; lock existing rows before checking the document version.
  perform pg_advisory_xact_lock(724830105);
  perform 1 from public.story_pages order by locale for update;
  perform 1 from public.story_sections order by locale, section_key for update;
  if p_expected is null or p_expected is distinct from (tawakkul_private.admin_story_snapshot()->>'version') then
    raise exception 'Story content changed; reload before saving' using errcode = '40001';
  end if;
  if jsonb_typeof(p_pages) is distinct from 'array' or jsonb_array_length(p_pages) <> 2 then
    raise exception 'Two language pages are required' using errcode = '22023';
  end if;
  if (select count(distinct p->>'locale') from jsonb_array_elements(p_pages) p where p->>'locale' in ('en','ar')) <> 2 then
    raise exception 'Invalid story locales' using errcode = '22023';
  end if;
  for page in select value from jsonb_array_elements(p_pages) loop
    if jsonb_typeof(page) <> 'object' or jsonb_typeof(page->'is_published') is distinct from 'boolean'
       or jsonb_typeof(page->'hero_alt') is distinct from 'string' or length(page->>'hero_alt') > 1000
       or jsonb_typeof(page->'story_sections') is distinct from 'array'
       or jsonb_array_length(page->'story_sections') > 30 then
      raise exception 'Invalid story page' using errcode = '22023';
    end if;
    foreach field in array array['title_lines','closing_lines'] loop
      if jsonb_typeof(page->field) is distinct from 'array' or jsonb_array_length(page->field) not between 1 and 6
         or length((page->field)::text) > 3100 then
        raise exception 'Use one to six heading lines' using errcode = '22023';
      end if;
      for line in select value from jsonb_array_elements(page->field) loop
        if jsonb_typeof(line) <> 'string' or btrim(line #>> '{}') = '' then
          raise exception 'Heading lines must contain text' using errcode = '22023';
        end if;
      end loop;
    end loop;
    if page->'hero_image_url' is distinct from 'null'::jsonb and
       (jsonb_typeof(page->'hero_image_url') is distinct from 'string' or page->>'hero_image_url' !~ '^https://[^[:space:]]+$') then
      raise exception 'Invalid hero image URL' using errcode = '22023';
    end if;
    if (select count(*) <> count(distinct s->>'section_key') from jsonb_array_elements(page->'story_sections') s) then
      raise exception 'Duplicate section keys' using errcode = '22023';
    end if;
    for section in select value from jsonb_array_elements(page->'story_sections') loop
      if jsonb_typeof(section) <> 'object' or jsonb_typeof(section->'is_published') is distinct from 'boolean'
         or jsonb_typeof(section->'label') is distinct from 'string' or btrim(section->>'label') = ''
         or jsonb_typeof(section->'title_lines') is distinct from 'array' or jsonb_array_length(section->'title_lines') > 6
         or jsonb_typeof(section->'images') is distinct from 'array' or jsonb_array_length(section->'images') > 12 then
        raise exception 'Invalid story section' using errcode = '22023';
      end if;
      for line in select value from jsonb_array_elements(section->'title_lines') loop
        if jsonb_typeof(line) <> 'string' or btrim(line #>> '{}') = '' or length(line #>> '{}') > 3000 then
          raise exception 'Invalid section title' using errcode = '22023';
        end if;
      end loop;
      foreach field in array array['body','note','cta_label','cta_route'] loop
        if section->field is distinct from 'null'::jsonb and jsonb_typeof(section->field) is distinct from 'string' then
          raise exception 'Invalid section text' using errcode = '22023';
        end if;
      end loop;
      if section->>'cta_route' is not null and (section->>'cta_route' !~ '^/[^/[:space:]][^[:space:]]*$'
          or position(chr(92) in section->>'cta_route') > 0 or section->>'cta_route' ~ '[[:cntrl:]]') then
        raise exception 'Use an internal button route' using errcode = '22023';
      end if;
      for image in select value from jsonb_array_elements(section->'images') loop
        if jsonb_typeof(image) <> 'object' or jsonb_typeof(image->'alt') is distinct from 'string' or length(image->>'alt') > 1000
           or (image->'url' is distinct from 'null'::jsonb and
             (jsonb_typeof(image->'url') is distinct from 'string' or image->>'url' !~ '^https://[^[:space:]]+$')) then
          raise exception 'Invalid story image' using errcode = '22023';
        end if;
      end loop;
    end loop;
    -- Populate typed records so the existing table constraints validate every field.
    page_row := jsonb_populate_record(null::public.story_pages, page);
    insert into public.story_pages(locale,title_lines,closing_lines,hero_image_url,hero_alt,is_published)
      values(page_row.locale,page_row.title_lines,page_row.closing_lines,page_row.hero_image_url,page_row.hero_alt,page_row.is_published)
    on conflict(locale) do update set title_lines=excluded.title_lines,closing_lines=excluded.closing_lines,
      hero_image_url=excluded.hero_image_url,hero_alt=excluded.hero_alt,is_published=excluded.is_published;
    delete from public.story_sections where locale=page_row.locale and section_key not in
      (select s->>'section_key' from jsonb_array_elements(page->'story_sections') s);
    for section in select value from jsonb_array_elements(page->'story_sections') loop
      section_row := jsonb_populate_record(null::public.story_sections, section || jsonb_build_object('locale',page_row.locale));
      insert into public.story_sections(locale,section_key,sort_order,layout,label,title_lines,body,note,images,cta_label,cta_route,is_published)
        values(section_row.locale,section_row.section_key,section_row.sort_order,section_row.layout,section_row.label,section_row.title_lines,
          section_row.body,section_row.note,section_row.images,section_row.cta_label,section_row.cta_route,section_row.is_published)
      on conflict(locale,section_key) do update set sort_order=excluded.sort_order,layout=excluded.layout,label=excluded.label,
        title_lines=excluded.title_lines,body=excluded.body,note=excluded.note,images=excluded.images,
        cta_label=excluded.cta_label,cta_route=excluded.cta_route,is_published=excluded.is_published;
    end loop;
  end loop;
  return tawakkul_private.admin_story_snapshot();
end;
$$;
revoke all on function tawakkul_private.save_story(text,jsonb) from public, anon, authenticated;
grant execute on function tawakkul_private.save_story(text,jsonb) to authenticated;
create function public.save_admin_story(p_expected text, p_pages jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select tawakkul_private.save_story(p_expected,p_pages);
$$;
revoke all on function public.save_admin_story(text,jsonb) from public, anon, authenticated;
grant execute on function public.save_admin_story(text,jsonb) to authenticated;
-- Publish the new RPC signatures to the Data API after this transaction commits.
notify pgrst, 'reload schema';
commit;
