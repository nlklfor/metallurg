-- Telegram live tracker (Bot API 10.4 widgets).
--
-- When a customer links an order to the bot, the bot sends one widget message
-- that it keeps updating in place. Its message id is stored here so later
-- status changes edit that message instead of sending a new one.

alter table public.orders
  add column if not exists customer_widget_message_id bigint;

comment on column public.orders.customer_widget_message_id is
  'Telegram message id of the live tracker widget in customer_chat_id (null = none / deleted).';

grant update (customer_widget_message_id) on public.orders to metallurg_bot;
