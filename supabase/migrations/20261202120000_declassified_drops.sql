-- DECLASSIFIED drops.
--
-- products.drop_at: until this time the product is "classified": the site
-- shows it behind redaction bars with a countdown, create-order refuses it,
-- link previews and the sitemap leave it out. Null = a normal product.
--
-- drop_subscriptions: Telegram chats that pressed NOTIFY_ME
-- (t.me/metallurgTm_bot?start=drop_<product id>). At drop_at the bot messages
-- each one and sets notified_at.

alter table public.products
  add column if not exists drop_at timestamp with time zone;

comment on column public.products.drop_at is
  'DECLASSIFIED drop time. Classified (redacted, not for sale) before it; null = normal product.';

create table if not exists public.drop_subscriptions (
  product_id uuid not null references public.products (id) on delete cascade,
  chat_id bigint not null,
  created_at timestamp with time zone not null default now(),
  notified_at timestamp with time zone,
  constraint drop_subscriptions_pkey primary key (product_id, chat_id)
);

create index if not exists drop_subscriptions_pending_idx
  on public.drop_subscriptions (product_id) where notified_at is null;

alter table public.drop_subscriptions enable row level security;

-- Admins see how many people wait for a drop.
drop policy if exists "Admins can select drop_subscriptions" on public.drop_subscriptions;
create policy "Admins can select drop_subscriptions" on public.drop_subscriptions
  for select to authenticated using (is_admin());

-- The Telegram bot role subscribes chats and marks them notified.
grant select, insert, update on public.drop_subscriptions to metallurg_bot;
drop policy if exists "Bot manages drop_subscriptions" on public.drop_subscriptions;
create policy "Bot manages drop_subscriptions" on public.drop_subscriptions
  for all to metallurg_bot using (true) with check (true);
