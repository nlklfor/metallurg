import { useCartStore } from "@/stores/useCartStore";

// Shown in the loadout after a sync took lines out (deleted, archived or sold
// out since they were added).
export default function RemovedNotice({ className = "" }: { className?: string }) {
  const removed = useCartStore((s) => s.removed);
  const dismiss = useCartStore((s) => s.dismissRemoved);
  if (removed.length === 0) return null;
  return (
    <div role="status" className={`flex gap-3 border border-status-error p-3 ${className}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-[11px]">
        <span className="tracking-[0.15em] text-status-error">// REMOVED_FROM_LOADOUT</span>
        {removed.map((r) => (
          <span key={`${r.id}-${r.selectedSize}`} className="truncate uppercase">
            {r.name}
            {r.selectedSize && r.selectedSize !== "ONE_SIZE" ? ` // ${r.selectedSize}` : ""}
          </span>
        ))}
        <span className="text-dim">No longer available in the archive.</span>
      </div>
      <button
        type="button"
        onClick={dismiss}
        className="h-11 flex-shrink-0 self-start px-1 text-[11px] tracking-[0.15em] hover:text-dim"
      >
        [ OK ]
      </button>
    </div>
  );
}
