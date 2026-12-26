import { test, expect } from "@playwright/test";

const scene = (page) => page.locator("html").getAttribute("data-scene");
const ID = "330AC3639A5C32EE474A474D64654431";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("the default scene can be changed, stays after a reload and follows the student between pages", async ({ page }) => {
  await page.goto("/");
  await expect.poll(() => scene(page)).toBe("spine");
  await page.getByRole("button", { name: "布景", exact: true }).click();
  await page.getByRole("button", { name: "雪夜小屋", exact: true }).click();
  await expect.poll(() => scene(page)).toBe("cabin");
  await page.getByRole("button", { name: "首屏式", exact: true }).click();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.getByRole("heading", { name: "我的课程" })).toBeVisible();
  await page.reload();
  await expect.poll(() => scene(page)).toBe("cabin");
  await page.getByRole("link", { name: "连接大模型", exact: true }).click();
  await expect(page).toHaveURL(/\/models$/);
  expect(await scene(page)).toBe("cabin");
});

test("a playing song takes over the background, keeps playing on another page and gives the scene back on pause", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(() => scene(page)).toBe("mirror");
  await page.getByRole("link", { name: "评测后台", exact: true }).click();
  await expect(page.getByRole("heading", { name: "评测后台" })).toBeVisible();
  expect(await scene(page)).toBe("mirror");
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await expect.poll(() => scene(page)).toBe("spine");
});

test("without the music service the page explains how to start it", async ({ page }) => {
  await page.route("http://127.0.0.1:8765/**", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "歌单", exact: true }).click();
  await page.getByRole("button", { name: "连接网易云音乐" }).click();
  await expect(page.getByText("node tools/music-bridge/server.mjs")).toBeVisible();
});

test("a NetEase song plays through the music service and its cover becomes the background", async ({ page }) => {
  const sent = [];
  await page.route("http://127.0.0.1:8765/**", async (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    sent.push([pathname, request.postData()]);
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type" };
    if (pathname === "/cover") return route.fulfill({ headers, contentType: "image/png", body: PIXEL });
    const song = { id: ID, originalId: "123", title: "测试歌曲", artist: "测试歌手", cover: "https://p1.music.126.net/a.jpg", playable: true };
    const replies = { "/status": { loggedIn: true }, "/search": { songs: [...(searchParams.get("keyword") === "灰色" ? [] : [song]), { ...song, id: ID.replace("3", "4"), title: "灰色歌曲", playable: false }] }, "/state": { status: "playing", position: 1, duration: 100 } };
    return route.fulfill({ headers, json: replies[pathname] ?? { success: true } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "歌单", exact: true }).click();
  await page.getByRole("button", { name: "连接网易云音乐" }).click();
  await page.getByLabel("歌名或歌手").fill("测试");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.getByText("还有 1 首不能在这里播放")).toBeVisible();
  await expect(page.getByText("灰色歌曲")).toBeHidden();
  await page.getByRole("button", { name: /测试歌曲/ }).click();
  await expect.poll(() => scene(page)).toBe("mirror");
  await expect.poll(() => sent.some(([path]) => path === "/cover")).toBe(true);
  // The song that is playing stays in the list, and the page still says that nothing new can be played.
  await page.getByLabel("歌名或歌手").fill("灰色");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.getByText("这次找到的歌都不能在这里播放")).toBeVisible();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.locator(".music-now")).toContainText("测试歌曲");
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await expect.poll(() => scene(page)).toBe("spine");
  await expect.poll(() => sent.filter(([path]) => path === "/play" || path === "/pause"))
    .toEqual([["/play", JSON.stringify({ id: ID, originalId: "123" })], ["/pause", "{}"]]);
});

test("a finished focus round lights a star and the timer survives leaving the page", async ({ page }) => {
  await page.clock.install();
  await page.goto("/focus");
  await page.getByRole("button", { name: "15 分钟", exact: true }).click();
  await page.getByRole("button", { name: "开始", exact: true }).click();
  await page.clock.fastForward(60_000);
  await expect(page.getByRole("timer")).toHaveText("14:00");
  await page.getByRole("link", { name: "学习工作台", exact: true }).click();
  await page.clock.fastForward(60_000);
  await page.getByRole("link", { name: "专注", exact: true }).click();
  await expect(page.getByRole("timer")).toHaveText("13:00");
  await page.clock.fastForward(13 * 60_000);
  await expect(page.getByText("完成了 1 轮")).toBeVisible();
  await page.getByRole("link", { name: "学习工作台", exact: true }).click();
  await expect(page.getByText("已点亮 1 颗星")).toBeVisible();
});

test("the interface can be hidden to watch the scene and brought back", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "只看风景", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "主导航" })).toBeHidden();
  await page.getByRole("button", { name: "显示界面", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "主导航" })).toBeVisible();
});
