import { useEffect, useRef, useState } from "react";
import { EDGE_FUNCTIONS_BASE_URL } from "@/lib/constants/order";
import { shrinkImage } from "@/utils/image";

const REQUEST_URL = `${EDGE_FUNCTIONS_BASE_URL}/request-object`;

export type RequestError = "invalid" | "rate_limited" | "network";

export const MAX_REQUEST_PHOTOS = 3;

export interface RequestPhoto {
  id: string;
  blob: Blob;
  /** object URL for the preview */
  url: string;
}

export interface RequestFields {
  model: string;
  size: string;
  budget: string;
  contact: string;
  notes: string;
}

const EMPTY: RequestFields = { model: "", size: "", budget: "", contact: "", notes: "" };

/** REQUEST_OBJECT form: posts to the request-object edge function. */
export function useRequestObject(initial: Partial<RequestFields> = {}, similarId?: string) {
  const [fields, setFields] = useState<RequestFields>({ ...EMPTY, ...initial });
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<RequestError | null>(null);
  const [photos, setPhotos] = useState<RequestPhoto[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState(false);

  // Free the preview URLs when the page goes away.
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  /** Shrink and add picked files (extra ones beyond the limit are ignored). */
  const addPhotos = async (files: FileList | File[]) => {
    const room = MAX_REQUEST_PHOTOS - photos.length;
    const picked = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, room);
    if (!picked.length) return;
    setPhotoBusy(true);
    setPhotoError(false);
    const added: RequestPhoto[] = [];
    for (const file of picked) {
      try {
        const blob = await shrinkImage(file);
        added.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
      } catch {
        setPhotoError(true); // e.g. HEIC the browser can't read
      }
    }
    setPhotos((ps) => [...ps, ...added].slice(0, MAX_REQUEST_PHOTOS));
    setPhotoBusy(false);
  };

  const removePhoto = (id: string) => {
    setPhotos((ps) => {
      const gone = ps.find((p) => p.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return ps.filter((p) => p.id !== id);
    });
  };

  const set = (key: keyof RequestFields) => (value: string) => {
    setFields((f) => ({ ...f, [key]: value }));
    setError(null);
  };

  const budgetOk = fields.budget === "" || /^\d{1,7}$/.test(fields.budget);
  const isValid = fields.model.trim().length >= 2 && fields.contact.trim().length >= 3 && budgetOk;

  const submit = async () => {
    if (!isValid || isLoading || photoBusy) return;
    setIsLoading(true);
    setError(null);
    try {
      // multipart: the browser sets the boundary header itself.
      const form = new FormData();
      form.append("model", fields.model.trim());
      form.append("size", fields.size.trim());
      form.append("budget", fields.budget);
      form.append("contact", fields.contact.trim());
      form.append("notes", fields.notes.trim());
      if (similarId) form.append("source_product_id", similarId);
      photos.forEach((p, i) => form.append("photos", p.blob, `photo-${i}.jpg`));
      const res = await fetch(REQUEST_URL, { method: "POST", body: form });
      if (res.status === 429) return setError("rate_limited");
      if (res.status === 400) return setError("invalid");
      if (!res.ok) return setError("network");
      setSent(true);
    } catch {
      setError("network");
    } finally {
      setIsLoading(false);
    }
  };

  const reset = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setPhotoError(false);
    setFields(EMPTY);
    setSent(false);
    setError(null);
  };

  return {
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
  };
}
