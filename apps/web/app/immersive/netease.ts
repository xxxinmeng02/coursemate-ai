import { translate } from "../i18n";

/** Talks to tools/music-bridge, which plays NetEase Cloud Music on this computer through ncm-cli. */
const BRIDGE_URL = process.env.NEXT_PUBLIC_MUSIC_BRIDGE_URL ?? "http://127.0.0.1:8765";

/** The music service runs on the student's own computer, so a page opened from a website has none to talk to. */
export const hasBridge = () => ["localhost", "127.0.0.1"].includes(window.location.hostname);

export type NeteaseSong = { id: string; originalId: string; title: string; artist: string; cover: string | null; playable: boolean };
export type NeteaseState = { status: string; position: number; duration: number };

/** The music service on this computer is not running, or refused the page. */
export class BridgeOffline extends Error {}

async function call<T>(path: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(BRIDGE_URL + path, body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" });
  } catch {
    throw new BridgeOffline(translate("没有连上音乐服务，请确认它正在运行。"));
  }
  const reply = await response.json().catch(() => null);
  if (!response.ok) throw new Error(translate(reply?.message ?? "音乐服务没有完成这个操作。"));
  return reply as T;
}

export const netease = {
  status: () => call<{ loggedIn: boolean }>("/status"),
  search: (keyword: string) => call<{ songs: NeteaseSong[] }>(`/search?keyword=${encodeURIComponent(keyword)}`).then((reply) => reply.songs),
  daily: () => call<{ songs: NeteaseSong[] }>("/daily").then((reply) => reply.songs),
  play: (song: { id: string; originalId: string }) => call("/play", { id: song.id, originalId: song.originalId }),
  seek: (position: number) => call("/seek", { position: Math.floor(position) }),
  pause: () => call("/pause", {}),
  resume: () => call("/resume", {}),
  state: () => call<NeteaseState>("/state"),
};

/** NetEase picture servers resize a cover when asked. */
export function coverUrl(cover: string, size: number) {
  return `${BRIDGE_URL}/cover?url=${encodeURIComponent(`${cover.split("?")[0]}?param=${size}y${size}`)}`;
}
