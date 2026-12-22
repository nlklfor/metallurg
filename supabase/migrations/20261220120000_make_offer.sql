-- MAKE_OFFER: a customer offers a price on an item; the owner accepts or
-- declines in admin. Accepting holds one unit (taken out of stock) and gives
-- the customer a 48 h checkout link at the offered price. An unused hold goes
-- back to stock when it expires (pg_cron, every 5 min).
--
--  products.offers_open   per-item switch (public: the site shows MAKE_OFFER)
--  offer_floors           hidden minimum per item (admin only; offers below
--                         it are auto-declined by the offer edge function)
--  offers                 written only by edge functions / these functions
--  accept_offer()         hold one unit + token + expiry   (respond-offer)
--  decline_offer()        pending → declined               (respond-offer)
--  expire_offers()        accepted + past expiry → expired, unit restocked
--  create_order(…, p_offer_token)  checkout at the offer price; skips the
--                         stock decrement (unit already held); no promo codes

alter table public.products add column offers_open boolean not null default false;

create table public.offer_floors (
  product_id uuid primary key references public.products (id) on delete cascade,
  min_price integer not null check (min_price > 0 and min_price <= 10000000), -- UAH
  updated_at timestamp with time zone not null default now()
);
alter table public.offer_floors enable row level security;
create policy "Admins manage offer_floors" on public.offer_floors
  for all to authenticated using (is_admin()) with check (is_admin());
revoke all on public.offer_floors from anon;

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

alter table public.offers enable row level security;
create policy "Admins can select offers" on public.offers
  for select to authenticated using (is_admin());
create policy "Admins can update offers" on public.offers
  for update to authenticated using (is_admin()) with check (is_admin());
-- Status changes go through the functions below; admins only edit the note.
revoke all on public.offers from anon, authenticated;
grant select on public.offers to authenticated;
grant update (admin_note) on public.offers to authenticated;

-- Telegram bot: links a chat and sends the answer.
grant select on public.offers to metallurg_bot;
grant update (customer_chat_id, notified_status) on public.offers to metallurg_bot;
create policy "Bot can select offers" on public.offers for select to metallurg_bot using (true);
create policy "Bot can link offers" on public.offers for update to metallurg_bot using (true) with check (true);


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


-- create_order: same as 20261213180000 plus p_offer_token.
drop function public.create_order(text, text, text, text, text, text, jsonb, bigint, integer, text, text, text, text, text, text);

create function public.create_order(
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

revoke execute on function public.create_order(text, text, text, text, text, text, jsonb, bigint, integer, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_order(text, text, text, text, text, text, jsonb, bigint, integer, text, text, text, text, text, text, text) to service_role;
revoke execute on function public.accept_offer(uuid, integer) from public, anon, authenticated;
revoke execute on function public.decline_offer(uuid) from public, anon, authenticated;
revoke execute on function public.expire_offers() from public, anon, authenticated;
grant execute on function public.accept_offer(uuid, integer) to service_role;
grant execute on function public.decline_offer(uuid) to service_role;
grant execute on function public.expire_offers() to service_role;

select cron.schedule('expire-offers', '*/5 * * * *', $$select public.expire_offers()$$);
