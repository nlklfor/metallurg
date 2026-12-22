import type { CartState } from "@/interfaces";
import { computeTotal } from "@/utils/computeTotal";
import { getMaxQuantity } from "@/utils/stock";
import { reconcileCart } from "@/utils/cartSync";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],

      addToCart: (product, size, quantity = 1) =>
        set((state) => {
          const isItemExist = state.items.find(
            (item) => item.id === product.id && item.selectedSize === size
          );

          if (isItemExist) {
            return { items: state.items };
          }

          return {
            items: [...state.items, { ...product, selectedSize: size, cart_quantity: quantity }],
          };
        }),

      removeFromCart: (productId, size) =>
        set((state) => ({
          items: state.items.filter(
            (item) => !(item.id === productId && item.selectedSize === size)
          ),
        })),

      increaseQuantity: (productId, size) =>
        set((state) => ({
          items: state.items.map((item) => {
            if (item.id === productId && item.selectedSize === size) {
              const maxQty = getMaxQuantity(item, item.selectedSize);
              const newQty = Math.min((item.cart_quantity ?? 1) + 1, maxQty);
              return { ...item, cart_quantity: newQty };
            }
            return item;
          }),
        })),

      decreaseQuantity: (productId, size) =>
        set((state) => ({
          items: state.items.map((item) => {
            if (item.id === productId && item.selectedSize === size) {
              const minQty = 1;
              const newQty = Math.max((item.cart_quantity ?? 1) - 1, minQty);
              return { ...item, cart_quantity: newQty };
            }
            return item;
          }),
        })),

      clearCart: () => set({ items: [] }),

      removed: [],

      applySync: (fresh, checkedIds) =>
        set((state) => {
          const r = reconcileCart(state.items, fresh, Date.now(), checkedIds);
          if (!r.changed) return {};
          return {
            items: r.items,
            removed: r.removed.length ? [...state.removed, ...r.removed] : state.removed,
          };
        }),

      dismissRemoved: () => set({ removed: [] }),

      totalPrice: () => computeTotal(get().items),
    }),
    {
      name: "metallurg-cart-storage",
      // Only the lines are saved; `removed` is a one-time notice.
      partialize: (state) => ({ items: state.items }),
    }
  )
);
