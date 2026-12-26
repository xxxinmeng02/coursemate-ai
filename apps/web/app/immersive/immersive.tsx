"use client";

import type { ReactNode } from "react";
import { Backdrop } from "./backdrop";
import { Drawers } from "./drawers";
import { MusicBar } from "./music-bar";
import { setBare, useImmersive } from "./store";

/** Wraps every page, so the scene, the music and the timer carry on while the student moves around. */
export function Immersive({ children }: { children: ReactNode }) {
  const bare = useImmersive((state) => state.bare);
  return (
    <>
      <Backdrop />
      <div className="interface" inert={bare}>{children}<MusicBar /></div>
      {bare && <button className="button secondary show-interface" type="button" autoFocus onClick={() => setBare(false)}>显示界面</button>}
      <Drawers />
    </>
  );
}
