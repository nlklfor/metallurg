-- Promo codes.
--
-- A code takes a percentage or a fixed amount off the ITEMS (never delivery).
-- Optional limits: total uses, minimum items subtotal. Only admins see the
-- table; the site checks a code through the check-promo edge function and
-- create-order passes it to create_order(), which counts the use and computes
-- the discount in the same transaction as the stock decrement — two buyers
-- can't both take the last use, and a failed order doesn't spend one.

create table if not exists public.promo_codes (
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

alter table public.promo_codes enable row level security;

drop policy if exists "Admins manage promo_codes" on public.promo_codes;
create policy "Admins manage promo_codes" on public.promo_codes
  for all to authenticated using (is_admin()) with check (is_admin());

-- The order remembers the code and what it took off (UAH). total_price is
-- already net of the discount.
alter table public.orders
  add column if not exists promo_code text,
  add column if not exists discount integer not null default 0 check (discount >= 0);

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

-- create_order gains p_promo_code. Old callers (no promo) keep working: the
-- new parameter has a default, so deploy order doesn't matter.
drop function if exists public.create_order(text, text, text, text, text, text, jsonb, bigint, integer, text, text, text, text, text);

create or replace function public.create_order(
  p_order_number text, p_customer_name text, p_contact text, p_shipping_zone text,
  p_city text, p_np_branch text, p_items jsonb, p_total_price bigint,
  p_delivery_cost integer default 0, p_customer_email text default null,
  p_country text default null, p_city_ref text default null,
  p_warehouse_ref text default null, p_recipient_phone text default null,
  p_promo_code text default null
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
begin
  if jsonb_array_length(p_items) = 0 then raise exception 'EMPTY_ORDER'; end if;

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

  -- Promo: locked row, checked and counted inside this transaction.
  v_code := nullif(upper(btrim(p_promo_code)), '');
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

  return v_order;
end;
$function$;

revoke all on function public.create_order(text, text, text, text, text, text, jsonb, bigint, integer, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_order(text, text, text, text, text, text, jsonb, bigint, integer, text, text, text, text, text, text) to service_role;
revoke all on function public.promo_discount(text, integer, bigint) from public, anon, authenticated;
grant execute on function public.promo_discount(text, integer, bigint) to service_role;
