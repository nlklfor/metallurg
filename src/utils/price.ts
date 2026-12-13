/** Prices are stored and charged in UAH. "4,299 UAH" in every browser. */
export function formatUAH(priceInUAH: number): string {
  return `${Math.round(priceInUAH).toLocaleString("en-US")} UAH`;
}
