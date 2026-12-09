begin;
create table public.customer_care_pages (
  page_key text primary key check (page_key in ('faq','shipping','privacy','terms')),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  is_published boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.customer_care_pages enable row level security;
revoke all on public.customer_care_pages from public, anon, authenticated;
grant select on public.customer_care_pages to anon, authenticated;
create policy "Published customer care pages" on public.customer_care_pages
for select to anon, authenticated using (is_published);
create policy "Managers read customer care drafts" on public.customer_care_pages
for select to authenticated using ((select tawakkul_private.is_product_manager()));

create function tawakkul_private.save_customer_care(p_key text, p_expected timestamptz, p_content jsonb, p_published boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_page public.customer_care_pages%rowtype; item jsonb; pair jsonb; field text; ids text[] := '{}';
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  select * into current_page from public.customer_care_pages where page_key=p_key for update;
  if not found or p_expected is null or current_page.updated_at <> p_expected then
    raise exception 'Content changed elsewhere' using errcode='40001';
  end if;
  if p_published is null or jsonb_typeof(p_content) is distinct from 'object'
    or octet_length(p_content::text)>500000 or jsonb_typeof(p_content->'entries') is distinct from 'array'
    then raise exception 'Invalid content' using errcode='22023'; end if;
  if jsonb_array_length(p_content->'entries')>100 then raise exception 'Too many sections' using errcode='22023'; end if;
  foreach field in array array['eyebrow','intro'] loop
    pair := p_content->field;
    if jsonb_typeof(pair) is distinct from 'object' or jsonb_typeof(pair->'en') is distinct from 'string'
      or jsonb_typeof(pair->'ar') is distinct from 'string' or length(pair->>'en')>3000 or length(pair->>'ar')>3000
      then raise exception 'Invalid page text' using errcode='22023'; end if;
  end loop;
  for item in select value from jsonb_array_elements(p_content->'entries') loop
    if jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
      or item->>'id'=any(ids) then raise exception 'Invalid section id' using errcode='22023'; end if;
    ids := array_append(ids,item->>'id');
    foreach field in array array['group','title','body'] loop
      pair := item->field;
      if jsonb_typeof(pair) is distinct from 'object' or jsonb_typeof(pair->'en') is distinct from 'string'
        or jsonb_typeof(pair->'ar') is distinct from 'string'
        or length(pair->>'en') > (case when field='body' then 10000 else 300 end)
        or length(pair->>'ar') > (case when field='body' then 10000 else 300 end)
        then raise exception 'Invalid section text' using errcode='22023'; end if;
    end loop;
    if (btrim(item->'title'->>'en')='' and btrim(item->'body'->>'en')<>'')
      or (btrim(item->'title'->>'ar')='' and btrim(item->'body'->>'ar')<>'')
      or (btrim(item->'title'->>'en')<>'' and btrim(item->'body'->>'en')='')
      or (btrim(item->'title'->>'ar')<>'' and btrim(item->'body'->>'ar')='')
      or (btrim(item->'title'->>'en')='' and btrim(item->'title'->>'ar')='')
      then raise exception 'Each section needs a title and body in at least one language' using errcode='22023'; end if;
  end loop;
  if p_published and jsonb_array_length(p_content->'entries')=0 then raise exception 'Add content before publishing' using errcode='22023'; end if;
  update public.customer_care_pages set content=p_content,is_published=p_published,updated_at=clock_timestamp()
    where page_key=p_key returning * into current_page;
  return jsonb_build_object('content',current_page.content,'is_published',current_page.is_published,'updated_at',current_page.updated_at);
end;
$$;
revoke all on function tawakkul_private.save_customer_care(text,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function tawakkul_private.save_customer_care(text,timestamptz,jsonb,boolean) to authenticated;
create function public.save_admin_customer_care(p_key text,p_expected timestamptz,p_content jsonb,p_published boolean)
returns jsonb language sql security invoker set search_path='' as $$
  select tawakkul_private.save_customer_care(p_key,p_expected,p_content,p_published)
$$;
revoke all on function public.save_admin_customer_care(text,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.save_admin_customer_care(text,timestamptz,jsonb,boolean) to authenticated;
-- Preserve the current storefront copy, including its pending-policy wording.


insert into public.customer_care_pages(page_key,content,is_published) values
('faq','{"eyebrow":{"en":"Frequently asked questions","ar":"الأسئلة الشائعة"},"intro":{"en":"Answers to common questions about orders, sizing, delivery and payment. Store policies will be confirmed before launch.","ar":"إجابات عن الأسئلة الشائعة حول الطلبات والمقاسات والتوصيل والدفع. ستُعتمد سياسات المتجر قبل إطلاقه."},"entries":[{"id":"orders-account","group":{"en":"Orders","ar":"الطلبات"},"title":{"en":"Do I need an account to place an order?","ar":"هل أحتاج إلى حساب لتقديم طلب؟"},"body":{"en":"Account and guest checkout options will be confirmed when the store opens.","ar":"سيُعلن عن خيارات إتمام الشراء بحساب أو كضيف عند افتتاح المتجر."}},{"id":"orders-tracking","group":{"en":"Orders","ar":"الطلبات"},"title":{"en":"How can I track my order?","ar":"كيف يمكنني تتبّع طلبي؟"},"body":{"en":"If you have an order confirmation, check it for tracking details. You can also contact us with your order reference.","ar":"إذا وصلكم تأكيد للطلب، تحقّقوا مما إذا كان يتضمّن معلومات التتبّع. يمكنكم أيضًا التواصل معنا وإرفاق مرجع الطلب."}},{"id":"orders-change","group":{"en":"Orders","ar":"الطلبات"},"title":{"en":"Can I change or cancel my order?","ar":"هل يمكنني تعديل طلبي أو إلغاؤه؟"},"body":{"en":"Contact us as soon as possible with your order reference. The store’s change and cancellation policy is pending confirmation.","ar":"تواصلوا معنا في أقرب وقت ممكن مع ذكر مرجع الطلب. سياسة التعديل والإلغاء قيد الاعتماد."}},{"id":"sizing-fit","group":{"en":"Sizing","ar":"المقاسات"},"title":{"en":"Which size should I choose?","ar":"أيّ مقاس أختار؟"},"body":{"en":"Our size guide is being prepared. If you need help with a particular piece, tell us which one you’re considering.","ar":"نعمل على إعداد دليل المقاسات. إذا احتجتم إلى مساعدة في اختيار مقاس قطعة معيّنة، أخبرونا باسمها."}},{"id":"sizing-custom","group":{"en":"Sizing","ar":"المقاسات"},"title":{"en":"Do you offer custom sizing?","ar":"هل يتوفّر التفصيل حسب المقاس؟"},"body":{"en":"Custom sizing availability and timing are pending confirmation. Contact us about the piece you’re interested in.","ar":"توفر التفصيل حسب المقاس ومدته قيد التأكيد. تواصلوا معنا بشأن القطعة التي تهمّكم."}},{"id":"shipping-destinations","group":{"en":"Shipping & Returns","ar":"الشحن والإرجاع"},"title":{"en":"Where do you ship?","ar":"إلى أين تشحنون؟"},"body":{"en":"Shipping destinations will be confirmed before launch.","ar":"سيتم تأكيد وجهات الشحن قبل إطلاق المتجر."}},{"id":"shipping-returns","group":{"en":"Shipping & Returns","ar":"الشحن والإرجاع"},"title":{"en":"What is your return policy?","ar":"ما سياسة الإرجاع؟"},"body":{"en":"See Shipping & Returns for updates. Return and exchange terms are pending confirmation.","ar":"راجعوا صفحة الشحن والإرجاع للاطلاع على المستجدّات. شروط الإرجاع والاستبدال قيد الاعتماد."}},{"id":"payment-methods","group":{"en":"Payment","ar":"الدفع"},"title":{"en":"Which payment methods are accepted?","ar":"ما طرق الدفع المقبولة؟"},"body":{"en":"Accepted payment methods will be confirmed before checkout opens.","ar":"سيتم تأكيد طرق الدفع قبل إتاحة إتمام الشراء."}}]}'::jsonb,true),
('shipping','{"eyebrow":{"en":"Legal","ar":"السياسات القانونية"},"intro":{"en":"Draft for review. Tawakkul will confirm the final policy before launch.","ar":"مسودة للمراجعة. سيؤكّد توكُّل السياسة النهائية قبل إطلاق المتجر."},"entries":[{"id":"delivery","group":{"en":"","ar":""},"title":{"en":"Delivery options","ar":"خيارات التوصيل"},"body":{"en":"Delivery methods, estimated timings and charges will be confirmed before checkout opens.","ar":"سيتم تأكيد طرق التوصيل والمدد التقديرية والرسوم قبل إتاحة إتمام الشراء."}},{"id":"destinations","group":{"en":"","ar":""},"title":{"en":"Shipping destinations","ar":"وجهات الشحن"},"body":{"en":"Tawakkul will confirm the destinations it serves before launch.","ar":"سيؤكّد توكُّل وجهات الشحن المتاحة قبل إطلاق المتجر."}},{"id":"custom","group":{"en":"","ar":""},"title":{"en":"Custom-sized pieces","ar":"القطع المفصّلة حسب المقاس"},"body":{"en":"Production and delivery timings for custom-sized pieces are pending confirmation.","ar":"مدد تجهيز القطع المفصّلة حسب المقاس وتوصيلها قيد التأكيد."}},{"id":"returns","group":{"en":"","ar":""},"title":{"en":"Returns & exchanges","ar":"الإرجاع والاستبدال"},"body":{"en":"Eligibility, return windows and the exchange process are pending confirmation.","ar":"شروط الأهلية ومهل الإرجاع وإجراءات الاستبدال قيد الاعتماد."}},{"id":"contact","group":{"en":"","ar":""},"title":{"en":"Contact","ar":"التواصل"},"body":{"en":"Get in touch with Customer Care if you have a question about delivery or returns.","ar":"تواصلوا مع خدمة العملاء إذا كانت لديكم أسئلة حول التوصيل أو الإرجاع."}}]}'::jsonb,true),
('privacy','{"eyebrow":{"en":"Legal","ar":"السياسات القانونية"},"intro":{"en":"Draft for review. Tawakkul will confirm the final policy before launch.","ar":"مسودة للمراجعة. سيؤكّد توكُّل السياسة النهائية قبل إطلاق المتجر."},"entries":[{"id":"collection","group":{"en":"","ar":""},"title":{"en":"Information we collect","ar":"المعلومات التي نجمعها"},"body":{"en":"The contact form asks for your name, email address, topic and message. You can also provide an order reference.","ar":"يطلب نموذج التواصل الاسم والبريد الإلكتروني والموضوع والرسالة. ويمكنكم إضافة مرجع الطلب."}},{"id":"usage","group":{"en":"","ar":""},"title":{"en":"How we use information","ar":"كيف نستخدم المعلومات"},"body":{"en":"Customer Care uses the information you submit to review your enquiry and respond.","ar":"يستخدم فريق خدمة العملاء المعلومات التي ترسلونها لمراجعة استفساركم والردّ عليه."}},{"id":"local_storage","group":{"en":"","ar":""},"title":{"en":"Language preference","ar":"تفضيل اللغة"},"body":{"en":"The storefront saves your selected language in your browser so it can restore your preference on your next visit.","ar":"يحفظ المتجر اللغة التي اخترتموها في متصفحكم لاستعادتها عند زيارتكم التالية."}},{"id":"rights","group":{"en":"","ar":""},"title":{"en":"Your privacy enquiries","ar":"استفسارات الخصوصية"},"body":{"en":"You can contact Customer Care with questions about the information you submit. The full privacy policy is pending review.","ar":"يمكنكم التواصل مع خدمة العملاء للاستفسار عن المعلومات التي ترسلونها. سياسة الخصوصية الكاملة قيد المراجعة."}},{"id":"contact","group":{"en":"","ar":""},"title":{"en":"Contact","ar":"التواصل"},"body":{"en":"Use our contact form for privacy enquiries. Leave out passwords and payment details.","ar":"استخدموا نموذج التواصل للاستفسارات المتعلقة بالخصوصية. يرجى عدم إدخال كلمات المرور أو بيانات الدفع."}}]}'::jsonb,true),
('terms','{"eyebrow":{"en":"Legal","ar":"السياسات القانونية"},"intro":{"en":"Draft for review. Tawakkul will confirm the final policy before launch.","ar":"مسودة للمراجعة. سيؤكّد توكُّل السياسة النهائية قبل إطلاق المتجر."},"entries":[{"id":"introduction","group":{"en":"","ar":""},"title":{"en":"Introduction","ar":"مقدّمة"},"body":{"en":"This draft outlines the areas Tawakkul will cover in its final store terms.","ar":"تعرض هذه المسودة الموضوعات التي ستتناولها الشروط النهائية لمتجر توكُّل."}},{"id":"orders","group":{"en":"","ar":""},"title":{"en":"Orders & pricing","ar":"الطلبات والأسعار"},"body":{"en":"Order acceptance, pricing and currency details will be confirmed before checkout opens.","ar":"سيتم تأكيد تفاصيل قبول الطلبات والأسعار والعملة قبل إتاحة إتمام الشراء."}},{"id":"payment","group":{"en":"","ar":""},"title":{"en":"Payment","ar":"الدفع"},"body":{"en":"Accepted payment methods are pending confirmation.","ar":"طرق الدفع المقبولة قيد التأكيد."}},{"id":"delivery","group":{"en":"","ar":""},"title":{"en":"Delivery & returns","ar":"التوصيل والإرجاع"},"body":{"en":"See Shipping & Returns for the current status of delivery and return terms.","ar":"راجعوا صفحة الشحن والإرجاع للاطّلاع على آخر المستجدّات بشأن شروط التوصيل والإرجاع."}},{"id":"intellectual_property","group":{"en":"","ar":""},"title":{"en":"Intellectual property","ar":"الملكية الفكرية"},"body":{"en":"The final terms will cover the use of Tawakkul’s brand assets, imagery and content.","ar":"ستتناول الشروط النهائية استخدام عناصر هوية توكُّل وصوره ومحتواه."}}]}'::jsonb,true);
notify pgrst, 'reload schema';
commit;
