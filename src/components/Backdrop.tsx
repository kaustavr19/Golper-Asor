import { sizedArtwork } from "../artwork";
import { useEffect, useState } from "react";
import { ytThumb } from "../utils/thumbnail";

interface BackdropProps {
  artwork: string;
  videoId?: string;
  onAir: boolean;
}

/**
 * The cinematic scene behind everything: the programme artwork drifting slowly,
 * the colours of the story on air washed in from its (heavily blurred)
 * thumbnail, then shade, vignette and film grain on top.
 */
export function Backdrop({ artwork, videoId, onAir }: BackdropProps) {
  // Keep the previous wash for a moment so a new story crossfades in.
  const [washes, setWashes] = useState<string[]>(videoId ? [videoId] : []);
  useEffect(() => {
    if (!videoId) return;
    setWashes((current) => (current[current.length - 1] === videoId ? current : [...current.slice(-1), videoId]));
    const timer = window.setTimeout(() => setWashes([videoId]), 2600);
    return () => window.clearTimeout(timer);
  }, [videoId]);

  return (
    <div className={`backdrop${onAir ? " on-air" : ""}`} aria-hidden>
      <div key={artwork} className="scene" style={{ backgroundImage: `url(${sizedArtwork(artwork)})` }} />
      {washes.map((id) => (
        <div key={id} className="scene-wash" style={{ backgroundImage: `url(${ytThumb(id)})` }} />
      ))}
      <div className="scene-shade" />
      <div className="scene-vignette" />
      <div className="scene-grain" />
    </div>
  );
}
