import { useState } from "react";
import { Clapperboard, Play, X } from "lucide-react";

/** Short looping animated preview clip for a page, dismissible. */
export default function PreviewVideo({
  src,
  poster,
  title,
  caption,
  reopenLabel,
}: {
  src: string;
  poster: string;
  title: string;
  caption: string;
  reopenLabel: string;
}) {
  const [open, setOpen] = useState(true);

  if (!open) {
    return (
      <button type="button" className="btn preview-reopen" onClick={() => setOpen(true)}>
        <Play size={14} /> {reopenLabel}
      </button>
    );
  }

  return (
    <section className="preview-card" aria-label={`${title} video preview`}>
      <div className="preview-head">
        <span className="preview-title">
          <Clapperboard size={14} /> {title}
        </span>
        <button
          type="button"
          className="bell-btn"
          onClick={() => setOpen(false)}
          aria-label="Hide preview"
          title="Hide preview"
        >
          <X size={15} />
        </button>
      </div>
      <video
        className="preview-video"
        src={src}
        poster={poster}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
      />
      <p className="hint preview-caption">{caption}</p>
    </section>
  );
}
