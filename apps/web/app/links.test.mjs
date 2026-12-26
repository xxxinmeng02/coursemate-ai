import assert from "node:assert/strict";
import { test } from "node:test";
import { isShortLink, playerUrl, readLink } from "./immersive/links.ts";

test("finds the song, album or playlist in a copied link", () => {
  const song = { type: "song", id: "1330348068" };
  for (const text of [
    "https://music.163.com/song?id=1330348068", "https://music.163.com/#/song?id=1330348068&userid=5", "https://music.163.com/m/song?id=1330348068",
    "分享买辣椒也用券的单曲《起风了》https://y.music.163.com/m/song?userid=5&id=1330348068 (@网易云音乐)", "music.163.com/song/1330348068/",
    '<iframe src="//music.163.com/outchain/player?type=2&amp;id=1330348068&amp;auto=1&amp;height=66"></iframe>',
  ]) assert.deepEqual(readLink(text), song, text);
  assert.deepEqual(readLink("https://music.163.com/#/playlist?id=3778678"), { type: "playlist", id: "3778678" });
  assert.deepEqual(readLink("https://music.163.com/album?id=74715426"), { type: "album", id: "74715426" });
});

test("refuses links that the player cannot open", () => {
  for (const text of ["起风了", "https://example.com/song?id=1", "https://music.163.com/artist?id=1", "https://music.163.com/song?id=abc", "https://163cn.tv/abc", "https://music.163.com/outchain/player?type=9&id=1"]) assert.equal(readLink(text), null, text);
  assert.equal(isShortLink("https://163cn.tv/abc"), true);
});

test("uses NetEase's own player address", () => {
  assert.equal(playerUrl({ type: "playlist", id: "7" }), "https://music.163.com/outchain/player?type=0&id=7&auto=0&height=430");
});
