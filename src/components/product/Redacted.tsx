import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { EASE_MTL } from "@/lib/motion";

// Black redaction bars over a product photo (DECLASSIFIED drops).
// `revealing` slides the bars off one by one and un-blurs the photo.

const BARS = [
  { top: "18%", left: "6%", width: "72%", height: "13%" },
  { top: "40%", left: "20%", width: "74%", height: "15%" },
  { top: "64%", left: "4%", width: "60%", height: "12%" },
];

export default function Redacted({
  src,
  alt,
  revealing = false,
  stamp = true,
  className,
  imgClassName,
}: {
  src?: string;
  alt: string;
  revealing?: boolean;
  stamp?: boolean;
  className?: string;
  imgClassName?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden", className)}>
      {src && (
        <motion.img
          src={src}
          alt={revealing ? alt : "Classified object"}
          loading="lazy"
          initial={false}
          animate={{
            filter: revealing ? "grayscale(0) blur(0px)" : "grayscale(1) blur(10px) contrast(1.2)",
          }}
          transition={{ duration: 0.9, delay: revealing ? 0.5 : 0, ease: EASE_MTL }}
          className={cn("absolute inset-0 h-full w-full object-contain p-[6%]", imgClassName)}
        />
      )}
      {BARS.map((b, i) => (
        <motion.span
          key={i}
          aria-hidden="true"
          className="absolute bg-ink"
          style={b}
          initial={false}
          animate={{ x: revealing ? (i % 2 ? "-140%" : "140%") : "0%" }}
          transition={{ duration: 0.7, delay: revealing ? i * 0.12 : 0, ease: EASE_MTL }}
        />
      ))}
      {stamp && (
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={{ opacity: revealing ? 0 : 1, scale: revealing ? 1.4 : 1 }}
          transition={{ duration: 0.4, ease: EASE_MTL }}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-[8deg] border-2 border-status-error bg-ink/80 px-2 py-1 text-[10px] font-bold tracking-[0.15em] text-[#F87171] sm:px-3.5 sm:py-1.5 sm:text-[13px]"
        >
          CLASSIFIED
        </motion.span>
      )}
    </div>
  );
}
