-- Review before applying to the hosted project. Adds manager-only Home editing.
-- Reuses the existing Home tables, catalog publication rules and media bucket.
-- Does not seed, publish, or change any existing content on installation.
begin;

create function tawakkul_private.home_snapshot() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare document jsonb;
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'is_published', coalesce((select is_published from public.home_pages where id), false),
    'sections', coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object(
      'media', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object(
        'annotations', coalesce((select jsonb_agg(to_jsonb(a) order by a.sort_order,a.id)
          from public.home_annotations a where a.media_id=m.id), '[]'::jsonb)) order by m.sort_order,m.id)
        from public.home_media m where m.section_key=s.section_key), '[]'::jsonb),
      'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.sort_order,i.id)
        from public.home_section_items i where i.section_key=s.section_key), '[]'::jsonb)
    ) order by s.sort_order,s.section_key) from public.home_sections s where s.page_id), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id',h.product_id,'name',p.name,'is_published',h.is_published)
      order by h.sort_order,h.product_id) from public.home_products h join public.products p on p.id=h.product_id), '[]'::jsonb),
    'collections', coalesce((select jsonb_agg(jsonb_build_object('id',h.collection_id,'name',p.title,'is_published',h.is_published)
      order by h.sort_order,h.collection_id) from public.home_collections h join public.collections c on c.id=h.collection_id
      join public.catalog_pages p on p.slug=c.page_slug), '[]'::jsonb)
  ) into document;
  return document || jsonb_build_object('version',md5(document::text));
end;
$$;
revoke all on function tawakkul_private.home_snapshot() from public,anon,authenticated;
grant execute on function tawakkul_private.home_snapshot() to authenticated;
create function public.get_admin_home() returns jsonb
language sql security invoker set search_path = '' as $$ select tawakkul_private.home_snapshot() $$;
revoke all on function public.get_admin_home() from public,anon,authenticated;
grant execute on function public.get_admin_home() to authenticated;

-- Strictly validate localized text before it is stored in existing JSON columns.
create function tawakkul_private.validate_home_copy(p_copy jsonb,p_limit integer,p_lines boolean default false)
returns void language plpgsql set search_path = '' as $$
declare locale text; line jsonb;
begin
  if jsonb_typeof(p_copy) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_copy)) <> 2 then
    raise exception 'Both home languages are required' using errcode = '22023';
  end if;
  foreach locale in array array['en','ar'] loop
    if p_lines then
      if jsonb_typeof(p_copy->locale) is distinct from 'array' or jsonb_array_length(p_copy->locale) > 6
        or length((p_copy->locale)::text) > p_limit then
        raise exception 'Use up to six heading lines' using errcode = '22023';
      end if;
      for line in select value from jsonb_array_elements(p_copy->locale) loop
        if jsonb_typeof(line) <> 'string' or btrim(line #>> '{}') = '' then
          raise exception 'Invalid heading line' using errcode = '22023';
        end if;
      end loop;
    elsif jsonb_typeof(p_copy->locale) is distinct from 'string' or length(p_copy->>locale) > p_limit then
      raise exception 'Invalid localized home text' using errcode = '22023';
    end if;
  end loop;
end;
$$;
revoke all on function tawakkul_private.validate_home_copy(jsonb,integer,boolean) from public,anon,authenticated;

create function tawakkul_private.save_home(p_expected text,p_document jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s jsonb; m jsonb; a jsonb; i jsonb; entry jsonb; kind text; field text; locale text;
  section_order integer := 0; media_order integer; annotation_order integer; item_order integer;
  section_row public.home_sections; media_row public.home_media;
  annotation_row public.home_annotations; item_row public.home_section_items;
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(724830106);
  -- Protect against concurrent manager saves and direct edits to existing rows.
  perform 1 from public.home_pages for update;
  perform 1 from public.home_sections order by section_key for update;
  perform 1 from public.home_media order by id for update;
  perform 1 from public.home_annotations order by id for update;
  perform 1 from public.home_section_items order by id for update;
  perform 1 from public.home_products order by product_id for update;
  perform 1 from public.home_collections order by collection_id for update;
  if p_expected is null or p_expected is distinct from (tawakkul_private.home_snapshot()->>'version') then
    raise exception 'Home content changed; reload before saving' using errcode = '40001';
  end if;
  if jsonb_typeof(p_document) is distinct from 'object' or length(p_document::text) > 1000000
    or jsonb_typeof(p_document->'is_published') is distinct from 'boolean'
    or jsonb_typeof(p_document->'sections') is distinct from 'array'
    or jsonb_array_length(p_document->'sections') > 10 then
    raise exception 'Invalid home document' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct value->>'section_key') from jsonb_array_elements(p_document->'sections')) then
    raise exception 'Duplicate home layouts' using errcode = '22023';
  end if;
  foreach kind in array array['products','collections'] loop
    if jsonb_typeof(p_document->kind) is distinct from 'array'
      or jsonb_array_length(p_document->kind) > (case when kind='products' then 12 else 24 end) then
      raise exception 'Invalid home selection' using errcode = '22023';
    end if;
    if (select count(*) <> count(distinct value->>'id') from jsonb_array_elements(p_document->kind)) then
      raise exception 'Duplicate home selection' using errcode = '22023';
    end if;
  end loop;
  insert into public.home_pages(id,is_published) values(true,(p_document->>'is_published')::boolean)
    on conflict(id) do update set is_published=excluded.is_published;
  -- Replace this small editorial graph atomically. Stable media/annotation IDs
  -- are supplied by the snapshot; cascades remove only omitted Home content.
  delete from public.home_sections where page_id;
  for s in select value from jsonb_array_elements(p_document->'sections') loop
    if jsonb_typeof(s->'is_published') is distinct from 'boolean'
      or jsonb_typeof(s->'media') is distinct from 'array' or jsonb_array_length(s->'media') > 8
      or jsonb_typeof(s->'items') is distinct from 'array' or jsonb_array_length(s->'items') > 20 then
      raise exception 'Invalid home section' using errcode = '22023';
    end if;
    perform tawakkul_private.validate_home_copy(s->'title_lines',3100,true);
    foreach field in array array['eyebrow','primary_label','secondary_label'] loop
      perform tawakkul_private.validate_home_copy(s->field,160);
    end loop;
    perform tawakkul_private.validate_home_copy(s->'body',10000);
    perform tawakkul_private.validate_home_copy(s->'note',2000);
    foreach field in array array['primary_route','secondary_route'] loop
      if s->field is distinct from 'null'::jsonb and
        (jsonb_typeof(s->field) is distinct from 'string' or s->>field !~ '^/(shop|new-arrivals|kids|our-story|privacy|collections(/[a-z0-9-]+)?|product/[a-z0-9-]+)$') then
        raise exception 'Invalid home destination' using errcode = '22023';
      end if;
    end loop;
    if (s->>'is_published')::boolean then
      foreach locale in array array['en','ar'] loop
        if jsonb_array_length(s->'title_lines'->locale) = 0 then
          raise exception 'Visible sections require headings in both languages' using errcode = '22023';
        end if;
      end loop;
    end if;
    section_row := jsonb_populate_record(null::public.home_sections,s);
    insert into public.home_sections(section_key,eyebrow,title_lines,body,note,primary_label,primary_route,secondary_label,secondary_route,sort_order,is_published)
      values(section_row.section_key,section_row.eyebrow,section_row.title_lines,section_row.body,section_row.note,
        section_row.primary_label,section_row.primary_route,section_row.secondary_label,section_row.secondary_route,section_order,section_row.is_published);
    section_order := section_order+1;
    media_order := 0;
    for m in select value from jsonb_array_elements(s->'media') loop
      if jsonb_typeof(m->'is_published') is distinct from 'boolean'
        or jsonb_typeof(m->'annotations') is distinct from 'array' or jsonb_array_length(m->'annotations') > 4
        or (m->'url' is distinct from 'null'::jsonb and (jsonb_typeof(m->'url') is distinct from 'string' or m->>'url' !~ '^https://[^[:space:]]+$')) then
        raise exception 'Invalid home image' using errcode = '22023';
      end if;
      if not coalesce(case section_row.section_key
        when 'hero' then m->>'slot' in ('main','look')
        when 'intro' then m->>'slot' in ('main','secondary')
        when 'anatomy' then m->>'slot'='main'
        when 'sport' then m->>'slot' in ('main','secondary')
        when 'fabric' then m->>'slot' in ('tile-fabric','tile-stitching','tile-drape','figure-hood','figure-abaya')
        when 'kids' then m->>'slot'='main' when 'philosophy' then m->>'slot'='main'
        else false end,false) then
        raise exception 'Image slot does not belong to this layout' using errcode = '22023';
      end if;
      perform tawakkul_private.validate_home_copy(m->'alt',1000);
      perform tawakkul_private.validate_home_copy(m->'title',3000);
      perform tawakkul_private.validate_home_copy(m->'body',10000);
      media_row := jsonb_populate_record(null::public.home_media,m);
      insert into public.home_media(id,section_key,slot,url,alt,title,body,sort_order,is_published)
        values(media_row.id,section_row.section_key,media_row.slot,media_row.url,media_row.alt,media_row.title,media_row.body,media_order,media_row.is_published);
      media_order := media_order+1;
      annotation_order := 0;
      for a in select value from jsonb_array_elements(m->'annotations') loop
        if jsonb_typeof(a->'is_published') is distinct from 'boolean' then
          raise exception 'Invalid annotation visibility' using errcode = '22023';
        end if;
        perform tawakkul_private.validate_home_copy(a->'title',3000);
        perform tawakkul_private.validate_home_copy(a->'body',10000);
        annotation_row := jsonb_populate_record(null::public.home_annotations,a);
        insert into public.home_annotations(id,media_id,title,body,position,sort_order,is_published)
          values(annotation_row.id,media_row.id,annotation_row.title,annotation_row.body,annotation_row.position,annotation_order,annotation_row.is_published);
        annotation_order := annotation_order+1;
      end loop;
    end loop;
    if section_row.section_key <> 'sport' and jsonb_array_length(s->'items') > 0 then
      raise exception 'Only Sport Chic supports activity items' using errcode = '22023';
    end if;
    item_order := 0;
    for i in select value from jsonb_array_elements(s->'items') loop
      if jsonb_typeof(i->'is_published') is distinct from 'boolean' then
        raise exception 'Invalid activity visibility' using errcode = '22023';
      end if;
      perform tawakkul_private.validate_home_copy(i->'label',160);
      item_row := jsonb_populate_record(null::public.home_section_items,i);
      insert into public.home_section_items(id,section_key,label,sort_order,is_published)
        values(item_row.id,section_row.section_key,item_row.label,item_order,item_row.is_published);
      item_order := item_order+1;
    end loop;
  end loop;
  item_order := 0;
  for entry in select value from jsonb_array_elements(p_document->'products') loop
    if jsonb_typeof(entry->'is_published') is distinct from 'boolean' then raise exception 'Invalid product visibility' using errcode='22023'; end if;
    insert into public.home_products(product_id,sort_order,is_published) values((entry->>'id')::uuid,item_order,(entry->>'is_published')::boolean);
    item_order := item_order+1;
  end loop;
  item_order := 0;
  for entry in select value from jsonb_array_elements(p_document->'collections') loop
    if jsonb_typeof(entry->'is_published') is distinct from 'boolean'
      or not exists(select 1 from public.collections where id=(entry->>'id')::uuid and audience='women') then
      raise exception 'Invalid home collection' using errcode='22023';
    end if;
    insert into public.home_collections(collection_id,sort_order,is_published) values((entry->>'id')::uuid,item_order,(entry->>'is_published')::boolean);
    item_order := item_order+1;
  end loop;
  return tawakkul_private.home_snapshot();
end;
$$;
revoke all on function tawakkul_private.save_home(text,jsonb) from public,anon,authenticated;
grant execute on function tawakkul_private.save_home(text,jsonb) to authenticated;
create function public.save_admin_home(p_expected text,p_document jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select tawakkul_private.save_home(p_expected,p_document) $$;
revoke all on function public.save_admin_home(text,jsonb) from public,anon,authenticated;
grant execute on function public.save_admin_home(text,jsonb) to authenticated;

create function tawakkul_private.search_home_choices(p_kind text,p_search text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  if p_kind not in ('products','collections') or p_kind is null or p_search is null or length(p_search) > 120 then
    raise exception 'Invalid home catalog search' using errcode = '22023';
  end if;
  if p_kind='products' then
    return (select coalesce(jsonb_agg(to_jsonb(entry) order by entry.id),'[]'::jsonb) from (
      select p.id,p.name,true as is_published from public.products p
      where p.is_published and exists(select 1 from public.categories c where c.id=p.category_id and c.is_active)
        and (p_search='' or p.name->>'en' ilike '%'||p_search||'%' or p.name->>'ar' ilike '%'||p_search||'%' or p.slug ilike '%'||p_search||'%')
      order by p.id limit 30) entry);
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(entry) order by entry.id),'[]'::jsonb) from (
    select c.id,p.title as name,true as is_published from public.collections c join public.catalog_pages p on p.slug=c.page_slug
    where c.audience='women' and c.is_active and p.is_published
      and (p_search='' or p.title->>'en' ilike '%'||p_search||'%' or p.title->>'ar' ilike '%'||p_search||'%' or c.slug ilike '%'||p_search||'%')
    order by c.id limit 30) entry);
end;
$$;
revoke all on function tawakkul_private.search_home_choices(text,text) from public,anon,authenticated;
grant execute on function tawakkul_private.search_home_choices(text,text) to authenticated;
create function public.search_admin_home_choices(p_kind text,p_search text default '') returns jsonb
language sql stable security invoker set search_path = '' as $$ select tawakkul_private.search_home_choices(p_kind,p_search) $$;
revoke all on function public.search_admin_home_choices(text,text) from public,anon,authenticated;
grant execute on function public.search_admin_home_choices(text,text) to authenticated;
notify pgrst,'reload schema';
commit;
