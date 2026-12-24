import type { RemovedLine } from "@/utils/cartSync";
import type { ProductType } from "./product";

export interface CartItem extends ProductType {
  selectedSize: number | string;
  cart_quantity: number;
  stock_status: "in_stock" | "out_of_stock" | "pre_order";
}

export interface CartState {
  items: CartItem[];
  addToCart: (product: ProductType, size: number | string, cartQuantity?: number) => void;
  removeFromCart: (productId: string, size: number | string) => void;
  clearCart: () => void;
  increaseQuantity: (productId: string, size: number | string) => void;
  decreaseQuantity: (productId: string, size: number | string) => void;
  totalPrice: () => number;
  /** Lines taken out by the last sync (not saved; shown once in the loadout). */
  removed: RemovedLine[];
  /** Bring the loadout in line with fresh product rows (see reconcileCart). */
  applySync: (fresh: ProductType[], checkedIds: ReadonlySet<string>) => void;
  dismissRemoved: () => void;
}
