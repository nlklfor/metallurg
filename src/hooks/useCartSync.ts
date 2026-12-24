import { useEffect } from "react";
import supabase from "@/lib/supabase";
import { useCartStore } from "@/stores/useCartStore";
import type { ProductType } from "@/interfaces";

// Keeps the saved loadout in line with the products table (reconcileCart):
// on page load, when the tab comes back after a while, when the loadout is
// opened and after checkout reports OUT_OF_STOCK. Offline / failed lookups
// change nothing.

const MIN_GAP_MS = 60_000;
let lastRun = 0;
let running: Promise<void> | null = null;

export function syncCart(force = false): Promise<void> {
  if (running) return running;
  if (!force && Date.now() - lastRun < MIN_GAP_MS) return Promise.resolve();
  const ids = [...new Set(useCartStore.getState().items.map((i) => i.id))];
  if (ids.length === 0) return Promise.resolve();
  lastRun = Date.now();
  running = (async () => {
    try {
      const { data, error } = await supabase.from("products").select("*").in("id", ids);
      if (error || !data) return;
      useCartStore.getState().applySync(data as ProductType[], new Set(ids));
    } catch {
      // keep the loadout as it is
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Mount once (AnimatedRoutes). */
export function useCartSync() {
  useEffect(() => {
    void syncCart(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") void syncCart();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
}
