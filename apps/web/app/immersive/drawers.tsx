"use client";

import Image from "next/image";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { ErrorNote } from "../ui";
import { Cover } from "./cover";
import { BridgeOffline, hasBridge, netease } from "./netease";
import { EFFECTS, LAYOUTS, SCENES, thumbnail, type EffectId, type LayoutId, type SceneId } from "./scenes";
import { addFiles, change, choose, chooseEffect, chooseScene, openDrawer, replaceCover, setNeteaseSongs, setNoise, trackArtist, trackTitle, useImmersive, type Track } from "./store";

function Drawer({ title, children }: { title: string; children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="drawer" aria-label={title} onClose={() => openDrawer(null)}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="drawer-body">
        <div className="dialog-head"><h2>{title}</h2><button className="button secondary" type="button" onClick={() => ref.current?.close()}>{t("关闭")}</button></div>
        {children}
      </div>
    </dialog>
  );
}

function Tile({ id, name, pressed, onChoose }: { id: SceneId | EffectId; name: string; pressed: boolean; onChoose: () => void }) {
  return (
    <button className="tile" type="button" aria-pressed={pressed} onClick={onChoose}>
      <Image src={thumbnail(id)} alt="" width={320} height={200} unoptimized />{name}
    </button>
  );
}

function Slider({ label, value, min = 0, max, onChange }: { label: string; value: number; min?: number; max: number; onChange: (value: number) => void }) {
  return <label className="slider">{label}<input type="range" min={min} max={max} step={0.01} value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function SceneDrawer() {
  const t = useT();
  const settings = useImmersive((state) => state.settings);
  return (
    <Drawer title={t("布景")}>
      <h3>{t("主背景")}</h3>
      <div className="tiles">{(Object.keys(SCENES) as SceneId[]).map((id) => (
        <Tile key={id} id={id} name={t(SCENES[id].name)} pressed={settings.scene === id} onChoose={() => chooseScene(id)} />))}</div>
      <h3>{t("专辑封面动效")}</h3>
      <p className="muted">{t("播放音乐时，背景变成专辑封面的动态画面。暂停就回到主背景。")}</p>
      <div className="tiles three">{(Object.keys(EFFECTS) as EffectId[]).map((id) => (
        <Tile key={id} id={id} name={t(EFFECTS[id])} pressed={settings.follow && settings.effect === id} onChoose={() => void chooseEffect(id)} />))}</div>
      <h3>{t("首页布局")}</h3>
      <div className="segmented" role="group" aria-label={t("首页布局")}>{(Object.keys(LAYOUTS) as LayoutId[]).map((id) => (
        <button key={id} type="button" aria-pressed={settings.layout === id} onClick={() => change({ layout: id })}>{t(LAYOUTS[id])}</button>))}</div>
      <h3>{t("调节")}</h3>
      <Slider label={t("流动速度")} max={2} value={settings.motion} onChange={(motion) => change({ motion })} />
      <Slider label={t("面板深浅")} min={0.15} max={0.9} value={settings.glass} onChange={(glass) => change({ glass })} />
      <Slider label={t("雨声")} max={1} value={settings.rain} onChange={(volume) => setNoise("rain", volume)} />
      <Slider label={t("海浪声")} max={1} value={settings.sea} onChange={(volume) => setNoise("sea", volume)} />
    </Drawer>
  );
}

function Songs({ tracks }: { tracks: Track[] }) {
  const t = useT();
  const current = useImmersive((state) => state.current);
  return (
    <ul className="songs">{tracks.map((track) => {
      const locked = track.kind === "netease" && !track.song.playable;
      return (
        <li key={track.id}><button type="button" aria-pressed={track.id === current} disabled={locked} onClick={() => void choose(track.id)}>
          <Cover track={track} size={52} /><span>{trackTitle(track, t)}<small>{trackArtist(track, t)}</small></span>
        </button></li>
      );
    })}</ul>
  );
}

function Netease({ tracks }: { tracks: Track[] }) {
  const t = useT();
  const [step, setStep] = useState<"start" | "offline" | "login" | "ready">(tracks.length ? "ready" : "start");
  const [keyword, setKeyword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nonePlay, setNonePlay] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      if (reason instanceof BridgeOffline) setStep("offline");
      else setError(reason instanceof Error ? reason.message : t("没有完成，请再试一次。"));
    } finally {
      setBusy(false);
    }
  }

  const blocked = tracks.filter((track) => track.kind === "netease" && !track.song.playable);
  const connect = () => run(async () => { setStep((await netease.status()).loggedIn ? "ready" : "login"); });
  const list = (load: () => ReturnType<typeof netease.daily>) => run(async () => {
    const songs = await load();
    setNonePlay(songs.length > 0 && !songs.some((song) => song.playable));
    if (songs.length) setNeteaseSongs(songs);
    else setError(t("没有找到歌曲，换个词试试。"));
  });

  return (
    <>
      <h3>{t("网易云音乐")}</h3>
      {step === "start" && <p className="muted">{t("搜索网易云的歌，背景会换成它的专辑封面。声音由你电脑上的网易云官方工具播放。")}</p>}
      {step === "offline" && <div className="notice"><p>{t("还没有连上电脑上的音乐服务。")}</p><p>{t("打开终端，进入项目文件夹，执行下面这行，再点“重新连接”。第一次使用要先安装，步骤在同一个文件夹的 README.md 里。")}</p><code>node tools/music-bridge/server.mjs</code></div>}
      {step === "login" && <div className="notice"><p>{t("音乐服务已经连上，但还没有登录网易云。在终端执行下面这行，用手机上的网易云音乐扫码，再点“重新连接”。")}</p><code>ncm-cli login</code></div>}
      {step === "ready" ? (
        <>
          <form className="song-search" onSubmit={(event: FormEvent) => { event.preventDefault(); if (keyword.trim()) void list(() => netease.search(keyword.trim())); }}>
            <input aria-label={t("歌名或歌手")} placeholder={t("歌名或歌手")} maxLength={100} value={keyword} onChange={(event) => setKeyword(event.target.value)} />
            <button className="button primary" type="submit" disabled={busy || !keyword.trim()}>{t("搜索")}</button>
          </form>
          <button className="text-button" type="button" disabled={busy} onClick={() => void list(netease.daily)}>{t("看看今天的推荐")}</button>
          <Songs tracks={tracks.filter((track) => !blocked.includes(track))} />
          {nonePlay && <p className="notice">{t("这次找到的歌都不能在这里播放，换个歌名或歌手试试。")}</p>}
          {blocked.length > 0 && (
            <details>
              <summary>{t("还有 {n} 首不能在这里播放", { n: blocked.length })}</summary>
              <p className="muted">{t("网易云的官方工具受版权限制，不是每首歌都能放，有会员也一样。可以换个版本，或用下面的“选择歌曲”播放你自己的文件。")}</p>
              <Songs tracks={blocked} />
            </details>
          )}
          <p className="muted">{t("正在使用这台电脑上登录的网易云账号。换成自己的账号：在终端先执行下面第一行，再执行第二行。")}</p>
          <p className="muted"><code>ncm-cli logout</code><br /><code>ncm-cli login</code></p>
        </>
      ) : <button className="button secondary" type="button" disabled={busy} onClick={() => void connect()}>{busy ? t("正在连接…") : step === "start" ? t("连接网易云音乐") : t("重新连接")}</button>}
      <ErrorNote>{error}</ErrorNote>
    </>
  );
}

function MusicDrawer() {
  const t = useT();
  const tracks = useImmersive((state) => state.tracks);
  const message = useImmersive((state) => state.message);
  const only = (kind: Track["kind"]) => tracks.filter((track) => track.kind === kind);
  return (
    <Drawer title={t("歌单")}>
      {message && <p className="notice" role="status">{message}</p>}
      {hasBridge() && <Netease tracks={only("netease")} />}
      <h3>{t("你自己的歌")}</h3>
      <p className="muted">{t("选择电脑里的音频文件，文件自带的封面会成为背景。文件只在这个浏览器里打开，不会上传，关闭页面后要重新选择。")}</p>
      <div className="row">
        <label className="button secondary file-button">{t("选择歌曲")}<input type="file" accept="audio/*" multiple onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; void addFiles(files); }} /></label>
        <label className="button secondary file-button">{t("给当前歌曲换封面")}<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void replaceCover(file); }} /></label>
      </div>
      <Songs tracks={only("file")} />
      <h3>{t("示例旋律")}</h3>
      <p className="muted">{t("这些旋律和封面由程序生成，不是真实歌曲。")}</p>
      <Songs tracks={only("melody")} />
    </Drawer>
  );
}

export function Drawers() {
  const drawer = useImmersive((state) => state.drawer);
  return drawer === "scenes" ? <SceneDrawer /> : drawer === "music" ? <MusicDrawer /> : null;
}
