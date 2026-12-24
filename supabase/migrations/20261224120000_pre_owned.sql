-- PRE_OWNED: real photos + wear notes for VNDS / USED objects.
--
-- real_images: the seller's as-is photos (no background removal), shown in the
--   object gallery behind the REAL_PHOTOS switch. image_url stays the studio
--   set (cover, cards).
-- wear_notes:  honest condition lines, e.g. [{"text":"Light creasing / toe box",
--   "photo":"https://…/real/….webp"}]. photo is optional and, when set, is one
--   of real_images: clicking the note jumps the gallery to that photo.

alter table public.products
  add column if not exists real_images text[] not null default '{}',
  add column if not exists wear_notes jsonb not null default '[]'::jsonb;

alter table public.products
  drop constraint if exists products_wear_notes_array,
  add constraint products_wear_notes_array check (jsonb_typeof(wear_notes) = 'array');
