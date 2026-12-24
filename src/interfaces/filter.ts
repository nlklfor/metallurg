import type { CatalogFacets } from "@/utils/filterUtils";

export interface ProductFiltersProps {
  filters: FilterOptions;
  onFilterChange: (updates: Partial<FilterOptions>) => void;
  onClearFilters: () => void;
  facets: CatalogFacets;
  /** Objects matching the current filters (live count on the sheet CTA). */
  resultCount: number;
  /** Products are still loading: show placeholders instead of empty facets. */
  isLoading?: boolean;
}

export interface FilterOptions {
  sortBy: "price-asc" | "price-desc" | "newest";
  sizes: string[];
  priceRange: [number, number];
  category: "apparel" | "footwear" | "accessories" | null;
  stockStatus: ("in_stock" | "pre_order")[];
  /** DEADSTOCK = not worn (DS or not set); PRE_OWNED = VNDS / USED. */
  condition: "ds" | "pre_owned" | null;
  /** Show sold-out (archived) objects at the end of the grid. */
  showArchived: boolean;
}
