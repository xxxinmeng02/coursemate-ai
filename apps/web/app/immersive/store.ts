"use client";

import { useSyncExternalStore } from "react";
import { drawCover, squareCover } from "./covers";
import { isShortLink, readLink, type NeteaseLink } from "./links";
import { BridgeOffline, coverUrl, netease, type NeteaseSong } from "./netease";
import { EFFECTS, LAYOUTS, SCENES, type EffectId, type LayoutId, type SceneId } from "./scenes";
import { MELODIES, Sound, type Melody } from "./sound";
import { readTags } from "./tags";
import { translate } from "../i18n";
import type { Translate } from "../translate";

export type Settings = {
  scene: SceneId; effect: EffectId; layout: LayoutId;
  /** Turn the background into the album cover while music plays. */
  follow: boolean;
  motion: number; glass: number; rain: number; sea: number;
  stars: number;
};
export type Track = { id: string; title: string; artist: string } & (
  | { kind: "melody"; melody: Melody }
  | { kind: "file"; url: string }
  | { kind: "netease"; song: NeteaseSong }
  /** Played by NetEase's own web player, which tells the page nothing about how far it is. */
  | { kind: "web"; link: NeteaseLink }
);
export type Timer = { minutes: number; left: number; running: boolean; rounds: number };
type State = {
  settings: Settings; tracks: Track[]; current: string; playing: boolean; message: string;
  timer: Timer; drawer: "scenes" | "music" | null; bare: boolean;
};

const STORAGE = "coursemate.immersive";
const DEFAULTS: Settings = { scene: "spine", effect: "mirror", layout: "ring", follow: true, motion: 1, glass: 0.46, rain: 0, sea: 0, stars: 0 };
const SAMPLES: Track[] = MELODIES.map((melody) => ({ id: `melody-${melody.cover}`, title: melody.title, artist: "示例旋律", kind: "melody", melody }));
const INITIAL: State = {
  settings: DEFAULTS, tracks: SAMPLES, current: SAMPLES[0].id, playing: false, message: "",
  timer: { minutes: 25, left: 25 * 60, running: false, rounds: 0 }, drawer: null, bare: false,
};

/** Saved settings can be old or edited by hand, so anything unknown falls back to the default. */
function savedSettings(): Settings {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE) ?? "{}") ?? {};
    const between = (key: "motion" | "glass" | "rain" | "sea" | "stars", min: number, max: number) =>
      Number.isFinite(saved[key]) ? Math.min(max, Math.max(min, saved[key])) : DEFAULTS[key];
    return {
      scene: Object.hasOwn(SCENES, saved.scene) ? saved.scene : DEFAULTS.scene,
      effect: Object.hasOwn(EFFECTS, saved.effect) ? saved.effect : DEFAULTS.effect,
      layout: Object.hasOwn(LAYOUTS, saved.layout) ? saved.layout : DEFAULTS.layout,
      follow: typeof saved.follow === "boolean" ? saved.follow : DEFAULTS.follow,
      motion: between("motion", 0, 2), glass: between("glass", 0.15, 0.9), rain: between("rain", 0, 1), sea: between("sea", 0, 1),
      stars: Math.floor(between("stars", 0, 9999)),
    };
  } catch {
    return DEFAULTS;
  }
}

let state: State = typeof window === "undefined" ? INITIAL : { ...INITIAL, settings: savedSettings() };
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const getState = () => state;

/** Read one part of the state. The selector must return a value that is already in the state. */
export function useImmersive<T>(select: (state: State) => T) {
  return useSyncExternalStore(subscribe, () => select(state), () => select(INITIAL));
}

export function change(patch: Partial<Settings>) {
  set({ settings: { ...state.settings, ...patch } });
  try {
    window.localStorage.setItem(STORAGE, JSON.stringify(state.settings));
  } catch {
    // Without browser storage the choice lasts until the page is closed.
  }
}

export const openDrawer = (drawer: State["drawer"]) => set({ drawer });
export const setBare = (bare: boolean) => set({ bare });

// Background

export function chooseScene(scene: SceneId) {
  // Picking a main scene while a cover is showing means the student wants to see the scene now.
  change(state.playing ? { scene, follow: false } : { scene });
}

export async function chooseEffect(effect: EffectId) {
  change({ effect, follow: true });
  if (!state.playing) await play();
}

/** The cover effect while music plays, otherwise the main scene. */
export const shownScene = ({ settings, playing }: State): SceneId | EffectId => settings.follow && playing ? settings.effect : settings.scene;

// Stars

let starOrigin: { x: number; y: number } | null = null;

/** Add a star that flies up from the element the student just used. */
export function lightStar(from?: Element | null) {
  const box = from?.getBoundingClientRect();
  starOrigin = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
  change({ stars: state.settings.stars + 1 });
}

export function dimStar() {
  change({ stars: Math.max(0, state.settings.stars - 1) });
}

export function takeStarOrigin() {
  const origin = starOrigin;
  starOrigin = null;
  return origin;
}

// Music

let sound: Sound | null = null;
/** The track loaded in the player, which can differ from the chosen one until it starts. */
let loaded = "";
let request = 0;

function player() {
  if (sound) return sound;
  sound = new Sound(() => void skip(1));
  sound.setNoise("rain", state.settings.rain, false);
  sound.setNoise("sea", state.settings.sea, false);
  return sound;
}

export const currentTrack = ({ tracks, current }: State) => tracks.find((track) => track.id === current) ?? tracks[0];

/** Only the sample melodies have names of ours to translate; a real song keeps its own. */
const WEB_TITLES = { song: "网易云歌曲", album: "网易云专辑", playlist: "网易云歌单" };
export const trackTitle = (track: Track, t: Translate) => track.kind === "melody" ? t(track.title) : track.kind === "web" ? track.title || t(WEB_TITLES[track.link.type]) : track.title;
export const trackArtist = (track: Track, t: Translate) => track.kind === "melody" ? t(track.artist) : track.kind === "web" ? t("在网易云播放器里点播放") : track.artist || t("本地歌曲");

export async function play() {
  const track = currentTrack(state);
  const mine = ++request;
  try {
    set({ playing: true, message: "" });
    if (track.kind === "web") return sound?.stop();
    if (track.kind === "netease") {
      sound?.stop();
      if (loaded === track.id) {
        await netease.resume().catch(() => netease.play(track.song));
        heard = { ...heard, at: Date.now() };
        if (jump !== null && mine === request) await jumpTo(jump);
      } else {
        heard = { id: track.id, position: 0, duration: 0, at: Date.now() };
        jump = null;
        await netease.play(track.song);
      }
      loaded = track.id;
      if (mine === request) watchNetease(track.id);
      return;
    }
    if (loaded !== track.id) {
      player().load(track.kind === "file" ? { url: track.url } : { melody: track.melody });
      loaded = track.id;
    }
    await player().start();
  } catch (reason) {
    if (mine !== request) return; // The student already chose something else.
    set({
      playing: false,
      message: track.kind === "netease" && reason instanceof Error ? reason.message : translate("这个文件放不出来，换一个试试。"),
    });
  }
}

export async function pause() {
  request++;
  clearTimeout(neteaseTimer);
  sound?.stop();
  if (heard.id === state.current) heard = { ...heard, position: clock().position, at: Date.now() };
  set({ playing: false });
  if (currentTrack(state).kind !== "netease") return;
  try {
    await netease.pause();
  } catch (reason) {
    set({ message: reason instanceof Error ? reason.message : "" });
  }
}

export const toggle = () => state.playing ? pause() : play();

export async function choose(id: string, start = true) {
  const before = currentTrack(state);
  const next = state.tracks.find((track) => track.id === id);
  if (!next) return;
  if (state.playing && before.kind === "netease" && next.kind !== "netease") await pause();
  else if (id !== before.id) sound?.stop();
  set({ current: id });
  if (start) await play();
}

export function skip(step: 1 | -1) {
  const track = currentTrack(state);
  // Stay in the same list, so NetEase songs are not followed by a sample melody.
  const list = state.tracks.filter((item) => item.kind === track.kind && (item.kind !== "netease" || item.song.playable));
  const next = list[(list.indexOf(track) + step + list.length) % list.length] ?? track;
  if (next.id === track.id) loaded = ""; // Start the only song again.
  return choose(next.id, state.playing);
}

export async function addFiles(files: File[]) {
  const added: Track[] = [];
  let withoutCover = 0;
  for (const file of files) {
    const tags = await readTags(file);
    const id = `file-${crypto.randomUUID()}`;
    const cover = tags.cover && await squareCover(tags.cover).catch(() => null);
    if (cover) covers.set(id, Promise.resolve(cover));
    else withoutCover++;
    added.push({ id, title: tags.title || file.name.replace(/\.\w+$/, ""), artist: tags.artist ?? "", kind: "file", url: URL.createObjectURL(file) });
  }
  if (!added.length) return;
  set({ tracks: [...added, ...state.tracks] });
  await choose(added[0].id);
  if (!state.message) set({ message: translate(withoutCover ? "已加入 {n} 首。其中 {bare} 首没有自带封面，先用了示例封面，可以自己换。" : "已加入 {n} 首。", { n: added.length, bare: withoutCover }) });
}

/** Open a link in NetEase's web player. Returns what is wrong with it, or nothing. */
export function openLink(text: string) {
  const link = readLink(text);
  if (!link) return isShortLink(text) ? "这是短链接。请在浏览器里打开它，再复制地址栏里的链接。" : "没有认出这个链接。请粘贴网易云的歌曲、专辑或歌单链接。";
  const id = `web-${link.type}-${link.id}`;
  if (!state.tracks.some((track) => track.id === id)) set({ tracks: [{ id, title: "", artist: "", kind: "web", link }, ...state.tracks] });
  void choose(id);
}

/** Close NetEase's web player, which also stops its sound. */
export function closeLink() {
  request++;
  set({ playing: false, current: SAMPLES[0].id });
}

/** Replace the NetEase songs in the list, keeping the one that is playing. */
export function setNeteaseSongs(songs: NeteaseSong[]) {
  const found: Track[] = songs.map((song) => ({ id: `netease-${song.id}`, title: song.title, artist: song.artist, kind: "netease", song }));
  const kept = state.tracks.filter((track) => track.kind !== "netease" || (track.id === state.current && !found.some((item) => item.id === track.id)));
  set({ tracks: [...found, ...kept] });
}

/** Where the NetEase song was when it was last asked. */
let heard = { id: "", position: 0, duration: 0, at: 0 };
let neteaseTimer: ReturnType<typeof setTimeout> | undefined;

/** NetEase plays outside the page, so ask now and then whether the song has ended. */
function watchNetease(id: string) {
  let started = false;
  let misses = 0;
  const tick = async () => {
    const active = () => state.playing && state.current === id;
    if (!active()) return;
    try {
      const jumpsBefore = jumps;
      const { status, position, duration } = await netease.state();
      misses = 0;
      if (!active()) return;
      // An answer from before a jump would move the progress bar back.
      if (jumpsBefore === jumps && !jumping) heard = { id, position, duration, at: Date.now() };
      if (status === "playing") started = true;
      else if (status === "paused") return set({ playing: false });
      else if (started) { loaded = ""; return void skip(1); }
    } catch (reason) {
      if (!active()) return;
      if (reason instanceof BridgeOffline || ++misses > 2) return set({ playing: false, message: reason instanceof Error ? reason.message : "" });
    }
    neteaseTimer = setTimeout(tick, 4000);
  };
  clearTimeout(neteaseTimer);
  neteaseTimer = setTimeout(tick, heard.duration ? 4000 : 1000); // The length is needed before the student can jump.
}

/** Counts the jumps inside NetEase songs, and how many ncm-cli is still working on. */
let jumps = 0;
let jumping = 0;
/** Where a paused NetEase song goes on from, when the student moved it. */
let jump: number | null = null;

async function jumpTo(position: number) {
  jump = null;
  jumps++;
  jumping++;
  heard = { ...heard, position, at: Date.now() };
  try {
    await netease.seek(position);
  } catch (reason) {
    set({ message: reason instanceof Error ? reason.message : "" });
  } finally {
    jumping--;
  }
}

/** Move the current song to a position in seconds. */
export async function seek(position: number) {
  const { duration } = clock();
  if (!duration) return;
  const target = Math.min(Math.max(0, position), Math.max(0, duration - 1));
  if (currentTrack(state).kind !== "netease") return sound?.seek(target);
  if (state.playing) return jumpTo(target);
  jump = target;
  heard = { ...heard, position: target, at: Date.now() };
}

export function setNoise(kind: "rain" | "sea", volume: number) {
  change(kind === "rain" ? { rain: volume } : { sea: volume });
  player().setNoise(kind, volume, true);
}

/** Seconds played and the length of the current song. The length is 0 until it is known. */
export function clock() {
  const unknown = { position: 0, duration: 0 };
  if (currentTrack(state).kind !== "netease") return (loaded === state.current && sound?.clock()) || unknown;
  if (heard.id !== state.current || !heard.duration) return unknown;
  const since = state.playing ? (Date.now() - heard.at) / 1000 : 0;
  return { position: Math.min(heard.duration, heard.position + since), duration: heard.duration };
}

export function levels(seconds: number): [number, number] {
  if (!state.playing) return [0, 0];
  // The page cannot hear NetEase songs, so the background breathes slowly instead of following the beat.
  if (["netease", "web"].includes(currentTrack(state).kind)) return [0.14 + 0.1 * Math.sin(seconds * 2.4), 0.3 + 0.12 * Math.sin(seconds * 0.9)];
  return sound?.levels() ?? [0, 0];
}

// Covers

const covers = new Map<string, Promise<HTMLCanvasElement>>();
const coverListeners = new Set<() => void>();

export function coverOf(track: Track): Promise<HTMLCanvasElement> {
  const known = covers.get(track.id);
  if (known) return known;
  const made = makeCover(track);
  covers.set(track.id, made);
  return made;
}

async function makeCover(track: Track) {
  if (track.kind === "melody") return drawCover(track.melody.cover);
  const spare = MELODIES[[...track.id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % MELODIES.length].cover;
  if (track.kind === "file" || (track.kind === "netease" && !track.song.cover)) return drawCover(spare);
  try {
    const response = await fetch(track.kind === "web" ? `/netease-cover?type=${track.link.type}&id=${track.link.id}` : coverUrl(track.song.cover!, 800));
    if (track.kind === "web" && response.status === 404) return drawCover(spare);
    if (!response.ok) throw new Error(String(response.status));
    const title = track.kind === "web" && decodeURIComponent(response.headers.get("X-Title") ?? "");
    if (title) set({ tracks: state.tracks.map((item) => item.id === track.id ? { ...item, title } : item) });
    return await squareCover(await response.blob());
  } catch {
    covers.delete(track.id); // Try again next time.
    return drawCover(spare);
  }
}

export async function replaceCover(picture: File) {
  try {
    covers.set(state.current, Promise.resolve(await squareCover(picture)));
    change({ follow: true });
    set({ message: translate("封面已更换。") });
    coverListeners.forEach((listener) => listener());
  } catch {
    set({ message: translate("这张图片打不开，换一张 JPG 或 PNG。") });
  }
}

export function onCoverChange(listener: () => void) {
  coverListeners.add(listener);
  return () => { coverListeners.delete(listener); };
}

// Focus timer

let endsAt = 0;
let ticking: ReturnType<typeof setInterval> | undefined;

function setTimer(patch: Partial<Timer>) {
  set({ timer: { ...state.timer, ...patch } });
}

export function startTimer() {
  player().unlock(); // The bell at the end needs a click to have happened.
  endsAt = Date.now() + state.timer.left * 1000;
  setTimer({ running: true });
  clearInterval(ticking);
  ticking = setInterval(() => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    if (left > 0) {
      if (left !== state.timer.left) setTimer({ left });
      return;
    }
    clearInterval(ticking);
    setTimer({ running: false, left: state.timer.minutes * 60, rounds: state.timer.rounds + 1 });
    lightStar();
    player().chime();
  }, 250);
}

export function pauseTimer() {
  clearInterval(ticking);
  setTimer({ running: false });
}

export function resetTimer(minutes = state.timer.minutes) {
  clearInterval(ticking);
  setTimer({ minutes, left: minutes * 60, running: false });
}
