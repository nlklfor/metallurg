-- MAKE_OFFER picker: the customer picks an offer from a range instead of
-- typing a price. The range is set per item: from (price - offer_max_discount)
-- up to (price - 50), in 50 UAH steps. It is shown on the site, so it replaces
-- the hidden minimum (offer_floors, which held no rows).
-- The offer edge function enforces the range and the step.

alter table public.products
  add column offer_max_discount integer not null default 500
  check (offer_max_discount between 50 and 1000000 and offer_max_discount % 50 = 0);

drop table public.offer_floors;
