-- Field reports are written only by the submit-review edge function.
--
-- Before: anyone could insert a review for any completed order whose id they
-- knew (every public review showed one), for any product, with any date and
-- text length, and upload files to review-images without an order.
-- Apply AFTER submit-review is deployed and the site that uses it is live:
-- the old review form writes to the table directly.

-- 1. No direct writes from the browser.
drop policy if exists "Public can insert reviews" on public.reviews;
drop policy if exists "Anyone can upload review images" on storage.objects;
revoke execute on function public.is_order_completed(uuid) from public, anon, authenticated;

-- 2. The table itself is private; the site reads the view below.
drop policy if exists "Reviews are publicly readable" on public.reviews;

-- 3. Limits the edge function also checks.
alter table public.reviews
  add constraint reviews_body_length check (body is null or char_length(body) <= 1000),
  add constraint reviews_author_length check (author_name is null or char_length(author_name) <= 100),
  add constraint reviews_images_max check (cardinality(image_urls) <= 3);

-- One report per order.
create unique index if not exists reviews_order_id_key on public.reviews (order_id);

-- 4. Public view without order ids (they let anyone act on an order).
drop view if exists public.reviews_with_order_items;
create view public.reviews_with_order_items with (security_invoker = false) as
  select r.id, r.product_id, r.author_name, r.rating, r.size_purchased, r.body,
         r.image_urls, r.created_at, o.items as order_items
    from public.reviews r
    join public.orders o on o.id = r.order_id;
revoke all on public.reviews_with_order_items from anon, authenticated;
grant select on public.reviews_with_order_items to anon, authenticated;
