"use client";

import { useEffect, useRef } from "react";
import { coverUrl } from "./netease";
import { coverOf, onCoverChange, type Track } from "./store";

/** A small picture of the cover. NetEase covers use a small file, so a long list stays light. */
export function Cover({ track, size, own = false }: { track: Track; size: number; own?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const small = track.kind === "netease" && track.song.cover && !own ? coverUrl(track.song.cover, size * 2) : null;
  useEffect(() => {
    if (small) return;
    let current = true;
    const draw = () => void coverOf(track).then((picture) => {
      if (current) canvas.current?.getContext("2d")?.drawImage(picture, 0, 0, size * 2, size * 2);
    });
    draw();
    const stop = onCoverChange(draw);
    return () => { current = false; stop(); };
  }, [track, size, small]);
  // eslint-disable-next-line @next/next/no-img-element -- the picture comes from the student's own computer
  if (small) return <img className="cover" src={small} alt="" width={size} height={size} loading="lazy" />;
  return <canvas ref={canvas} className="cover" width={size * 2} height={size * 2} aria-hidden="true" />;
}
