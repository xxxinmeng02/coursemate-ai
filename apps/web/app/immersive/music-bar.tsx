"use client";

import { useEffect, useRef } from "react";
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from "../icons";
import { Cover } from "./cover";
import { change, currentTrack, openDrawer, progress, skip, toggle, useImmersive } from "./store";

function Progress() {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const timer = setInterval(() => { if (bar.current) bar.current.style.width = `${progress() * 100}%`; }, 500);
    return () => clearInterval(timer);
  }, []);
  return <div className="music-progress" aria-hidden="true"><i ref={bar} /></div>;
}

export function MusicBar() {
  const track = useImmersive(currentTrack);
  const playing = useImmersive((state) => state.playing);
  const follow = useImmersive((state) => state.settings.follow);
  return (
    <section className="music-bar glass" aria-label="音乐">
      <button className="disc" type="button" aria-label="打开歌单" onClick={() => openDrawer("music")}><Cover key={track.id} track={track} size={54} own /></button>
      <p className="music-now"><strong>{track.title}</strong><span>{track.artist}</span></p>
      <div className="music-controls">
        <button className="music-previous" type="button" aria-label="上一首" onClick={() => void skip(-1)}><PreviousIcon /></button>
        <button className="music-play" type="button" aria-label={playing ? "暂停" : "播放"} onClick={() => void toggle()}>{playing ? <PauseIcon /> : <PlayIcon />}</button>
        <button type="button" aria-label="下一首" onClick={() => void skip(1)}><NextIcon /></button>
      </div>
      {track.kind === "netease" ? <span className="music-source">正在通过网易云音乐播放</span> : <Progress />}
      <label className="switch"><input type="checkbox" checked={follow} onChange={(event) => change({ follow: event.target.checked })} /><i /><span>背景跟随专辑封面</span></label>
      <button className="button secondary" type="button" onClick={() => openDrawer("music")}>歌单</button>
    </section>
  );
}
