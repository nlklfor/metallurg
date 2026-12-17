-- Sold out → archived, restocked → back in stock, automatically.
--
-- The site treats stock_status = 'out_of_stock' as ARCHIVED, but nothing set
-- it when the last unit sold: create_order() took stock to 0 and the product
-- stayed 'in_stock' with every size crossed out. The existing trigger that
-- keeps quantity = sum(size_stock) now also keeps the status in step:
--   in_stock and 0 units                      → out_of_stock
--   out_of_stock, stock goes from 0 to above 0 → in_stock
--     (an order cancelled and restocked, or stock added in admin)
-- pre_order is never touched (it sells at 0 stock). An item archived by hand
-- while it still had stock stays archived. The trigger only fires when
-- size_stock or quantity is written, so changing just the status in admin
-- is left alone.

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

-- Products already sold out but still marked in stock.
update public.products
   set stock_status = 'out_of_stock'
 where stock_status = 'in_stock' and coalesce(quantity, 0) <= 0;
