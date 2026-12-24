-- =============================================================================
-- METALLURG — snapshot of the live database schema (public schema + the bits
-- of storage/cron it relies on). Supabase project: metallurgStore.
--
-- Snapshot taken 2026-12-21, after migration 20261221100000_offer_range.
--
-- What this file is for:
--   * One place to read the whole schema instead of piecing it together from
--     the dashboard. The early history (before 2026-08) was applied from the
--     SQL editor and never committed, so supabase/migrations/ alone can't
--     rebuild the database.
--   * Rebuilding the schema on a fresh Supabase project (a staging copy, or
--     disaster recovery): run this file once in the SQL editor. It creates
--     structure only, no data.
--
-- It is NOT a migration: don't add it to supabase/migrations/. Keep making
-- changes as new migrations, and refresh this file when the schema changes
-- (ask Claude to "refresh supabase/schema.sql from the live DB").
--
-- Supabase-managed schemas (auth, storage, realtime, vault, extensions…) are
-- created by the platform and are not repeated here.
-- =============================================================================


-- ─── Extensions ──────────────────────────────────────────────────────────────
-- pgcrypto, uuid-ossp, pg_stat_statements and supabase_vault are enabled on
-- every Supabase project by default.
create extension if not exists pg_cron with schema pg_catalog;


-- ─── Types ───────────────────────────────────────────────────────────────────
create type public.order_status as enum (
  'pending', 'waiting_for_payment', 'paid', 'processing', 'shipped', 'completed', 'cancelled'
);

create type public.product_category as enum ('apparel', 'footwear', 'accessories');


-- ─── Tables ──────────────────────────────────────────────────────────────────

-- Supabase Auth users allowed into the admin panel (checked by is_admin()).
create table public.admins (
  user_id uuid not null,
  created_at timestamp with time zone default now() not null,
  constraint admins_pkey primary key (user_id),
  constraint admins_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);

-- Telegram users who started the bot (written by the bot over a direct DB connection).
create table public.bot_users (
  tg_username text,                     -- lowercased @username, optional
  chat_id bigint not null,              -- = Telegram user id (private chats only)
  created_at timestamp with time zone default now(),
  drop_alerts boolean not null default true,     -- wants "new in archive" messages
  blocked_at timestamp with time zone,           -- user blocked the bot
  constraint bot_users_pkey primary key (chat_id),
  constraint bot_users_tg_username_key unique (tg_username)
);

-- Key/value state for the bot's loops (drop-alert timestamps).
create table public.bot_state (
  key text primary key,
  value text not null,
  updated_at timestamp with time zone not null default now()
);

-- Rate-limit log for the public edge functions. Cleaned daily by pg_cron.
create table public.lookup_attempts (
  id uuid default gen_random_uuid() not null,
  identifier text not null,
  source text not null,
  created_at timestamp with time zone default now() not null,
  constraint lookup_attempts_pkey primary key (id)
);

create table public.products (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  name text,
  price integer,                       -- UAH
  description text,
  image_url jsonb,                     -- array of URLs
  sizes jsonb,
  is_new boolean,
  stock_status text,                   -- 'in_stock' | 'out_of_stock' | 'pre_order'
  slug text,
  quantity smallint default '1'::smallint,  -- = sum(size_stock) when size_stock is set (trigger)
  materials text,
  weight text,                         -- kg, used for Nova Poshta delivery cost
  box text,
  condition text,                      -- 'DS' | 'VNDS' | 'USED' (null = not set)
  condition_grade smallint,            -- 1–10, for VNDS / USED
  category public.product_category,
  sku text,
  size_stock jsonb default '{}'::jsonb, -- {"42": 2, "43": 1}
  drop_at timestamp with time zone,    -- DECLASSIFIED drop: classified (redacted, not for sale) before it
  offers_open boolean default false not null, -- MAKE_OFFER button on the site
  offer_max_discount integer default 500 not null  -- MAKE_OFFER range: price − this … price − 50, step 50
    check (offer_max_discount between 50 and 1000000 and offer_max_discount % 50 = 0),
  real_images text[] default '{}' not null,       -- PRE_OWNED: as-is photos behind REAL_PHOTOS
  wear_notes jsonb default '[]'::jsonb not null,  -- PRE_OWNED: [{text, photo?}] condition lines
  constraint products_pkey primary key (id),
  constraint products_condition_check check (condition is null or condition in ('DS', 'VNDS', 'USED')),
  constraint products_condition_grade_check check (condition_grade is null or condition_grade between 1 and 10),
  constraint products_wear_notes_array check (jsonb_typeof(wear_notes) = 'array')
);

-- Promo codes: percent or fixed UAH off the ITEMS (never delivery), optional
-- total-use limit and minimum items subtotal. Admin-only; checked by the
-- check-promo edge function, applied and counted inside create_order().
create table public.promo_codes (
  code text primary key check (code ~ '^[A-Z0-9_-]{3,32}$'),     -- stored upper case
  kind text not null check (kind in ('percent', 'fixed')),
  value integer not null check (
    (kind = 'percent' and value between 1 and 90)
    or (kind = 'fixed' and value between 1 and 1000000)            -- UAH
  ),
  max_uses integer check (max_uses is null or max_uses > 0),        -- null = unlimited
  uses integer not null default 0 check (uses >= 0),
  min_order integer check (min_order is null or min_order > 0),     -- items subtotal, UAH
  active boolean not null default true,
  note text check (char_length(note) <= 200),                       -- admin-only
  created_at timestamp with time zone not null default now()
);

-- REQUEST_OBJECT: requests for pieces that aren't in the archive. Written only
-- by the request-object edge function; the owner replies to `contact` by hand.
create table public.object_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  model text not null check (char_length(model) between 2 and 200),
  size text check (char_length(size) <= 20),
  budget integer check (budget is null or budget between 0 and 10000000), -- UAH
  contact text not null check (char_length(contact) between 3 and 100),
  notes text check (char_length(notes) <= 1000),
  source_product_id uuid references public.products (id) on delete set null,
  status text not null default 'new' check (status in ('new', 'searching', 'found', 'closed')),
  admin_note text check (char_length(admin_note) <= 1000),
  image_paths text[] not null default '{}' check (cardinality(image_paths) <= 3), -- request-images bucket
  updated_at timestamp with time zone not null default now()
);
create index object_requests_created_idx on public.object_requests (created_at desc);

-- Telegram chats waiting for a drop (NOTIFY_ME in the bot).
create table public.drop_subscriptions (
  product_id uuid not null references public.products (id) on delete cascade,
  chat_id bigint not null,
  created_at timestamp with time zone not null default now(),
  notified_at timestamp with time zone,
  constraint drop_subscriptions_pkey primary key (product_id, chat_id)
);
create index drop_subscriptions_pending_idx on public.drop_subscriptions (product_id) where notified_at is null;

create table public.orders (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  order_number text not null,          -- MTL-XXXXXX
  total_price bigint not null,         -- UAH, items + delivery, computed server-side
  status public.order_status default 'waiting_for_payment'::public.order_status not null,
  customer_name text not null,
  contact text not null,
  shipping_zone text not null,         -- 'Ukraine' | 'International'
  items jsonb not null,                -- [{product_id, name, selectedSize, price, cart_quantity}]
  current_status_index integer default 0 not null,
  is_international boolean default false not null,  -- set by trigger from shipping_zone
  tracking_number text,                -- Nova Poshta TTN
  city text,
  np_branch text,
  delivery_cost integer default 0 not null,
  customer_email text,
  country text,                        -- International orders only
  city_ref text,                       -- Nova Poshta CityRef (Ukraine)
  warehouse_ref text,                  -- Nova Poshta WarehouseRef (Ukraine)
  recipient_phone text,                -- 380XXXXXXXXX, for the waybill
  np_document_ref text,                -- NP InternetDocument Ref of the created TTN
  customer_chat_id bigint,             -- Telegram chat subscribed to status updates (bot)
  notified_state text,                 -- last "<status>|<ttn>" the bot sent to that chat
  customer_widget_message_id bigint,   -- Telegram live tracker widget message in that chat
  promo_code text,                     -- code used (promo_codes.code at the time), or null
  discount integer default 0 not null, -- UAH taken off the items; total_price is net
  constraint orders_pkey primary key (id),
  constraint orders_discount_check check (discount >= 0),
  constraint orders_order_number_key unique (order_number)
);

create table public.reviews (
  id uuid default gen_random_uuid() not null,
  product_id uuid,
  order_id uuid not null,
  author_name text not null,
  rating smallint not null,
  size_purchased text,
  body text,
  image_urls text[] default '{}'::text[],
  created_at timestamp with time zone default now() not null,
  constraint reviews_pkey primary key (id),
  constraint reviews_order_id_fkey foreign key (order_id) references public.orders(id) on delete cascade,
  constraint reviews_product_id_fkey foreign key (product_id) references public.products(id) on delete cascade,
  constraint reviews_product_id_order_id_key unique (product_id, order_id),
  constraint reviews_rating_check check (((rating >= 1) and (rating <= 5))),
  constraint reviews_body_length check (body is null or char_length(body) <= 1000),
  constraint reviews_author_length check (author_name is null or char_length(author_name) <= 100),
  constraint reviews_images_max check (cardinality(image_urls) <= 3)
);

-- MAKE_OFFER: customer offers. Written by the offer / respond-offer edge
-- functions and accept_offer() / decline_offer() / expire_offers() / create_order().
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  product_id uuid not null references public.products (id) on delete cascade,
  size text check (char_length(size) <= 20),             -- null for one-size items
  amount integer not null check (amount > 0 and amount <= 10000000),   -- UAH
  list_price integer not null,                           -- item price when offered
  customer_name text not null check (char_length(customer_name) between 1 and 100),
  email text not null check (char_length(email) between 5 and 200),
  contact text check (char_length(contact) <= 100),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'auto_declined', 'expired', 'ordered')),
  -- t.me/<bot>?start=offer_<link_code> links a Telegram chat for the answer.
  link_code text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  customer_chat_id bigint,
  notified_status text,                                  -- last status the bot sent
  token text unique,                                     -- checkout link, set on accept
  expires_at timestamp with time zone,                   -- end of the hold
  responded_at timestamp with time zone,
  order_id uuid references public.orders (id) on delete set null,
  admin_note text check (char_length(admin_note) <= 500)
);
create index offers_created_idx on public.offers (created_at desc);
create index offers_pending_idx on public.offers (product_id, email) where status = 'pending';
create index offers_accepted_idx on public.offers (expires_at) where status = 'accepted';


-- ─── Indexes ─────────────────────────────────────────────────────────────────
create index idx_lookup_attempts_identifier_time on public.lookup_attempts using btree (identifier, created_at);
create index idx_orders_order_number on public.orders using btree (order_number);
create index idx_orders_customer_chat on public.orders using btree (customer_chat_id) where (customer_chat_id is not null);
create index idx_reviews_product on public.reviews using btree (product_id);
create unique index reviews_order_id_key on public.reviews using btree (order_id); -- one report per order


-- ─── Functions ───────────────────────────────────────────────────────────────

-- RLS helper: is the signed-in user an admin?
create or replace function public.is_admin()
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (select 1 from public.admins where user_id = auth.uid());
$function$;

-- RLS helper for reviews: only completed orders can be reviewed. Executable by
-- anon on purpose (the reviews INSERT policy runs as anon).
create or replace function public.is_order_completed(p_order_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1 from public.orders
    where id = p_order_id and status = 'completed'::order_status
  );
$function$;

-- Same rule as src/utils/promo.ts computeDiscount (keep in sync).
create or replace function public.promo_discount(p_kind text, p_value integer, p_subtotal bigint)
returns integer
language sql
immutable
set search_path to 'public'
as $$
  select case
    when p_subtotal <= 0 then 0
    when p_kind = 'percent' then floor(p_subtotal * p_value / 100.0)::integer
    else least(p_value, p_subtotal)::integer
  end;
$$;

-- Called only by the create-order edge function: decrements stock atomically
-- (per size when size_stock is set), applies and counts a promo code, and
-- inserts the order — all in one transaction.
create or replace function public.create_order(
  p_order_number text, p_customer_name text, p_contact text, p_shipping_zone text,
  p_city text, p_np_branch text, p_items jsonb, p_total_price bigint,
  p_delivery_cost integer default 0, p_customer_email text default null,
  p_country text default null, p_city_ref text default null,
  p_warehouse_ref text default null, p_recipient_phone text default null,
  p_promo_code text default null, p_offer_token text default null
)
returns orders
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_item jsonb; v_product_id uuid; v_size text; v_qty integer;
  v_has_size boolean; v_rows integer; v_order public.orders;
  v_promo public.promo_codes; v_subtotal bigint; v_discount integer := 0; v_code text;
  v_offer public.offers;
begin
  if jsonb_array_length(p_items) = 0 then raise exception 'EMPTY_ORDER'; end if;
  v_code := nullif(upper(btrim(p_promo_code)), '');

  -- Accepted offer: one item, the offered size, quantity 1, the offered price.
  -- Its unit was taken out of stock when the offer was accepted.
  if nullif(btrim(p_offer_token), '') is not null then
    select * into v_offer from public.offers where token = btrim(p_offer_token) for update;
    if not found then raise exception 'OFFER_NOT_FOUND'; end if;
    if v_offer.status <> 'accepted' then raise exception 'OFFER_NOT_ACTIVE'; end if;
    if v_offer.expires_at <= now() then raise exception 'OFFER_EXPIRED'; end if;
    if v_code is not null then raise exception 'OFFER_NO_PROMO'; end if;
    v_item := p_items->0;
    if jsonb_array_length(p_items) <> 1
       or nullif(v_item->>'product_id', '')::uuid is distinct from v_offer.product_id
       or (v_offer.size is not null and v_item->>'selectedSize' is distinct from v_offer.size)
       or (v_item->>'cart_quantity')::integer is distinct from 1
       or (v_item->>'price')::bigint is distinct from v_offer.amount::bigint then
      raise exception 'OFFER_MISMATCH';
    end if;
  end if;

  if v_offer.id is null then
    for v_item in select value from jsonb_array_elements(p_items) order by (value->>'product_id') loop
      v_product_id := nullif(v_item->>'product_id', '')::uuid;
      v_size       := nullif(v_item->>'selectedSize', '');
      v_qty        := (v_item->>'cart_quantity')::integer;

      if v_product_id is null then raise exception 'MISSING_PRODUCT_ID'; end if;
      if v_qty is null or v_qty <= 0 then raise exception 'INVALID_QUANTITY:%', v_product_id; end if;

      select (size_stock is not null and size_stock <> '{}'::jsonb) into v_has_size
      from public.products where id = v_product_id for update;

      if not found then raise exception 'PRODUCT_NOT_FOUND:%', v_product_id; end if;

      if v_has_size then
        if v_size is null then raise exception 'MISSING_SIZE:%', v_product_id; end if;
        update public.products
        set size_stock = jsonb_set(size_stock, array[v_size], to_jsonb(((size_stock->>v_size)::int - v_qty)))
        where id = v_product_id and (size_stock->>v_size)::int >= v_qty;
      else
        update public.products set quantity = quantity - v_qty
        where id = v_product_id and quantity >= v_qty;
      end if;

      get diagnostics v_rows = row_count;
      if v_rows = 0 then raise exception 'INSUFFICIENT_STOCK:%:%', v_product_id, coalesce(v_size, ''); end if;
    end loop;
  end if;

  -- Promo: locked row, checked and counted inside this transaction.
  if v_code is not null then
    select * into v_promo from public.promo_codes where code = v_code for update;
    if not found or not v_promo.active then raise exception 'PROMO_NOT_FOUND'; end if;
    if v_promo.max_uses is not null and v_promo.uses >= v_promo.max_uses then
      raise exception 'PROMO_USED_UP';
    end if;
    -- Items subtotal from the server-priced items create-order passes in.
    select coalesce(sum((value->>'price')::bigint * (value->>'cart_quantity')::integer), 0)
      into v_subtotal from jsonb_array_elements(p_items);
    if v_promo.min_order is not null and v_subtotal < v_promo.min_order then
      raise exception 'PROMO_MIN_ORDER:%', v_promo.min_order;
    end if;
    v_discount := public.promo_discount(v_promo.kind, v_promo.value, v_subtotal);
    update public.promo_codes set uses = uses + 1 where code = v_code;
  end if;

  insert into public.orders (order_number, customer_name, contact, shipping_zone, city, np_branch, country,
                             city_ref, warehouse_ref, recipient_phone,
                             items, total_price, delivery_cost, customer_email, status,
                             promo_code, discount)
  values (p_order_number, p_customer_name, p_contact, p_shipping_zone, p_city, p_np_branch,
          case when p_shipping_zone = 'Ukraine' then null else nullif(btrim(p_country), '') end,
          case when p_shipping_zone = 'Ukraine' then p_city_ref end,
          case when p_shipping_zone = 'Ukraine' then p_warehouse_ref end,
          nullif(btrim(p_recipient_phone), ''),
          p_items, greatest(p_total_price - v_discount, 0), p_delivery_cost, p_customer_email,
          'waiting_for_payment', v_code, v_discount)
  returning * into v_order;

  if v_offer.id is not null then
    update public.offers set status = 'ordered', order_id = v_order.id where id = v_offer.id;
  end if;

  return v_order;
end;
$function$;


-- Puts an order's items back into stock (used when an order is cancelled).
create or replace function public.restock_order_items(p_items jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_item jsonb; v_product_id uuid; v_size text; v_qty integer; v_has_size boolean;
begin
  for v_item in select value from jsonb_array_elements(p_items) order by (value->>'product_id') loop
    v_product_id := nullif(v_item->>'product_id', '')::uuid;
    v_size := nullif(v_item->>'selectedSize', '');
    v_qty := (v_item->>'cart_quantity')::integer;
    if v_product_id is null or v_qty is null or v_qty <= 0 then continue; end if;

    select (size_stock is not null and size_stock <> '{}'::jsonb) into v_has_size
    from public.products where id = v_product_id for update;
    if not found then continue; end if;

    if v_has_size and v_size is not null then
      update public.products set size_stock = jsonb_set(size_stock, array[v_size], to_jsonb(coalesce((size_stock->>v_size)::int, 0) + v_qty))
      where id = v_product_id;
    else
      update public.products set quantity = quantity + v_qty where id = v_product_id;
    end if;
  end loop;
end;
$function$;

-- Trigger: restock when an order changes to 'cancelled'.
create or replace function public.handle_order_cancelled()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform public.restock_order_items(new.items);
  end if;
  return new;
end;
$function$;

-- Trigger: is_international follows shipping_zone.
create or replace function public.set_is_international()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  new.is_international := (new.shipping_zone is distinct from 'Ukraine');
  return new;
end;
$function$;

-- Trigger: for products with size_stock, quantity = sum of the sizes; keeps
-- stock_status in step: in_stock at 0 units → out_of_stock (archived);
-- out_of_stock going from 0 to >0 units → in_stock. pre_order untouched.
create or replace function public.sync_products_quantity()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if new.size_stock is not null and new.size_stock <> '{}'::jsonb then
    new.quantity := (
      select coalesce(sum(greatest(coalesce((v)::int, 0), 0)), 0)
      from jsonb_each_text(new.size_stock) as e(k, v)
    );
  end if;

  if new.stock_status = 'in_stock' and coalesce(new.quantity, 0) <= 0 then
    new.stock_status := 'out_of_stock';
  elsif tg_op = 'UPDATE'
    and new.stock_status = 'out_of_stock'
    and old.stock_status = 'out_of_stock'
    and coalesce(old.quantity, 0) <= 0
    and coalesce(new.quantity, 0) > 0 then
    new.stock_status := 'in_stock';
  end if;

  return new;
end;
$function$;


-- MAKE_OFFER: hold a unit + checkout token / decline / end expired holds.
create or replace function public.accept_offer(p_offer_id uuid, p_hours integer default 48)
returns public.offers
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_offer public.offers; v_has_size boolean; v_rows integer;
begin
  select * into v_offer from public.offers where id = p_offer_id for update;
  if not found then raise exception 'OFFER_NOT_FOUND'; end if;
  if v_offer.status <> 'pending' then raise exception 'OFFER_NOT_PENDING'; end if;

  select (size_stock is not null and size_stock <> '{}'::jsonb) into v_has_size
    from public.products where id = v_offer.product_id for update;
  if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;

  -- Hold one unit: same decrement as create_order().
  if v_has_size then
    if v_offer.size is null then raise exception 'OFFER_NO_STOCK'; end if;
    update public.products
       set size_stock = jsonb_set(size_stock, array[v_offer.size],
                                  to_jsonb((size_stock->>v_offer.size)::int - 1))
     where id = v_offer.product_id and (size_stock->>v_offer.size)::int >= 1;
  else
    update public.products set quantity = quantity - 1
     where id = v_offer.product_id and quantity >= 1;
  end if;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then raise exception 'OFFER_NO_STOCK'; end if;

  update public.offers
     set status = 'accepted',
         token = encode(extensions.gen_random_bytes(24), 'hex'),
         expires_at = now() + make_interval(hours => greatest(1, least(p_hours, 168))),
         responded_at = now()
   where id = p_offer_id
  returning * into v_offer;
  return v_offer;
end;
$function$;

create or replace function public.decline_offer(p_offer_id uuid)
returns public.offers
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_offer public.offers;
begin
  update public.offers set status = 'declined', responded_at = now()
   where id = p_offer_id and status = 'pending'
  returning * into v_offer;
  if not found then raise exception 'OFFER_NOT_PENDING'; end if;
  return v_offer;
end;
$function$;

-- Accepted offers past their expiry: unit back to stock (the auto-archive
-- trigger puts the item back in stock if that was its last unit).
create or replace function public.expire_offers()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_offer public.offers; v_n integer := 0;
begin
  for v_offer in
    select * from public.offers
     where status = 'accepted' and expires_at <= now()
     order by product_id
     for update skip locked
  loop
    update public.offers set status = 'expired' where id = v_offer.id;
    perform public.restock_order_items(jsonb_build_array(jsonb_build_object(
      'product_id', v_offer.product_id,
      'selectedSize', coalesce(v_offer.size, ''),
      'cart_quantity', 1)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;



-- ─── Function grants ─────────────────────────────────────────────────────────
revoke execute on function public.create_order(text, text, text, text, text, text, jsonb, bigint, integer, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.promo_discount(text, integer, bigint) from public, anon, authenticated;
revoke execute on function public.restock_order_items(jsonb) from public, anon, authenticated;
revoke execute on function public.handle_order_cancelled() from public, anon, authenticated;
revoke execute on function public.sync_products_quantity() from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.create_order(text, text, text, text, text, text, jsonb, bigint, integer, text, text, text, text, text, text, text) to service_role;
grant execute on function public.promo_discount(text, integer, bigint) to service_role;
grant execute on function public.restock_order_items(jsonb) to service_role;
revoke execute on function public.accept_offer(uuid, integer) from public, anon, authenticated;
revoke execute on function public.decline_offer(uuid) from public, anon, authenticated;
revoke execute on function public.expire_offers() from public, anon, authenticated;
grant execute on function public.accept_offer(uuid, integer) to service_role;
grant execute on function public.decline_offer(uuid) to service_role;
grant execute on function public.expire_offers() to service_role;
grant execute on function public.handle_order_cancelled() to service_role;
grant execute on function public.sync_products_quantity() to service_role;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.is_order_completed(uuid) to service_role; -- unused since reviews go through submit-review


-- ─── Triggers ────────────────────────────────────────────────────────────────
create trigger trg_set_is_international
  before insert or update of shipping_zone on public.orders
  for each row execute function public.set_is_international();

create trigger trg_restock_on_cancel
  after update on public.orders
  for each row execute function public.handle_order_cancelled();

create trigger trg_sync_products_quantity
  before insert or update of size_stock, quantity on public.products
  for each row execute function public.sync_products_quantity();


-- ─── Views ───────────────────────────────────────────────────────────────────
-- Both run with the owner's rights on purpose (the tables aren't readable by
-- anon) and expose only safe columns. Read-only for anon/authenticated:
-- Supabase grants every privilege on new objects, and an updatable SECURITY
-- DEFINER view would let writes past RLS (see 20261208150000).
create view public.classified_drops with (security_invoker = false) as
  select p.id, p.category, p.stock_status, p.drop_at, p.created_at
    from public.products p
   where p.drop_at > now();
grant select on public.classified_drops to anon, authenticated;

-- Public reviews feed with the items of the reviewed order; no order ids,
-- names/contacts/addresses.
create view public.reviews_with_order_items with (security_invoker = false) as
  select r.id, r.product_id, r.author_name, r.rating, r.size_purchased, r.body,
         r.image_urls, r.created_at, o.items as order_items
    from public.reviews r
    join public.orders o on o.id = r.order_id;
grant select on public.reviews_with_order_items to anon, authenticated;


-- ─── Telegram bot role ───────────────────────────────────────────────────────
-- Created without a password; set it in the SQL editor, never in the repo.
create role metallurg_bot login noinherit;
grant usage on schema public to metallurg_bot;
grant select on public.products to metallurg_bot;
grant select on public.orders to metallurg_bot;
grant update (customer_chat_id, notified_state, customer_widget_message_id) on public.orders to metallurg_bot;
grant select, insert, update on public.bot_users to metallurg_bot;
grant select, insert, update on public.bot_state to metallurg_bot;
grant select, insert, update on public.drop_subscriptions to metallurg_bot;
grant select on public.offers to metallurg_bot;
grant update (customer_chat_id, notified_status) on public.offers to metallurg_bot;


-- ─── Row Level Security ──────────────────────────────────────────────────────
-- admins and lookup_attempts have RLS on and no policies: only service_role
-- (edge functions) and SECURITY DEFINER functions can touch them.
alter table public.admins enable row level security;
alter table public.bot_users enable row level security;
alter table public.bot_state enable row level security;
alter table public.drop_subscriptions enable row level security;
alter table public.lookup_attempts enable row level security;
alter table public.object_requests enable row level security;
alter table public.offers enable row level security;
alter table public.promo_codes enable row level security;
alter table public.orders enable row level security;
alter table public.products enable row level security;
alter table public.reviews enable row level security;

create policy "Admins can select bot_users" on public.bot_users for select to authenticated using (is_admin());

-- Telegram bot role (metallurg_bot, see migration 20261125120100_bot_db_role).
create policy "Bot manages bot_users" on public.bot_users for all to metallurg_bot using (true) with check (true);
create policy "Bot manages bot_state" on public.bot_state for all to metallurg_bot using (true) with check (true);
create policy "Bot manages drop_subscriptions" on public.drop_subscriptions for all to metallurg_bot using (true) with check (true);
create policy "Admins can select drop_subscriptions" on public.drop_subscriptions for select to authenticated using (is_admin());
create policy "Bot can select orders" on public.orders for select to metallurg_bot using (true);
create policy "Bot can link chats to orders" on public.orders for update to metallurg_bot using (true) with check (true);

-- Customers never read orders directly: tracking goes through the
-- track-order edge function, checkout through create-order.
create policy "Admins can select orders" on public.orders for select to authenticated using (is_admin());
create policy "Admins can update orders" on public.orders for update to authenticated using (is_admin()) with check (is_admin());
create policy "Admins can delete orders" on public.orders for delete to authenticated using (is_admin());
create policy "Admins can select object_requests" on public.object_requests for select to authenticated using (is_admin());
create policy "Admins can update object_requests" on public.object_requests for update to authenticated using (is_admin()) with check (is_admin());
create policy "Admins can delete object_requests" on public.object_requests for delete to authenticated using (is_admin());
create policy "Admins manage promo_codes" on public.promo_codes for all to authenticated using (is_admin()) with check (is_admin());

-- Classified products (DECLASSIFIED drop before T-0) stay hidden from the public;
-- the site reads their teaser columns from the classified_drops view.
create policy "Anon can view released products" on public.products for select to anon using (drop_at is null or drop_at <= now());
create policy "Users can view released products" on public.products for select to authenticated using (drop_at is null or drop_at <= now() or is_admin());
create policy "Bot can select products" on public.products for select to metallurg_bot using (true);
create policy "Admins can select offers" on public.offers for select to authenticated using (is_admin());
create policy "Admins can update offers" on public.offers for update to authenticated using (is_admin()) with check (is_admin());
create policy "Bot can select offers" on public.offers for select to metallurg_bot using (true);
create policy "Bot can link offers" on public.offers for update to metallurg_bot using (true) with check (true);
-- offers: no anon access; authenticated may only read and edit admin_note
-- (status changes go through the functions):
revoke all on public.offers from anon, authenticated;
grant select on public.offers to authenticated;
grant update (admin_note) on public.offers to authenticated;
create policy "Admins can insert products" on public.products for insert to authenticated with check (is_admin());
create policy "Admins can update products" on public.products for update to authenticated using (is_admin()) with check (is_admin());
create policy "Admins can delete products" on public.products for delete to authenticated using (is_admin());

-- reviews: no browser policies; written by submit-review, read via the view.


-- ─── Storage ─────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('products',      'products',      true, 52428800, array['image/jpeg', 'image/png', 'image/webp']),
  ('product-image', 'product-image', true, null,     null),
  ('review-images', 'review-images', true, 5242880,  array['image/jpeg', 'image/png', 'image/webp']),
  ('request-images', 'request-images', false, 4194304, array['image/jpeg', 'image/png', 'image/webp'])  -- private
on conflict (id) do nothing;

create policy "Public read products bucket" on storage.objects for select to public using ((bucket_id = 'products'::text));
create policy "public read product-image" on storage.objects for select to public using ((bucket_id = 'product-image'::text));
create policy "Public read review images" on storage.objects for select to public using ((bucket_id = 'review-images'::text));
create policy "Admins read request images" on storage.objects for select to authenticated using (bucket_id = 'request-images' and is_admin());
create policy "Admins delete request images" on storage.objects for delete to authenticated using (bucket_id = 'request-images' and is_admin());


-- ─── Scheduled jobs (pg_cron) ────────────────────────────────────────────────
select cron.schedule(
  'cleanup-lookup-attempts',
  '17 3 * * *',
  $$delete from public.lookup_attempts where created_at < now() - interval '1 day'$$
);

select cron.schedule('expire-offers', '*/5 * * * *', $$select public.expire_offers()$$);
