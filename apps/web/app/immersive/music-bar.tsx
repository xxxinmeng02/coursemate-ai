"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from "../icons";
import { Cover } from "./cover";
import { playerUrl, type NeteaseLink } from "./links";
import { change, clock, closeLink, currentTrack, openDrawer, seek, skip, toggle, trackArtist, trackTitle, useImmersive } from "./store";

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function Progress() {
  const t = useT();
  const bar = useRef<HTMLInputElement>(null);
  const [{ position, duration }, setNow] = useState({ position: 0, duration: 0 });
  /** Where the student is dragging to. The song only jumps when they let go. */
  const [drag, setDrag] = useState<number | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(clock()), 500);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    // React calls onChange on every move, so listen for the browser's own event at the end of a move.
    const input = bar.current;
    const jump = () => {
      void seek(Number(input?.value));
      setNow(clock());
      setDrag(null);
    };
    input?.addEventListener("change", jump);
    return () => input?.removeEventListener("change", jump);
  }, []);
  const shown = drag ?? position;
  const played = duration ? shown / duration * 100 : 0;
  return (
    <div className="music-progress">
      <span>{time(shown)}</span>
      <input ref={bar} type="range" aria-label={t("播放进度")} aria-valuetext={`${time(shown)} / ${time(duration)}`} min={0} max={Math.floor(duration) || 1} step={1}
        value={Math.floor(shown)} disabled={!duration} style={{ "--played": `${played}%` } as CSSProperties} onChange={(event) => setDrag(Number(event.target.value))} />
      <span>{time(duration)}</span>
    </div>
  );
}

/** NetEase's own player. Hiding it keeps the music on; closing it stops the music. */
function WebPlayer({ link, open }: { link: NeteaseLink; open: boolean }) {
  const t = useT();
  return (
    <div className="web-player glass" id="web-player" data-hidden={!open || undefined}>
      <iframe src={playerUrl(link)} title={t("网易云音乐播放器")} width={330} height={link.type === "song" ? 86 : 450} allow="autoplay" />
      <p className="muted">{t("点播放后没有声音、时间停在 00:00，说明这首歌因为版权不能在这里放，换一首试试。")}</p>
    </div>
  );
}

function WebControls({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  const t = useT();
  return (
    <div className="web-controls">
      <button className="button secondary" type="button" aria-expanded={open} aria-controls="web-player" onClick={() => onOpen(!open)}>{open ? t("收起播放器") : t("显示播放器")}</button>
      <button className="text-button" type="button" onClick={closeLink}>{t("停止")}</button>
    </div>
  );
}

export function MusicBar() {
  const t = useT();
  const track = useImmersive(currentTrack);
  const playing = useImmersive((state) => state.playing);
  const follow = useImmersive((state) => state.settings.follow);
  const [open, setOpen] = useState(true);
  const web = track.kind === "web" ? track.link : null;
  return (<>
    {web && <WebPlayer key={track.id} link={web} open={open} />}
    <section className="music-bar glass" aria-label={t("音乐")}>
      <button className="disc" type="button" aria-label={t("打开歌单")} onClick={() => openDrawer("music")}><Cover key={track.id} track={track} size={54} own /></button>
      <p className="music-now"><strong>{trackTitle(track, t)}</strong><span>{trackArtist(track, t)}</span></p>
      {web ? <WebControls open={open} onOpen={setOpen} /> : <><div className="music-controls">
        <button className="music-previous" type="button" aria-label={t("上一首")} onClick={() => void skip(-1)}><PreviousIcon /></button>
        <button className="music-play" type="button" aria-label={playing ? t("暂停") : t("播放")} onClick={() => void toggle()}>{playing ? <PauseIcon /> : <PlayIcon />}</button>
        <button type="button" aria-label={t("下一首")} onClick={() => void skip(1)}><NextIcon /></button>
      </div>
      <Progress /></>}
      <label className="switch"><input type="checkbox" checked={follow} onChange={(event) => change({ follow: event.target.checked })} /><i /><span>{t("背景跟随专辑封面")}</span></label>
      <button className="button secondary" type="button" onClick={() => openDrawer("music")}>{t("歌单")}</button>
    </section>
  </>);
}
