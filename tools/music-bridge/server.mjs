// Lets the CourseMate page play NetEase Cloud Music through ncm-cli, NetEase's own command line tool.
// NetEase does not open its web API to personal developers, so the sound comes from ncm-cli and mpv on this computer.
// Run with: node server.mjs
import { exec, execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const PORT = Number(process.env.MUSIC_BRIDGE_PORT ?? 8765);
const ORIGINS = (process.env.MUSIC_BRIDGE_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000").split(",");
const COVER_HOST = /\.music\.126\.net$/;
const ENCRYPTED_ID = /^[0-9A-Fa-f]{32}$/;
const ORIGINAL_ID = /^\d{1,20}$/;

/** ncm-cli starts its player in the background and can take a few seconds the first time. */
const START_CHECKS = 8;

class BridgeError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Find ncm-cli. Its script is started with node directly, so no text from the page ever reaches a shell. */
async function findCli() {
  if (process.env.NCM_CLI) return process.env.NCM_CLI;
  const { stdout } = await promisify(exec)("npm root -g");
  return path.join(stdout.trim(), "@music163", "ncm-cli", "dist", "index.js");
}

/** ncm-cli finished without a JSON answer, so it is not known whether it did the work. */
class NoReply extends BridgeError {}

let cli;
async function runCli(args) {
  cli ??= findCli().catch(() => "");
  const script = await cli;
  if (!existsSync(script)) {
    cli = undefined;
    throw new BridgeError(503, "没有找到 ncm-cli，请先执行 npm install -g @music163/ncm-cli。");
  }
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [script, ...args], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      const start = stdout.search(/[[{]/);
      try {
        return resolve(JSON.parse(stdout.slice(start)));
      } catch {
        const reason = /unknown command/.test(stderr) ? "ncm-cli 还不能使用这个功能，请先执行 ncm-cli login 登录。" : "ncm-cli 没有返回结果，请在终端里执行 ncm-cli state 看看提示。";
        return reject(new NoReply(502, reason));
      }
    });
  });
}

/** The first list of songs anywhere in the reply, because the wrapper differs between commands. */
export function findSongs(value) {
  if (Array.isArray(value)) {
    const songs = value.map(toSong).filter(Boolean);
    if (songs.length) return songs.sort((a, b) => Number(b.playable) - Number(a.playable)); // Songs that play come first.
  }
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) {
      const songs = findSongs(child);
      if (songs.length) return songs;
    }
  }
  return [];
}

function toSong(item) {
  const id = String(item?.id ?? "");
  const originalId = String(item?.originalId ?? "");
  if (!item?.name || !ENCRYPTED_ID.test(id) || !ORIGINAL_ID.test(originalId)) return null;
  const artists = item.artists?.length ? item.artists : item.fullArtists ?? []; // Some songs only fill in the second list.
  return {
    id, originalId, title: String(item.name),
    artist: artists.map((artist) => artist?.name).filter(Boolean).join(" / "),
    cover: isCover(item.coverImgUrl) ? item.coverImgUrl : null,
    playable: item.playFlag !== false && item.visible !== false,
  };
}

function isCover(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && COVER_HOST.test(url.hostname) && !url.port;
  } catch {
    return false;
  }
}

function check(reply) {
  if (reply?.success === false) throw new BridgeError(409, String(reply.message ?? "网易云音乐没有完成这个操作。"));
  return reply;
}

async function readJson(request) {
  // Other websites cannot send this content type without asking first, and the origin check below refuses them.
  if (!request.headers["content-type"]?.startsWith("application/json")) throw new BridgeError(415, "只接受 JSON。");
  let text = "";
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 10_000) throw new BridgeError(413, "内容太长。");
  }
  try {
    return JSON.parse(text || "{}");
  } catch {
    throw new BridgeError(400, "内容不是 JSON。");
  }
}

/** ncm-cli reports a paused song as stopped too; only a finished one is back at 0. */
function toState(state) {
  const position = Number(state?.position) || 0;
  const duration = Number(state?.duration) || 0;
  const paused = state?.status === "stopped" && position > 0 && position < duration - 1;
  return { status: paused ? "paused" : String(state?.status ?? "stopped"), position, duration };
}

function routes(run, fetchCover, pause) {
  const readState = async () => toState(check(await run(["state"])).state);
  const play = async (args) => {
    try {
      return check(await run(args));
    } catch (error) {
      if (!(error instanceof NoReply)) throw error;
      for (let tries = 0; tries < START_CHECKS; tries++) {
        await pause(1000);
        const state = await readState().catch(() => null);
        if (state?.status === "playing") return { success: true };
      }
      throw error;
    }
  };
  const control = (command) => async (_query, request) => { await readJson(request); return check(await run([command])); };
  return {
    "GET /status": async () => {
      const reply = await run(["login", "--check"]);
      return { loggedIn: reply?.success === true }; // Nothing about whose account it is.
    },
    // Most results cannot be played, and 100 take no longer than 20.
    "GET /search": async (query) => {
      const keyword = (query.get("keyword") ?? "").trim().slice(0, 100);
      if (!keyword) throw new BridgeError(400, "请输入歌名或歌手。");
      return { songs: findSongs(check(await run(["search", "song", `--keyword=${keyword}`, "--limit", "100"]))) };
    },
    "GET /daily": async () => ({ songs: findSongs(check(await run(["recommend", "daily", "--limit", "40"]))) }),
    "GET /state": readState,
    "POST /play": async (_query, request) => {
      const { id, originalId } = await readJson(request);
      if (!ENCRYPTED_ID.test(id) || !ORIGINAL_ID.test(originalId)) throw new BridgeError(400, "歌曲编号不正确。");
      return play(["play", "--song", "--encrypted-id", id, "--original-id", originalId]);
    },
    "POST /seek": async (_query, request) => {
      const { position } = await readJson(request);
      if (!Number.isInteger(position) || position < 0 || position > 86_400) throw new BridgeError(400, "跳转的位置不正确。");
      return check(await run(["seek", String(position)]));
    },
    "POST /pause": control("pause"),
    "POST /resume": control("resume"),
    // The page can only draw a cover into its background when this server passes it on.
    "GET /cover": async (query, _request, response) => {
      const url = query.get("url");
      if (!isCover(url)) throw new BridgeError(400, "只能读取网易云音乐的封面。");
      const cover = await fetchCover(url.replace(/^http:/, "https:"), { redirect: "error", signal: AbortSignal.timeout(15_000) });
      const type = cover.headers.get("content-type") ?? "";
      if (!cover.ok || !type.startsWith("image/")) throw new BridgeError(502, "封面没有下载成功。");
      response.writeHead(200, { "Content-Type": type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" });
      Readable.fromWeb(cover.body).on("error", () => response.destroy()).pipe(response);
    },
  };
}

export { NoReply };

export function createBridge({ run = runCli, fetchCover = fetch, origins = ORIGINS, pause = setTimeout } = {}) {
  const table = routes(run, fetchCover, pause);
  return createServer(async (request, response) => {
    const reply = (status, body) => {
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify(body));
    };
    try {
      const { origin, host = "" } = request.headers;
      // Checking the host stops a website from reaching this server through a name that points at this computer.
      if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host)) throw new BridgeError(403, "只能在这台电脑上使用。");
      response.setHeader("Vary", "Origin");
      if (origin && !origins.includes(origin)) throw new BridgeError(403, "这个网页没有权限。");
      if (origin) response.setHeader("Access-Control-Allow-Origin", origin);
      if (request.method === "OPTIONS") {
        response.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type" });
        return response.end();
      }
      const url = new URL(request.url, "http://localhost");
      const route = Object.hasOwn(table, `${request.method} ${url.pathname}`) && table[`${request.method} ${url.pathname}`];
      if (!route) throw new BridgeError(404, "没有这个地址。");
      const body = await route(url.searchParams, request, response);
      if (!response.headersSent) reply(200, body);
    } catch (error) {
      if (response.headersSent) return response.destroy();
      if (!(error instanceof BridgeError)) console.error(error);
      reply(error.status ?? 500, { message: error instanceof BridgeError ? error.message : "音乐服务出错了，请看运行它的终端窗口。" });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createBridge().listen(PORT, "127.0.0.1", () => console.log(`音乐服务已启动：http://127.0.0.1:${PORT}\n回到 CourseMate 打开“歌单”，点“连接网易云音乐”。按 Ctrl+C 停止。`));
}
