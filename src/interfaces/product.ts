export interface ProductType {
  /** Legacy camelCase field; rows from Supabase carry `created_at`. */
  createdAt?: string;
  created_at?: string;
  id: string;
  name: string;
  description?: string;
  price: number;
  sizes: number[] | string[];
  stock_status: "in_stock" | "out_of_stock" | "pre_order";
  is_new: boolean;
  slug: string;
  quantity: number;
  size_stock?: Record<string, number>;
  image_url: string[];
  materials?: string;
  weight?: number;
  /** DS | VNDS | USED (utils/condition.ts). */
  condition?: string | null;
  /** 1–10, for VNDS / USED. */
  condition_grade?: number | null;
  /** PRE_OWNED: the seller's as-is photos, behind the REAL_PHOTOS switch. */
  real_images?: string[] | null;
  /** PRE_OWNED: [{text, photo?}] condition lines (utils/condition.ts parseWearNotes). */
  wear_notes?: unknown;
  box?: string;
  sku?: string;
  category?: "apparel" | "footwear" | "accessories" | null;
  /** DECLASSIFIED drop: until this time the object is classified (utils/drop.ts). */
  drop_at?: string | null;
  /** MAKE_OFFER switched on for this item (admin). */
  offers_open?: boolean;
  /** MAKE_OFFER range: offers from price − this to price − 50 (UAH, step 50). */
  offer_max_discount?: number;
}

export interface ProductImageSliderProps {
  images: string[];
  productName: string;
  isOutOfStock?: boolean;
  /** Jump to this photo; bump `key` to jump again (WEAR_NOTES → REAL_PHOTOS). */
  focus?: { index: number; key: number };
}
