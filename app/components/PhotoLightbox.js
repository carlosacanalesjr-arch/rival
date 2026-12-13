"use client";

// Full-screen tap-to-view for a submission's attached proof photo.
export default function PhotoLightbox({ photoUrl, onClose }) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
      onClick={onClose}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 text-foreground">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
        </svg>
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element -- runtime data URL, not a static asset */}
      <img src={photoUrl} alt="Submission proof" className="max-h-full max-w-full rounded-lg object-contain" />
    </div>
  );
}
