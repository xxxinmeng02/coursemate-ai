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

test("clicking the progress bar jumps to that part of the song", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByLabel("播放进度");
  await expect(bar).toBeDisabled();
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect(bar).toBeEnabled();
  const box = await bar.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // The sample melodies last 180 seconds.
  await expect.poll(async () => Math.abs(Number(await bar.inputValue()) - 90)).toBeLessThan(6);
  await expect(page.locator(".music-progress")).toContainText("1:");
});

test("a pasted NetEase link opens the official player, shows its cover and needs no music service", async ({ page }) => {
  await page.route("http://127.0.0.1:8765/**", (route) => route.abort());
  await page.route("https://music.163.com/**", (route) => route.fulfill({ contentType: "text/html", body: "player" }));
  await page.route("**/netease-cover?**", (route) => route.fulfill({ contentType: "image/png", headers: { "X-Title": encodeURIComponent("起风了") }, body: PIXEL }));
  await page.goto("/");
  await page.getByRole("button", { name: "歌单", exact: true }).click();
  await expect(page.getByLabel("歌名或歌手")).toHaveCount(0);
  await expect(page.getByText("node tools/")).toHaveCount(0);
  await page.getByLabel("网易云链接").fill("https://163cn.tv/abc");
  await page.getByRole("button", { name: "打开", exact: true }).click();
  await expect(page.getByText("这是短链接")).toBeVisible();
  await page.getByLabel("网易云链接").fill("https://music.163.com/#/song?id=1330348068");
  await page.getByRole("button", { name: "打开", exact: true }).click();
  const player = page.locator(".web-player iframe");
  await expect(player).toHaveAttribute("src", "https://music.163.com/outchain/player?type=2&id=1330348068&auto=0&height=66");
  await expect(page.locator(".music-now")).toContainText("起风了");
  await expect.poll(() => scene(page)).toBe("mirror");
  // Hiding the player and changing pages must not reload it, because that would stop the song.
  await player.evaluate((frame) => { frame.dataset.same = "yes"; });
  await page.getByRole("button", { name: "收起播放器" }).click();
  await expect(player).toBeHidden();
  await page.getByRole("link", { name: "专注", exact: true }).click();
  await expect(page).toHaveURL(/focus$/);
  await expect(player).toHaveAttribute("data-same", "yes");
  await page.getByRole("button", { name: "停止", exact: true }).click();
  await expect(player).toHaveCount(0);
  await expect.poll(() => scene(page)).toBe("spine");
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
  const bar = page.getByLabel("播放进度");
  await expect(bar).toBeEnabled();
  await bar.fill("60");
  await expect.poll(() => bar.inputValue().then(Number)).toBeGreaterThanOrEqual(60);
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await expect.poll(() => scene(page)).toBe("spine");
  // A paused song is not touched until it plays again.
  await bar.fill("30");
  await expect(bar).toHaveValue("30");
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(() => sent.filter(([path]) => ["/play", "/pause", "/resume", "/seek"].includes(path))).toEqual([
    ["/play", JSON.stringify({ id: ID, originalId: "123" })], ["/seek", '{"position":60}'], ["/pause", "{}"], ["/resume", "{}"], ["/seek", '{"position":30}'],
  ]);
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
