-- DECLASSIFIED drops, real secrecy.
--
-- Until now a classified product was only hidden visually: its name, photos and
-- price still reached the browser (DevTools showed them). Now:
--
-- 1. The products table returns classified rows (drop_at in the future) only to
--    admins and the Telegram bot. The site, link previews and the sitemap don't
--    receive them at all.
-- 2. The view public.classified_drops gives the site what it may show before
--    T-0: id, category, stock status and drop time. No name, slug, photos,
--    price or sizes.
--
-- At drop_at the row simply starts matching the public policy again.

-- Two policies: anon may not execute is_admin(), so it gets its own.
drop policy if exists "Public can view products" on public.products;
drop policy if exists "Anon can view released products" on public.products;
create policy "Anon can view released products" on public.products
  for select to anon
  using (drop_at is null or drop_at <= now());
drop policy if exists "Users can view released products" on public.products;
create policy "Users can view released products" on public.products
  for select to authenticated
  using (drop_at is null or drop_at <= now() or is_admin());

drop policy if exists "Bot can select products" on public.products;
create policy "Bot can select products" on public.products
  for select to metallurg_bot using (true);

create or replace view public.classified_drops
with (security_invoker = false) as
  select p.id, p.category, p.stock_status, p.drop_at, p.created_at
    from public.products p
   where p.drop_at > now();

comment on view public.classified_drops is
  'Safe teaser columns of products whose DECLASSIFIED drop has not happened yet (no name, slug, photos, price).';

revoke all on public.classified_drops from public;
grant select on public.classified_drops to anon, authenticated;
