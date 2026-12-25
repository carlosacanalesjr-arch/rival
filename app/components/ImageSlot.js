"use client";

import { useRef, useState } from "react";
import { useMedia } from "@/app/lib/MediaContext";
import { useAuth } from "@/app/lib/AuthContext";
import { IMAGE_ACCEPT, checkImageFile, reportUploadError } from "@/app/lib/imageUpload";
import PhotoCropEditor from "@/app/components/PhotoCropEditor";

// Chosen files are cropped and re-encoded before saving (a JPEG at the spot's size, plus a
// smaller copy of the original for re-cropping), so the file itself can be large (up to 50 MB,
// HEIC included: app/lib/imageUpload.js).

function ImageIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <path d="m21 15-5-5L5 21" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path
        d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function XIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Reusable placeholder / upload slot backed by MediaContext. Renders a dashed "Add image"
// box when empty, or the stored image with replace/remove controls once one is set. Used
// for program hero banners, day thumbnails, exercise thumbnails, and week-card backgrounds
// — callers control exact sizing/rounding via `className` on the outer wrapper.
//
// `cornerControlsOnly`: for slots that sit as a full-bleed background *inside another
// clickable card* (week cards) — clicking anywhere on the image would otherwise swallow
// the card's own click (toggle-expand), and visually a full-box "Add image" placeholder
// sitting under card text invites taps that land on the text instead. In this mode the
// placeholder/image is purely decorative and only a small corner button opens the picker,
// so the rest of the card's surface is free for the card's own click handler.
//
// Choosing an image opens PhotoCropEditor in the slot's own shape; the pencil (or tapping a
// compact thumbnail) reopens it on the saved original to change the crop, or pick another image.
//   cropAspect   width / height to crop to (default: the slot's size on screen when opened)
//   cropShape    "rect" | "rounded" | "circle" | "diamond" outline in the editor
//   cropWidth    saved width in pixels (default 1200, or 240 for compact thumbnails)
//
// `exactLevel` (the admin editor): a program image saves at exactly this level, even while the
// image shown comes from a less specific level; that's marked with `inheritedLabel(level)`.
export default function ImageSlot({
  mediaKey,
  alt = "",
  label = "Add image",
  showLabel = true,
  compact = false,
  cornerControlsOnly = false,
  className = "",
  uploadedImageUrl,
  cropAspect,
  cropShape,
  cropWidth,
  exactLevel = false,
  inheritedLabel,
}) {
  const { imageUrl, originalUrl, crop, saveCroppedImage, removeImage, imageFromUpload, canRemoveImage, inheritedFrom } = useMedia(
    mediaKey,
    uploadedImageUrl ? { imageUrl: uploadedImageUrl } : undefined,
    { exactLevel }
  );
  const removable = canRemoveImage ?? !imageFromUpload;
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const inputRef = useRef(null);
  const boxRef = useRef(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // { id, source, crop, aspect }

  // stopPropagation so these buttons work even when nested inside another clickable card.
  const openPicker = (e) => {
    if (!isTrainer) return;
    e?.stopPropagation();
    inputRef.current?.click();
  };

  const spotAspect = () => {
    if (cropAspect) return cropAspect;
    const el = boxRef.current;
    return el && el.clientWidth && el.clientHeight ? el.clientWidth / el.clientHeight : 1;
  };

  // Reopens the editor on the saved original (or the image itself, for images saved before
  // originals were kept), at the saved crop.
  const openEditor = (e) => {
    if (!isTrainer) return;
    e?.stopPropagation();
    if (!imageUrl || imageFromUpload) return openPicker();
    setError(null);
    setEditing({ id: Date.now(), source: originalUrl || imageUrl, crop: originalUrl ? crop : null, aspect: spotAspect() });
  };

  const handleRemove = (e) => {
    if (!isTrainer) return;
    e.stopPropagation();
    removeImage();
  };

  const handleFile = (e) => {
    if (!isTrainer) return;
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file later
    if (!file) return;
    try {
      checkImageFile(file);
    } catch (err) {
      // Small spots have no room for the message: it shows in the upload pill instead.
      if (compact || cornerControlsOnly) reportUploadError(err.message);
      else setError(err.message);
      return;
    }
    setError(null);
    setEditing({ id: Date.now(), source: file, crop: null, aspect: editing?.aspect || spotAspect() });
  };

  return (
    <div ref={boxRef} className={`relative overflow-hidden ${className}`}>
      {isTrainer && (
        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_ACCEPT}
          className="hidden"
          onChange={handleFile}
          onClick={(e) => e.stopPropagation()}
        />
      )}

      {imageUrl ? (
        <>
          {isTrainer && !cornerControlsOnly ? (
            <button type="button" onClick={openEditor} aria-label="Adjust or replace image" className="block h-full w-full">
              {/* eslint-disable-next-line @next/next/no-img-element -- runtime data URLs, not static assets */}
              <img src={imageUrl} alt={alt} className="h-full w-full object-cover" />
            </button>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- runtime data URLs, not static assets
            <img src={imageUrl} alt={alt} className="h-full w-full object-cover" />
          )}
          {isTrainer && !compact && (
            <button
              type="button"
              onClick={openEditor}
              aria-label="Adjust or replace image"
              className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black"
            >
              <PencilIcon />
            </button>
          )}
          {isTrainer && removable && (
            <button
              type="button"
              onClick={handleRemove}
              aria-label="Remove image"
              className={`absolute flex items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black ${
                compact ? "right-1 top-1 h-4 w-4" : "right-1.5 top-9 h-6 w-6"
              }`}
            >
              <XIcon />
            </button>
          )}
          {isTrainer && inheritedFrom && inheritedLabel && (
            <span
              className={`pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/75 text-center font-semibold text-white ${
                compact ? "px-0.5 py-px text-[7px]" : "px-1 py-0.5 text-[10px]"
              }`}
            >
              {inheritedLabel(inheritedFrom)}
            </span>
          )}
        </>
      ) : !isTrainer ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 border border-dashed border-border-subtle bg-surface-raised text-muted-2">
          <ImageIcon size={compact ? 15 : 20} />
        </div>
      ) : cornerControlsOnly ? (
        <>
          <div className="pointer-events-none flex h-full w-full flex-col items-center justify-center gap-1 border border-dashed border-border-subtle bg-surface-raised text-muted-2">
            <ImageIcon size={20} />
            {showLabel && <span className="text-[10px] font-semibold uppercase tracking-wide">{label}</span>}
          </div>
          <button
            type="button"
            onClick={openPicker}
            aria-label={label}
            className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black"
          >
            <ImageIcon size={14} />
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={openPicker}
          aria-label={label}
          className="flex h-full w-full flex-col items-center justify-center gap-1 border border-dashed border-border-subtle bg-surface-raised text-muted-2 transition hover:border-border-strong hover:text-foreground-secondary"
        >
          <ImageIcon size={compact ? 15 : 20} />
          {showLabel && <span className="text-[10px] font-semibold uppercase tracking-wide">{label}</span>}
        </button>
      )}

      {editing && (
        <PhotoCropEditor
          key={editing.id}
          title={alt ? `Adjust image · ${alt}` : "Adjust image"}
          source={editing.source}
          initialCrop={editing.crop}
          aspect={editing.aspect}
          shape={cropShape || (compact ? "rounded" : "rect")}
          outputWidth={cropWidth || (compact ? 240 : 1200)}
          onChooseNew={() => inputRef.current?.click()}
          onCancel={() => setEditing(null)}
          onSave={async (result) => {
            await saveCroppedImage(result);
            setEditing(null);
          }}
        />
      )}

      {isTrainer && error && (
        <p className="absolute inset-x-0 bottom-0 bg-black/80 px-1 py-0.5 text-center text-[9px] text-rival-red">
          {error}
        </p>
      )}
    </div>
  );
}
