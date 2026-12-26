"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { drawCover } from "./covers";
import { SCENES, thumbnail, type EffectId, type SceneId } from "./scenes";
import type { SceneShader } from "./shaders";
import { Stage } from "./stage";
import { StarField } from "./stars";
import { coverOf, currentTrack, getState, levels, onCoverChange, shownScene, useImmersive } from "./store";

const STILL_FRAME = 240;
const FRAME = 15;

function drawing(id: SceneId | EffectId): [SceneShader, "album" | "sunset"] {
  return id in SCENES ? [SCENES[id as SceneId].shader, "sunset"] : [id as EffectId, "album"];
}

/** The moving background behind every page. It stays mounted, so it does not restart on navigation. */
export function Backdrop() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const sky = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const shown = useImmersive(shownScene);
  const glass = useImmersive((state) => state.settings.glass);
  const bare = useImmersive((state) => state.bare);
  const playing = useImmersive((state) => state.playing);
  const track = useImmersive(currentTrack);
  const deep = usePathname() === "/focus";

  useEffect(() => {
    const page = document.documentElement;
    page.dataset.scene = shown;
    page.toggleAttribute("data-bare", bare);
    page.toggleAttribute("data-playing", playing);
    page.style.setProperty("--glass", String(glass));
    stage.current?.show(...drawing(shown));
  }, [shown, bare, playing, glass]);

  useEffect(() => { if (stage.current) stage.current.depth = deep ? 1 : 0; }, [deep]);

  // Load the cover only when it can be seen, because a NetEase cover comes over the network.
  const wanted = playing ? track : null;
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    const load = () => void coverOf(wanted).then((cover) => { if (current) stage.current?.setPicture("album", cover); });
    load();
    const stop = onCoverChange(load);
    return () => { current = false; stop(); };
  }, [wanted]);

  useEffect(() => {
    const surface = canvas.current!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stars = new StarField(sky.current!, getState().settings.stars);
    let frame = 0;
    let last = performance.now();

    const open = () => {
      const made = Stage.create(surface, overlay.current!, ...drawing(shownScene(getState())));
      made?.setPicture("sunset", drawCover("dusk"));
      if (made) made.depth = window.location.pathname === "/focus" ? 1 : 0;
      stage.current = made;
      surface.hidden = !made; // The still picture underneath takes over.
    };
    const lost = (event: Event) => { event.preventDefault(); stage.current = null; surface.hidden = true; };
    const point = (event: PointerEvent) => {
      if (!stage.current) return;
      stage.current.pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      stage.current.pointer.y = 1 - (event.clientY / window.innerHeight) * 2;
    };
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const calm = reduced.matches;
      if (now - last < (calm ? STILL_FRAME : FRAME)) return;
      const seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { settings } = getState();
      stars.match(settings.stars);
      stars.draw(seconds, calm ? 0 : now / 1000);
      const view = stage.current;
      if (!view) return;
      const [bass, energy] = calm ? [0, 0] : levels(now / 1000);
      view.bass += (bass - view.bass) * 0.35;
      view.energy += (energy - view.energy) * 0.12;
      view.step(seconds, calm ? 0 : settings.motion);
      view.draw();
      if (!calm) view.adapt(seconds);
    };

    open();
    surface.addEventListener("webglcontextlost", lost);
    surface.addEventListener("webglcontextrestored", open);
    window.addEventListener("pointermove", point, { passive: true });
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      surface.removeEventListener("webglcontextlost", lost);
      surface.removeEventListener("webglcontextrestored", open);
      window.removeEventListener("pointermove", point);
      stage.current = null;
    };
  }, []);

  return (
    <div className="backdrop" aria-hidden="true" style={{ backgroundImage: `url(${thumbnail(shown)})` }}>
      <canvas ref={canvas} /><canvas ref={overlay} className="backdrop-fade" /><canvas ref={sky} />
      <div className={`backdrop-shade ${deep ? "deep" : ""}`} />
    </div>
  );
}
