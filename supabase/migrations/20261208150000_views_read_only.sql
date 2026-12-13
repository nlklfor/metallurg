-- Hotfix: public views are read-only for visitors.
--
-- Supabase grants anon/authenticated every privilege on new objects in
-- public. classified_drops is a single-table view, so Postgres made it
-- updatable, and as a SECURITY DEFINER view (security_invoker = false) its
-- writes ran with the owner's rights, past RLS: a visitor could change a
-- classified product's drop_at / stock_status or insert products through it.
-- Both views are only ever read by the site.

revoke insert, update, delete, truncate, references, trigger
  on public.classified_drops from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.reviews_with_order_items from anon, authenticated;

