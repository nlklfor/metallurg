import { Link, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { Footer, Navbar } from "@/components";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import Seo from "@/components/seo/Seo";
import {
  MAX_REQUEST_PHOTOS,
  useRequestObject,
  type RequestError,
  type RequestPhoto,
} from "@/hooks/useRequestObject";
import { DURATION, EASE_MTL } from "@/lib/motion";
import { cn } from "@/lib/utils";

// REQUEST_OBJECT: ask for a piece that isn't in the archive. The owner gets a
// Telegram alert and replies to the contact by hand. Coming from a product
// page ("REQUEST_SIMILAR_OBJECT") prefills the model and links that product.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fieldClass =
  "w-full border border-rule bg-transparent px-3.5 text-[16px] text-ink outline-none transition-colors placeholder:text-dim-dark focus:border-ink lg:text-[14px]";

const ERRORS: Record<RequestError, { title: string; text: string }> = {
  invalid: {
    title: "// CHECK_FIELDS",
    text: "Model and contact are required; budget in whole UAH.",
  },
  rate_limited: {
    title: "// TOO_MANY_REQUESTS",
    text: "Three requests per 10 minutes. Try again later, or write to us in Telegram.",
  },
  network: {
    title: "// REQUEST_NOT_SENT",
    text: "Something went wrong. Your text is kept — try again, or write to us in Telegram.",
  },
};

const STEPS = [
  ["01", "SEND_REQUEST", "Model, size and the budget you have in mind."],
  ["02", "SOURCING", "We check our channels and verify what we find."],
  ["03", "OFFER", "We write to you with the price and photos. No obligation."],
] as const;

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="eyebrow flex justify-between text-[10px] text-dim">
        <span>{label}</span>
        {hint && <span className="normal-case tracking-normal">{hint}</span>}
      </label>
      {children}
    </div>
  );
}

/** Up to 3 reference photos: square tiles plus an "add" tile. */
function PhotoPicker({
  photos,
  busy,
  failed,
  onAdd,
  onRemove,
}: {
  photos: RequestPhoto[];
  busy: boolean;
  failed: boolean;
  onAdd: (files: FileList) => void;
  onRemove: (id: string) => void;
}) {
  const tile = "relative aspect-square w-[88px] shrink-0 lg:w-24";
  return (
    <div className="flex flex-col gap-1.5">
      <span className="eyebrow flex justify-between text-[10px] text-dim">
        <span>// PHOTOS</span>
        <span className="normal-case tracking-normal">Optional, up to {MAX_REQUEST_PHOTOS}</span>
      </span>
      <div className="flex flex-wrap gap-2">
        {photos.map((p, i) => (
          <div key={p.id} className={cn(tile, "border border-rule")}>
            <img
              src={p.url}
              alt={`Reference photo ${i + 1}`}
              className="h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={() => onRemove(p.id)}
              aria-label={`Remove photo ${i + 1}`}
              className="absolute right-0 top-0 flex h-7 w-7 items-center justify-center bg-ink text-[13px] text-paper transition-colors hover:bg-[#222]"
            >
              ×
            </button>
          </div>
        ))}
        {photos.length < MAX_REQUEST_PHOTOS && (
          <label
            className={cn(
              tile,
              "flex cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-rule text-[10px] tracking-[0.15em] text-dim transition-colors hover:border-ink hover:text-ink focus-within:border-ink focus-within:text-ink",
              busy && "pointer-events-none"
            )}
          >
            {busy ? (
              <span>
                LOADING<span className="animate-blink-cursor">█</span>
              </span>
            ) : (
              <>
                <span className="text-[18px] leading-none">+</span>
                <span>ADD_PHOTO</span>
              </>
            )}
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                if (e.target.files) onAdd(e.target.files);
                e.target.value = ""; // allow picking the same file again
              }}
            />
          </label>
        )}
      </div>
      {failed && (
        <span role="alert" className="text-[11px] text-[#B91C1C]">
          // PHOTO_UNREADABLE — try a JPG or PNG
        </span>
      )}
    </div>
  );
}

export default function RequestObject() {
  const [params] = useSearchParams();
  const similar = params.get("similar");
  const similarId = similar && UUID.test(similar) ? similar : undefined;
  const prefillModel = (params.get("model") ?? "").slice(0, 200);
  const {
    fields,
    set,
    isValid,
    budgetOk,
    isLoading,
    sent,
    error,
    submit,
    reset,
    photos,
    photoBusy,
    photoError,
    addPhotos,
    removePhoto,
  } = useRequestObject({ model: prefillModel }, similarId);

  return (
    <div className="flex min-h-screen w-full flex-col bg-paper font-mono text-ink">
      <Seo />
      <Navbar variant="light" />

      <div className="px-4 pt-3.5 sm:px-8 sm:pt-5 md:px-12">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/" },
            { label: "Inventory", href: "/inventory" },
            { label: "Request" },
          ]}
        />
      </div>

      <header className="flex flex-col gap-3 px-4 pb-5 pt-6 sm:px-8 md:px-12 lg:gap-4 lg:pb-8 lg:pt-10">
        <h1 className="display text-[36px] sm:text-[48px] lg:text-[64px]">Request object</h1>
        <div className="h-px bg-ink" />
        <p className="text-[12px] leading-relaxed lg:text-[13px]">
          Not in the archive? Tell us what you're after and we'll source it.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-10 px-4 pb-16 sm:px-8 md:px-12 lg:grid-cols-12 lg:gap-x-6 lg:pb-24">
        <div className="lg:col-span-6">
          <AnimatePresence mode="wait" initial={false}>
            {sent ? (
              <motion.div
                key="sent"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: DURATION.page, ease: EASE_MTL }}
                className="flex flex-col gap-3 border border-ink p-5 lg:p-6"
                role="status"
              >
                <span className="eyebrow text-[10px] text-[#15803D]">// REQUEST_LOGGED</span>
                <p className="text-[13px] leading-relaxed">
                  We'll write to {fields.contact.trim()} once we've checked our channels, usually
                  within 24–48 hours.
                </p>
                <div className="flex flex-wrap gap-x-6">
                  <button
                    type="button"
                    onClick={reset}
                    className="h-10 text-[11px] tracking-[0.15em] underline underline-offset-[5px]"
                  >
                    REQUEST_ANOTHER →
                  </button>
                  <Link
                    to="/inventory"
                    className="flex h-10 items-center text-[11px] tracking-[0.15em] underline underline-offset-[5px]"
                  >
                    BACK_TO_INVENTORY
                  </Link>
                </div>
              </motion.div>
            ) : (
              <motion.form
                key="form"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col gap-3.5 lg:gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
              >
                <span className="eyebrow text-[10px] text-dim">// REQUEST_FORM</span>
                {similarId && prefillModel && (
                  <p className="border-l-2 border-ink pl-3 text-[11px] leading-relaxed text-dim">
                    SIMILAR_TO: {prefillModel}
                  </p>
                )}
                <Field id="req-model" label="// MODEL *">
                  <input
                    id="req-model"
                    value={fields.model}
                    onChange={(e) => set("model")(e.target.value)}
                    placeholder="e.g. Air Jordan 4 Black Cat"
                    maxLength={200}
                    className={cn(fieldClass, "h-[52px]")}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3.5 lg:gap-4">
                  <Field id="req-size" label="// SIZE">
                    <input
                      id="req-size"
                      value={fields.size}
                      onChange={(e) => set("size")(e.target.value)}
                      placeholder="EU 43 / L"
                      maxLength={20}
                      className={cn(fieldClass, "h-[52px]")}
                    />
                  </Field>
                  <Field id="req-budget" label="// BUDGET" hint="UAH">
                    <input
                      id="req-budget"
                      inputMode="numeric"
                      value={fields.budget}
                      onChange={(e) => set("budget")(e.target.value.replace(/\D/g, "").slice(0, 7))}
                      placeholder="8000"
                      aria-invalid={!budgetOk}
                      className={cn(fieldClass, "h-[52px]")}
                    />
                  </Field>
                </div>
                <Field id="req-contact" label="// CONTACT *" hint="Telegram, phone or email">
                  <input
                    id="req-contact"
                    value={fields.contact}
                    onChange={(e) => set("contact")(e.target.value)}
                    placeholder="@username"
                    autoComplete="tel"
                    maxLength={100}
                    className={cn(fieldClass, "h-[52px]")}
                  />
                </Field>
                <Field id="req-notes" label="// NOTES">
                  <textarea
                    id="req-notes"
                    value={fields.notes}
                    onChange={(e) => set("notes")(e.target.value)}
                    placeholder="Colourway, condition you accept, deadline…"
                    rows={4}
                    maxLength={1000}
                    className={cn(fieldClass, "h-32 resize-none py-3.5")}
                  />
                </Field>

                <PhotoPicker
                  photos={photos}
                  busy={photoBusy}
                  failed={photoError}
                  onAdd={(files) => void addPhotos(files)}
                  onRemove={removePhoto}
                />

                <AnimatePresence initial={false}>
                  {error && (
                    <motion.div
                      role="alert"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: DURATION.chip, ease: EASE_MTL }}
                      className="flex flex-col gap-1.5 border border-status-error p-3"
                    >
                      <span className="text-[10px] font-bold tracking-[0.15em] text-[#B91C1C]">
                        {ERRORS[error].title}
                      </span>
                      <span className="text-[12px]">{ERRORS[error].text}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <button
                  type="submit"
                  disabled={!isValid || isLoading || photoBusy}
                  className="flex h-14 items-center justify-center bg-ink text-[13px] font-bold tracking-[0.15em] text-paper transition-colors hover:bg-[#222] disabled:cursor-not-allowed disabled:opacity-40 lg:h-[60px]"
                >
                  {isLoading ? (
                    <>
                      SENDING<span className="animate-blink-cursor">█</span>
                    </>
                  ) : (
                    "SEND_REQUEST →"
                  )}
                </button>
              </motion.form>
            )}
          </AnimatePresence>
        </div>

        <aside className="lg:col-span-5 lg:col-start-8">
          <span className="eyebrow mb-2 block text-[10px] text-dim">// HOW_IT_WORKS</span>
          <ol className="border-t border-ink">
            {STEPS.map(([n, title, text]) => (
              <li key={n} className="grid grid-cols-[40px_1fr] gap-x-3 border-b border-rule py-4">
                <span className="text-[11px] text-dim">{n}</span>
                <div className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold tracking-[0.12em]">{title}</span>
                  <span className="text-[12px] leading-relaxed text-[#374151]">{text}</span>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </div>

      <Footer />
    </div>
  );
}
