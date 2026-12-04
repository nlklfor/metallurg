-- 1. CONDITION as a fixed scale.
--    products.condition: 'DS' (deadstock, new unworn) | 'VNDS' (worn once or
--    twice) | 'USED'; condition_grade 1–10 for worn items. Old free text
--    "New…" becomes DS.
update public.products set condition = 'DS' where condition ilike 'new%';
update public.products set condition = null
 where condition is not null and condition not in ('DS', 'VNDS', 'USED');

alter table public.products
  add column if not exists condition_grade smallint;

alter table public.products drop constraint if exists products_condition_check;
alter table public.products add constraint products_condition_check
  check (condition is null or condition in ('DS', 'VNDS', 'USED'));
alter table public.products drop constraint if exists products_condition_grade_check;
alter table public.products add constraint products_condition_grade_check
  check (condition_grade is null or condition_grade between 1 and 10);

comment on column public.products.condition is 'DS | VNDS | USED (null = not set)';
comment on column public.products.condition_grade is '1–10, for VNDS / USED';

-- 2. REQUEST_OBJECT: requests for pieces that aren't in the archive.
--    Written only by the request-object edge function (service role, rate
--    limited); the owner gets a Telegram alert and replies to `contact`
--    manually. Admins read and update them in the control room.
create table if not exists public.object_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  model text not null check (char_length(model) between 2 and 200),
  size text check (char_length(size) <= 20),
  budget integer check (budget is null or budget between 0 and 10000000), -- UAH
  contact text not null check (char_length(contact) between 3 and 100),
  notes text check (char_length(notes) <= 1000),
  source_product_id uuid references public.products (id) on delete set null,
  status text not null default 'new'
    check (status in ('new', 'searching', 'found', 'closed')),
  admin_note text check (char_length(admin_note) <= 1000),
  image_paths text[] not null default '{}' check (cardinality(image_paths) <= 3), -- request-images bucket
  updated_at timestamp with time zone not null default now()
);

create index if not exists object_requests_created_idx on public.object_requests (created_at desc);

alter table public.object_requests enable row level security;

drop policy if exists "Admins can select object_requests" on public.object_requests;
create policy "Admins can select object_requests" on public.object_requests
  for select to authenticated using (is_admin());

drop policy if exists "Admins can update object_requests" on public.object_requests;
create policy "Admins can update object_requests" on public.object_requests
  for update to authenticated using (is_admin()) with check (is_admin());

drop policy if exists "Admins can delete object_requests" on public.object_requests;
create policy "Admins can delete object_requests" on public.object_requests
  for delete to authenticated using (is_admin());

-- 3. Reference photos for requests (up to 3). Private bucket: only the
--    request-object edge function (service role) uploads; admins view them
--    through signed URLs and remove them with the request.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('request-images', 'request-images', false, 4194304, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Admins read request images" on storage.objects;
create policy "Admins read request images" on storage.objects
  for select to authenticated using (bucket_id = 'request-images' and is_admin());

drop policy if exists "Admins delete request images" on storage.objects;
create policy "Admins delete request images" on storage.objects
  for delete to authenticated using (bucket_id = 'request-images' and is_admin());
