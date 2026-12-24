import type { ProductImageSliderProps } from "@/interfaces/product";
import { useRef, useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, ChevronLeft, ChevronRight } from "lucide-react";

function Lightbox({
  images,
  productName,
  startIndex,
  onClose,
}: {
  images: string[];
  productName: string;
  startIndex: number;
  onClose: () => void;
}) {
  const [current, setCurrent] = useState(startIndex);

  const prev = () => setCurrent((i) => (i - 1 + images.length) % images.length);
  const next = () => setCurrent((i) => (i + 1) % images.length);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") setCurrent((i) => (i - 1 + images.length) % images.length);
      if (e.key === "ArrowRight") setCurrent((i) => (i + 1) % images.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, images.length]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute top-5 right-5 z-10 text-zinc-400 hover:text-white transition-colors"
        aria-label="Close"
      >
        <X size={22} />
      </button>

      <span className="absolute top-5 left-5 text-[10px] font-ibm-mono text-zinc-600 tracking-widest">
        {String(current + 1).padStart(2, "0")} / {String(images.length).padStart(2, "0")}
      </span>

      <motion.div
        key={current}
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.2 }}
        className="w-full h-full flex items-center justify-center px-16"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={images[current]}
          alt={`${productName} — view ${current + 1}`}
          className="max-w-full max-h-full object-contain select-none"
          draggable={false}
        />
      </motion.div>

      {images.length > 1 && (
        <>
          <button
            onClick={(e) => {
              e.stopPropagation();
              prev();
            }}
            className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center border border-zinc-800 text-zinc-400 hover:border-white hover:text-white transition-all"
            aria-label="Previous"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              next();
            }}
            className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center border border-zinc-800 text-zinc-400 hover:border-white hover:text-white transition-all"
            aria-label="Next"
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}

      {images.length > 1 && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex gap-2">
          {images.map((_, i) => (
            <button
              key={i}
              onClick={(e) => {
                e.stopPropagation();
                setCurrent(i);
              }}
              className="transition-all duration-300 rounded-full"
              style={{
                width: i === current ? "20px" : "6px",
                height: "2px",
                backgroundColor: i === current ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.2)",
              }}
              aria-label={`Go to image ${i + 1}`}
            />
          ))}
        </div>
      )}
    </motion.div>
  );
}

export default function ProductImageSlider({
  images,
  productName,
  isOutOfStock = false,
  focus,
}: ProductImageSliderProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Phones swipe sideways (a vertical strip inside the page would trap the
  // scroll); desktop keeps the vertical strip with the indicator column.
  const isHorizontal = (el: HTMLDivElement) => el.scrollWidth > el.clientWidth + 1;

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const index = isHorizontal(el)
      ? Math.round(el.scrollLeft / el.clientWidth)
      : Math.round(el.scrollTop / el.clientHeight);
    setActiveIndex(index);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleScroll);
  }, [handleScroll]);

  const goTo = useCallback((index: number) => {
    const el = scrollRef.current;
    if (!el) return;
    if (isHorizontal(el)) el.scrollTo({ left: index * el.clientWidth, behavior: "smooth" });
    else el.scrollTo({ top: index * el.clientHeight, behavior: "smooth" });
  }, []);

  // Another photo set (STUDIO ↔ REAL_PHOTOS): start from its first photo.
  // The scroll listener then sets activeIndex back to 0.
  const setKey = images.join("|");
  useEffect(() => {
    scrollRef.current?.scrollTo({ left: 0, top: 0 });
  }, [setKey]);

  // A wear note asked for one photo: scroll there once the set is in place.
  const focusKey = focus?.key;
  const focusIndex = focus?.index;
  useEffect(() => {
    if (focusKey === undefined || focusIndex === undefined) return;
    const t = window.setTimeout(() => goTo(focusIndex), 80);
    return () => window.clearTimeout(t);
  }, [focusKey, focusIndex, goTo]);

  return (
    <>
      <div className="relative flex h-[340px] gap-3 sm:h-[420px] lg:h-[600px] xl:h-[700px]">
        <div className="z-10 hidden flex-col justify-center gap-2 py-2 lg:flex">
          {images.map((_, i) => (
            <button
              key={i}
              onClick={() => goTo(i)}
              className="group flex items-center"
              aria-label={`Go to image ${i + 1}`}
            >
              <span
                className="block transition-all duration-300 rounded-full"
                style={{
                  width: "2px",
                  height: i === activeIndex ? "32px" : "12px",
                  backgroundColor:
                    i === activeIndex ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.2)",
                  transitionProperty: "height, background-color",
                }}
              />
            </button>
          ))}
        </div>

        <div
          ref={scrollRef}
          className="scrollbar-none flex flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden lg:block lg:snap-y lg:overflow-x-hidden lg:overflow-y-scroll"
          style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        >
          {images.map((url, idx) => (
            <div
              key={idx}
              className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-zinc-950"
            >
              <img
                src={url}
                alt={`${productName} — view ${idx + 1}`}
                onClick={() => !isOutOfStock && setLightboxOpen(true)}
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
                className={`absolute inset-0 w-full h-full object-contain transition-transform duration-700 ${
                  isOutOfStock ? "grayscale blur-[1px]" : "hover:scale-[1.03] cursor-zoom-in"
                }`}
                style={{ transitionTimingFunction: "cubic-bezier(0.25,0.1,0.25,1)" }}
                loading={idx === 0 ? "eager" : "lazy"}
              />

              <img
                src="https://ytynsqcxteyufoynvsir.supabase.co/storage/v1/object/public/product-image/mtl-logo-transparent.png"
                alt=""
                aria-hidden="true"
                className="absolute bottom-10 right-3 z-10 w-10 h-10 opacity-20 pointer-events-none select-none object-contain"
              />

              <div
                className="absolute bottom-4 right-4 text-[10px] tracking-widest tabular-nums"
                style={{ color: "rgba(255,255,255,0.25)" }}
              >
                {String(idx + 1).padStart(2, "0")} / {String(images.length).padStart(2, "0")}
              </div>

              {isOutOfStock && idx === 0 && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <p className="text-white font-black text-2xl md:text-3xl uppercase tracking-[0.15em] opacity-60">
                    OUT_OF_STOCK
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>

        {images.length > 1 && (
          <div className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 lg:hidden">
            {images.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Go to image ${i + 1}`}
                aria-current={i === activeIndex}
                className="flex h-8 items-center px-1.5"
              >
                <span
                  className={`block h-[2px] transition-all duration-300 ${
                    i === activeIndex ? "w-6 bg-white/90" : "w-3 bg-white/30"
                  }`}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      <AnimatePresence>
        {lightboxOpen && (
          <Lightbox
            images={images}
            productName={productName}
            startIndex={activeIndex}
            onClose={() => setLightboxOpen(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
