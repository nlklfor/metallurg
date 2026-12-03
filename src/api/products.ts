import type { ProductType } from "@/interfaces";
import supabase from "@/lib/supabase";

// Classified products (DECLASSIFIED drops before T-0) are not readable from
// the products table by the public. The view `classified_drops` only gives
// id, category, stock status and drop time; they become placeholder products
// with the slug `drop-<id>` (name, photos, price stay on the server).

export const DROP_SLUG_PREFIX = "drop-";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ClassifiedRow {
  id: string;
  category: ProductType["category"];
  stock_status: ProductType["stock_status"];
  drop_at: string;
  created_at: string;
}

function fromClassified(row: ClassifiedRow): ProductType {
  return {
    id: row.id,
    name: "CLASSIFIED OBJECT 00",
    slug: `${DROP_SLUG_PREFIX}${row.id}`,
    price: 0,
    sizes: [],
    size_stock: {},
    quantity: 0,
    image_url: [],
    is_new: false,
    stock_status: row.stock_status,
    category: row.category,
    drop_at: row.drop_at,
    created_at: row.created_at,
  };
}

export const getProducts = async (): Promise<ProductType[]> => {
  const [products, drops] = await Promise.all([
    supabase.from("products").select("*").order("created_at", { ascending: false }),
    supabase.from("classified_drops").select("*").order("drop_at", { ascending: true }),
  ]);

  if (products.error) throw new Error(products.error.message);
  // Upcoming drops first. A failing drops query only hides the teasers.
  const classified = drops.error ? [] : (drops.data as ClassifiedRow[]).map(fromClassified);
  return [...classified, ...(products.data as ProductType[])];
};

export const getProductBySlug = async (slug: string): Promise<ProductType | null> => {
  if (slug.startsWith(DROP_SLUG_PREFIX)) {
    const id = slug.slice(DROP_SLUG_PREFIX.length);
    if (!UUID.test(id)) return null;
    const drop = await supabase.from("classified_drops").select("*").eq("id", id).maybeSingle();
    if (drop.error) throw new Error(drop.error.message);
    if (drop.data) return fromClassified(drop.data as ClassifiedRow);
    // Already declassified: the real product is readable now.
    const real = await supabase.from("products").select("*").eq("id", id).maybeSingle();
    if (real.error) throw new Error(real.error.message);
    return real.data;
  }

  // maybeSingle: an unknown slug is "not found" (null), not an error.
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data;
};
