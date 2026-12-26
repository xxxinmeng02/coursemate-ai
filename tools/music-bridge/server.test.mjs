import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createBridge, findSongs, NoReply } from "./server.mjs";

const ID = "330AC3639A5C32EE474A474D64654431";
const PAGE = { Origin: "http://localhost:3000" };
const JSON_PAGE = { ...PAGE, "Content-Type": "application/json" };
let calls;
let answer;
let covers;
let base;

const server = createBridge({
  origins: ["http://localhost:3000"],
  run: async (args) => { calls.push(args); return typeof answer === "function" ? answer(args) : answer; },
  pause: async () => {},
  fetchCover: async (url) => { covers.push(url); return new Response("picture", { headers: { "content-type": "image/jpeg" } }); },
});

before(() => new Promise((resolve) => server.listen(0, "127.0.0.1", () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); })));
after(() => server.close());
beforeEach(() => { calls = []; covers = []; answer = { success: true }; });

const song = { id: ID, originalId: 123, name: "起风了", artists: [{ name: "甲" }, { name: "乙" }], coverImgUrl: "http://p1.music.126.net/a.jpg", playFlag: true };

test("finds songs wherever the command puts them and skips entries without both ids", () => {
  const songs = findSongs({ code: 200, data: { recordCount: 2, records: [song, { id: 5, name: "没有编号" }] } });
  assert.deepEqual(songs, [{ id: ID, originalId: "123", title: "起风了", artist: "甲 / 乙", cover: song.coverImgUrl, playable: true }]);
  assert.deepEqual(findSongs({ data: null }), []);
});

test("songs that play come first, and the artist is found when the short list is empty", () => {
  const locked = { ...song, originalId: 7, artists: [], fullArtists: [{ name: "丙" }], playFlag: false };
  const songs = findSongs({ data: { records: [locked, song] } });
  assert.deepEqual(songs.map((item) => [item.originalId, item.artist, item.playable]), [["123", "甲 / 乙", true], ["7", "丙", false]]);
});

test("search passes the words as one argument, even when they look like an option", async () => {
  answer = { data: [song] };
  const response = await fetch(`${base}/search?keyword=${encodeURIComponent("--help & del")}`, { headers: PAGE });
  assert.equal((await response.json()).songs.length, 1);
  assert.deepEqual(calls[0], ["search", "song", "--keyword=--help & del", "--limit", "100"]);
});

test("another website is refused before any command runs", async () => {
  const response = await fetch(`${base}/pause`, { method: "POST", headers: { ...JSON_PAGE, Origin: "https://example.com" }, body: "{}" });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.deepEqual(calls, []);
});

test("a form post without JSON is refused", async () => {
  assert.equal((await fetch(`${base}/pause`, { method: "POST" })).status, 415);
  assert.deepEqual(calls, []);
});

test("play only accepts well-formed song ids", async () => {
  const play = (body) => fetch(`${base}/play`, { method: "POST", headers: JSON_PAGE, body: JSON.stringify(body) });
  assert.equal((await play({ id: "--playlist", originalId: "1" })).status, 400);
  assert.equal((await play({ id: ID, originalId: "123" })).status, 200);
  assert.deepEqual(calls, [["play", "--song", "--encrypted-id", ID, "--original-id", "123"]]);
});

test("a paused song is told apart from a finished one", async () => {
  const state = async (position) => {
    answer = { success: true, state: { status: "stopped", position, duration: 162.9 } };
    return (await (await fetch(`${base}/state`, { headers: PAGE })).json()).status;
  };
  assert.equal(await state(4.6), "paused");
  assert.equal(await state(0), "stopped");
});

test("play waits for the player when ncm-cli gives no answer the first time", async () => {
  const play = () => fetch(`${base}/play`, { method: "POST", headers: JSON_PAGE, body: JSON.stringify({ id: ID, originalId: "123" }) });
  let status = "stopped";
  answer = ([command]) => {
    if (command === "play") throw new NoReply(502, "没有返回结果");
    const reply = { success: true, state: { status, position: 0, duration: 100 } };
    if (calls.length === 3) status = "playing";
    return reply;
  };
  assert.equal((await play()).status, 200);
  assert.equal(calls.filter(([command]) => command === "play").length, 1);
  answer = ([command]) => { if (command === "play") throw new NoReply(502, "没有返回结果"); return { success: true, state: { status: "stopped" } }; };
  assert.equal((await play()).status, 502);
});

test("a message from ncm-cli reaches the page", async () => {
  answer = { success: false, message: "请先登录" };
  const response = await fetch(`${base}/state`, { headers: PAGE });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).message, "请先登录");
});

test("covers only come from NetEase picture servers", async () => {
  const cover = (url) => fetch(`${base}/cover?url=${encodeURIComponent(url)}`, { headers: PAGE });
  for (const url of ["http://localhost:8000/", "https://music.126.net.example.com/a.jpg", "file:///etc/hosts", "https://p1.music.126.net:22/a.jpg"]) {
    assert.equal((await cover(url)).status, 400);
  }
  const good = await cover(song.coverImgUrl);
  assert.equal(good.headers.get("access-control-allow-origin"), PAGE.Origin);
  assert.equal(await good.text(), "picture");
  assert.deepEqual(covers, ["https://p1.music.126.net/a.jpg"]);
});

test("jumps to a whole second and refuses anything else", async () => {
  const seek = (position) => fetch(`${base}/seek`, { method: "POST", headers: JSON_PAGE, body: JSON.stringify({ position }) });
  assert.equal((await seek(156)).status, 200);
  for (const position of [-1, 1.5, "--help", null, 1e9]) assert.equal((await seek(position)).status, 400);
  assert.deepEqual(calls, [["seek", "156"]]);
});
