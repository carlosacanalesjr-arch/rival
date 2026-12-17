"use client";

import { useRef, useState } from "react";
import PhotoCropEditor from "@/app/components/PhotoCropEditor";
import { isAcceptedImage } from "@/app/lib/imageCrop";

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

// "Choose image" for a fixed-size spot (ad banners 1200x400, products 800x800, event images
// 1200x630): opens PhotoCropEditor in that shape, then hands back a JPEG at that size.
//   onCropped(blob, previewUrl, { original, crop })
//       original  a smaller copy of the chosen file, to keep for re-cropping later
//       crop      the crop position ({ x, y, zoom }) to save next to it
//   adjust      optional { source, crop }: the saved original (or the image itself) and its crop,
//               to show "Adjust crop" for an image that's already saved. Its result has original: null.
//   previews    optional ({ cropBox }) => JSX, live previews in the editor (see PhotoCropEditor)
export default function ImageCropper({ outputWidth, outputHeight, onCropped, label = "Image", adjust, previews, shape = "rect" }) {
  const inputRef = useRef(null);
  const [editing, setEditing] = useState(null); // { id, source, crop }
  const [error, setError] = useState(null);

  const pickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!isAcceptedImage(file)) return setError("Use a JPG, PNG, or WebP image.");
    if (file.size > MAX_SOURCE_BYTES) return setError("That image is too large. Try one under 25MB.");
    setError(null);
    setEditing({ id: Date.now(), source: file, crop: null });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-raised px-4 py-2 text-xs font-bold text-foreground hover:border-border-strong"
        >
          {adjust ? "Choose a different image" : `Choose ${label.toLowerCase()}`}
        </button>
        {adjust?.source && (
          <button
            type="button"
            onClick={() => setEditing({ id: Date.now(), source: adjust.source, crop: adjust.crop || null })}
            className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-raised px-4 py-2 text-xs font-bold text-foreground hover:border-border-strong"
          >
            Adjust crop
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={pickFile} aria-label={label} />
      <p className="mt-1.5 text-[11px] text-muted-2">
        Saved at {outputWidth}×{outputHeight}. JPG, PNG, or WebP. You can move and zoom it before saving.
      </p>
      {error && <p className="mt-1.5 text-xs text-rival-red">{error}</p>}

      {editing && (
        <PhotoCropEditor
          key={editing.id}
          title={label}
          source={editing.source}
          initialCrop={editing.crop}
          aspect={outputWidth / outputHeight}
          shape={shape}
          outputWidth={outputWidth}
          previews={previews}
          onChooseNew={() => inputRef.current?.click()}
          onCancel={() => setEditing(null)}
          onSave={async ({ blob, original, crop }) => {
            await onCropped(blob, URL.createObjectURL(blob), { original, crop });
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
