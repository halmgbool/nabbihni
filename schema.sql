-- =====================================================================
-- نبّهني: الجداول والصلاحيات
-- طريقة التشغيل: Supabase > SQL Editor > New query > الصق الملف كله > Run
-- تشغّله مرة وحدة بس.
-- =====================================================================


-- ---------------------------------------------------------------------
-- ١. جدول الوثائق
-- كل سطر = وثيقة وحدة. التاريخ ينحفظ ميلادي دائماً،
-- و calendar يقول كيف المستخدم يبي يشوفه (هجري أو ميلادي).
-- لون الوثيقة ما ينحفظ، يتحسب في التطبيق من الأيام الباقية.
-- ---------------------------------------------------------------------
create table public.documents (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  doc_type     text not null,                       -- نوع الوثيقة: إقامة، رخصة بلدية...
  owner_name   text not null,                       -- صاحب الوثيقة: المنشأة، محمد (عامل)...
  expiry_date  date not null,                       -- تاريخ الانتهاء (ميلادي)
  calendar     text not null default 'gregorian'
               check (calendar in ('hijri', 'gregorian')),
  note         text,                                -- ملاحظة (اختياري)
  image_path   text,                                -- مسار الصورة في Storage (اختياري)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index documents_user_expiry_idx on public.documents (user_id, expiry_date);


-- ---------------------------------------------------------------------
-- ٢. جدول الإعدادات (سطر واحد لكل مستخدم)
-- email_alerts ينحفظ من الحين، والإرسال الفعلي بعد الهاكاثون.
-- ---------------------------------------------------------------------
create table public.settings (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  email_alerts  boolean not null default false,
  push_alerts   boolean not null default false,
  updated_at    timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- ٣. أجهزة المستخدم للإشعارات (Push)
-- كل جوال أو متصفح فعّل الإشعارات = سطر.
-- ---------------------------------------------------------------------
create table public.push_devices (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint    text not null unique,                 -- عنوان الجهاز اللي يستقبل الإشعار
  p256dh      text not null,                        -- مفاتيح تشفير الإشعار (يعطيها المتصفح)
  auth_key    text not null,
  created_at  timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- ٤. سجل الإشعارات المرسلة (عشان ما يوصل نفس الإشعار مرتين)
-- expiry_date داخل في القيد: إذا جُددت الوثيقة يتغير التاريخ،
-- فترجع التنبيهات تشتغل من جديد.
-- ---------------------------------------------------------------------
create table public.alerts_sent (
  id           bigint generated always as identity primary key,
  document_id  uuid not null references public.documents (id) on delete cascade,
  stage        text not null check (stage in ('30', '14', '7', 'expired')),
  expiry_date  date not null,
  sent_at      timestamptz not null default now(),
  unique (document_id, stage, expiry_date)
);


-- ---------------------------------------------------------------------
-- ٥. تحديث updated_at تلقائياً عند أي تعديل
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger documents_updated_at
  before update on public.documents
  for each row execute function public.set_updated_at();

create trigger settings_updated_at
  before update on public.settings
  for each row execute function public.set_updated_at();


-- =====================================================================
-- الصلاحيات (RLS): كل مستخدم يشوف ويعدّل بياناته هو بس
-- =====================================================================
alter table public.documents    enable row level security;
alter table public.settings     enable row level security;
alter table public.push_devices enable row level security;
alter table public.alerts_sent  enable row level security;

-- الوثائق: قراءة وإضافة وتعديل وحذف لصاحبها بس
create policy "documents: read own" on public.documents
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "documents: insert own" on public.documents
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "documents: update own" on public.documents
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "documents: delete own" on public.documents
  for delete to authenticated using ((select auth.uid()) = user_id);

-- الإعدادات: قراءة وإضافة وتعديل لصاحبها بس
create policy "settings: read own" on public.settings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "settings: insert own" on public.settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "settings: update own" on public.settings
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- الأجهزة: صاحبها يضيف ويشوف ويحذف أجهزته بس
create policy "push_devices: read own" on public.push_devices
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "push_devices: insert own" on public.push_devices
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "push_devices: delete own" on public.push_devices
  for delete to authenticated using ((select auth.uid()) = user_id);

-- alerts_sent: بدون أي صلاحية للمستخدمين.
-- الخادم (دالة الإشعارات) بس يقدر يكتب فيه.


-- =====================================================================
-- صور الوثائق (Storage): مجلد خاص، لكل مستخدم مجلد باسمه
-- مسار الصورة: <رقم المستخدم>/<اسم الملف>
-- الحد: ٥ ميجا، صور أو PDF
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'doc-images', 'doc-images', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
on conflict (id) do nothing;

create policy "doc-images: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'doc-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "doc-images: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'doc-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "doc-images: update own" on storage.objects
  for update to authenticated
  using (bucket_id = 'doc-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "doc-images: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'doc-images' and (storage.foldername(name))[1] = (select auth.uid())::text);


-- =====================================================================
-- إضافات بعد الاختبار
-- =====================================================================

-- صلاحية الوصول للجداول من التطبيق (RLS يحصرها في بيانات كل مستخدم)
grant select, insert, update, delete on public.documents to authenticated;
grant select, insert, update on public.settings to authenticated;
grant select, insert, delete on public.push_devices to authenticated;

-- وثائق تجريبية للعرض: تنضاف لحساب المستخدم نفسه بس، وإذا ما عنده وثائق
create or replace function public.seed_demo_documents_for(target uuid)
returns integer language plpgsql set search_path = '' as $$
declare inserted integer;
begin
  if exists (select 1 from public.documents where user_id = target) then return 0; end if;
  insert into public.documents (user_id, doc_type, owner_name, expiry_date, calendar, note) values
    (target, 'رخصة بلدية', 'المنشأة', current_date - 3, 'gregorian', 'بيانات تجريبية'),
    (target, 'إقامة', 'محمد (عامل)', current_date + 5, 'hijri', 'بيانات تجريبية'),
    (target, 'استمارة', 'شاحنة التوزيع', current_date + 12, 'gregorian', 'بيانات تجريبية'),
    (target, 'التأكيد السنوي للسجل التجاري', 'المنشأة', current_date + 26, 'gregorian', 'بيانات تجريبية'),
    (target, 'إقامة', 'أحمد (سائق)', current_date + 90, 'hijri', 'بيانات تجريبية'),
    (target, 'رخصة قيادة', 'أحمد (سائق)', current_date + 200, 'gregorian', 'بيانات تجريبية'),
    (target, 'هوية وطنية', 'أنا', current_date + 400, 'hijri', 'بيانات تجريبية');
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
revoke all on function public.seed_demo_documents_for(uuid) from public, anon;
grant execute on function public.seed_demo_documents_for(uuid) to authenticated;

create or replace function public.seed_my_demo_documents()
returns integer language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  return public.seed_demo_documents_for(auth.uid());
end;
$$;
revoke all on function public.seed_my_demo_documents() from public, anon;
grant execute on function public.seed_my_demo_documents() to authenticated;


-- =====================================================================
-- إشعارات الجوال (Push)
-- =====================================================================
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- إعدادات الخادم: مخفية عن التطبيق. المفاتيح ينولدها الخادم بنفسه أول مرة.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.push_config (
  id int primary key default 1 check (id = 1),
  vapid_public text,
  vapid_private_jwk jsonb,
  cron_secret text not null default encode(extensions.gen_random_bytes(24), 'hex')
);
insert into private.push_config (id) values (1);

create or replace function public.get_push_config()
returns table (vapid_public text, vapid_private_jwk jsonb, cron_secret text)
language sql security definer set search_path = '' as $$
  select vapid_public, vapid_private_jwk, cron_secret from private.push_config where id = 1;
$$;
revoke all on function public.get_push_config() from public, anon, authenticated;
grant execute on function public.get_push_config() to service_role;

create or replace function public.init_push_keys(pub text, priv jsonb)
returns text language sql security definer set search_path = '' as $$
  update private.push_config set vapid_public = pub, vapid_private_jwk = priv where id = 1 and vapid_public is null;
  select vapid_public from private.push_config where id = 1;
$$;
revoke all on function public.init_push_keys(text, jsonb) from public, anon, authenticated;
grant execute on function public.init_push_keys(text, jsonb) to service_role;

-- المفتاح العام بس، للمستخدم المسجّل
create or replace function public.get_vapid_public_key()
returns text language sql security definer set search_path = '' as $$
  select vapid_public from private.push_config where id = 1;
$$;
revoke all on function public.get_vapid_public_key() from public, anon;
grant execute on function public.get_vapid_public_key() to authenticated;

-- تسجيل هذا المتصفح للمستخدم الحالي
create or replace function public.register_push_device(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.push_devices where endpoint = p_endpoint;
  insert into public.push_devices (user_id, endpoint, p256dh, auth_key) values (auth.uid(), p_endpoint, p_p256dh, p_auth);
end;
$$;
revoke all on function public.register_push_device(text, text, text) from public, anon;
grant execute on function public.register_push_device(text, text, text) to authenticated;

grant select, insert on public.alerts_sent to service_role;
grant select, delete on public.push_devices to service_role;
grant select on public.documents to service_role;

-- كل يوم 06:00 UTC = الساعة ٩ الصبح بتوقيت الرياض
select cron.schedule('nabbihni-daily-reminders', '0 6 * * *', $$
  select net.http_post(
    url := 'https://corbiidsudhkobfcgvun.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select cron_secret from private.push_config where id = 1)),
    body := '{"mode":"daily"}'::jsonb, timeout_milliseconds := 60000);
$$);
