import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

// DECLASSIFIED drops: the product is shown as an encrypted file — a field of
// 0/1 with stray letters that slowly flicker. At T-0 it decrypts: the symbols
// scramble fast while the real product is fetched, then a sweep clears them
// cell by cell and the photo underneath appears.
//
//   phase "locked"     slow flicker (before T-0)
//   phase "decrypting" fast scramble (T-0, real data not loaded yet)
//   phase "open"       sweep to the photo in `src`, then onDone()
//
// One <canvas> per field; paused off-screen and static with reduced motion.

export type CipherPhase = "locked" | "decrypting" | "open";

const LETTERS = "AEFJKLPUY?!";
const SWEEP_MS = 1300;

function glyph(): string {
  const r = Math.random();
  if (r < 0.06) return LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return r < 0.53 ? "0" : "1";
}

export default function CipherField({
  phase = "locked",
  src,
  alt = "",
  label = "[ CLASSIFIED ]",
  cell = 14,
  className,
  onDone,
}: {
  phase?: CipherPhase;
  src?: string;
  alt?: string;
  label?: string;
  /** Cell size in CSS px. */
  cell?: number;
  className?: string;
  onDone?: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase);
  const doneRef = useRef(onDone);
  const imageReady = useRef(false);
  const sweepStart = useRef<number | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
    doneRef.current = onDone;
  }, [phase, onDone]);

  // Preload the photo; the sweep starts only once it can be shown.
  useEffect(() => {
    imageReady.current = false;
    sweepStart.current = null;
    if (!src) return;
    const img = new Image();
    img.onload = () => (imageReady.current = true);
    img.onerror = () => (imageReady.current = true); // don't hang on a broken photo
    img.src = src;
  }, [src]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let cols = 0;
    let rows = 0;
    let grid: string[] = [];
    let order: number[] = []; // sweep order: left to right with jitter
    let bright: Uint8Array = new Uint8Array(0);
    let raf = 0;
    let visible = true;
    let last = 0;
    let finished = false;

    const resize = () => {
      const { width, height } = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(width / cell);
      rows = Math.ceil(height / cell);
      grid = Array.from({ length: cols * rows }, glyph);
      bright = new Uint8Array(cols * rows);
      order = Array.from({ length: cols * rows }, (_, i) => i).sort(
        (a, b) => (a % cols) + Math.random() * 6 - ((b % cols) + Math.random() * 6)
      );
      draw(0, 0);
    };

    const draw = (cleared: number, scramble: number) => {
      const w = cols * cell;
      const h = rows * cell;
      ctx.clearRect(0, 0, w, h);
      const hidden = new Uint8Array(cols * rows);
      for (let k = 0; k < cleared; k++) hidden[order[k]] = 1;
      ctx.font = `600 ${Math.round(cell * 0.86)}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < grid.length; i++) {
        if (hidden[i]) continue;
        const x = (i % cols) * cell;
        const y = Math.floor(i / cols) * cell;
        ctx.fillStyle = "#000";
        ctx.fillRect(x, y, cell, cell);
        if (scramble && Math.random() < scramble) grid[i] = glyph();
        const g = grid[i];
        const letter = g !== "0" && g !== "1";
        ctx.fillStyle = bright[i] || letter ? "#FFFFFF" : "#6B7280";
        ctx.fillText(g, x + cell / 2, y + cell / 2 + 1);
      }
    };

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible) return;
      const p = phaseRef.current;
      const fps = p === "locked" ? 8 : 24;
      if (t - last < 1000 / fps) return;
      last = t;

      if (p === "open" && imageReady.current) {
        if (sweepStart.current === null) sweepStart.current = t;
        const k = Math.min(1, (t - sweepStart.current) / SWEEP_MS);
        const eased = 1 - Math.pow(1 - k, 3);
        draw(Math.floor(eased * grid.length), 0.5);
        if (k >= 1 && !finished) {
          finished = true;
          doneRef.current?.();
        }
        return;
      }
      // locked: a few cells change and light up; decrypting: everything churns.
      if (p === "locked") {
        bright.fill(0);
        for (let n = 0; n < Math.max(2, grid.length * 0.02); n++) {
          const i = Math.floor(Math.random() * grid.length);
          grid[i] = glyph();
          bright[i] = 1;
        }
        draw(0, 0);
      } else {
        bright.fill(0);
        draw(0, 0.6);
      }
    };

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(wrap);
    resize();
    if (reduced) {
      // No animation: static field; at "open" jump straight to the photo.
      const id = setInterval(() => {
        if (phaseRef.current === "open" && imageReady.current && !finished) {
          finished = true;
          draw(grid.length, 0);
          doneRef.current?.();
        }
      }, 200);
      return () => {
        clearInterval(id);
        ro.disconnect();
        io.disconnect();
      };
    }
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, [cell]);

  const showPhoto = phase === "open" && src;
  return (
    <div ref={wrapRef} className={cn("relative overflow-hidden bg-ink", className)}>
      {showPhoto && (
        <img
          src={src}
          alt={alt}
          className="absolute inset-0 h-full w-full bg-paper object-contain p-[6%]"
        />
      )}
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0" />
      {phase !== "open" && (
        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap bg-ink px-2.5 py-1.5 text-[11px] font-bold tracking-[0.15em] text-paper sm:text-[13px]">
          {phase === "decrypting" ? "[ DECRYPTING ]" : label}
        </span>
      )}
    </div>
  );
}
